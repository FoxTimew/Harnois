import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import {
  erasureEmployeeSchema,
  confirmErasureSchema,
} from "@/lib/privacy-erasure";
import {
  serviceAccess,
  lockUsers,
  type Actor,
} from "@/server/auth/service-access";
import { getServerEnv } from "@/server/env";
import { lockStaff } from "@/server/locks";
import { collectPrivacy } from "@/server/privacy/collect";
import { collectErasureScope } from "@/server/privacy/erasure-scope";
import { ledgerConfiguration } from "@/server/privacy/ledger";
import { ServiceError } from "./errors";
import { writeAudit } from "./audit";

export const erasurePermission = {
  action: "privacy:erase",
  resource: { type: "privacy" as const },
};
function signature(payload: string) {
  return createHmac("sha256", getServerEnv().BETTER_AUTH_SECRET)
    .update("erasure:v1:" + payload)
    .digest();
}
function proofFor(digest: string, employeeId: string, actor: Actor, now: Date) {
  const payload = Buffer.from(
    JSON.stringify({ digest, employeeId, actor, expires: +now + 1800000 }),
  ).toString("base64url");
  return payload + "." + signature(payload).toString("base64url");
}
function verifyProof(
  proof: string,
  digest: string,
  employeeId: string,
  actor: Actor,
  now: Date,
) {
  try {
    const [payload, mac, extra] = proof.split("."),
      value = JSON.parse(Buffer.from(payload, "base64url").toString());
    const actual = Buffer.from(mac, "base64url");
    if (
      extra ||
      actual.length !== 32 ||
      !timingSafeEqual(actual, signature(payload)) ||
      value.digest !== digest ||
      value.employeeId !== employeeId ||
      value.actor.userId !== actor.userId ||
      value.actor.sessionId !== actor.sessionId ||
      value.expires <= +now ||
      value.expires > +now + 1800000
    )
      throw new Error();
  } catch {
    throw new ServiceError("PRIVACY_STALE", 409);
  }
}
export async function previewErasure(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
  now = new Date(),
) {
  const { employeeId } = erasureEmployeeSchema.parse(input);
  return db.$transaction(
    async (tx) => {
      await serviceAccess(tx, actor, erasurePermission, true);
      const scope = await collectErasureScope(tx, employeeId, now);
      const projection = await collectPrivacy(tx, employeeId);
      await writeAudit(tx, {
        userId: actor.userId,
        action: "PRIVACY_ERASURE_REVIEWED",
        entityType: "Employee",
        entityId: employeeId,
        changes: { count: scope.items.length },
      });
      return {
        employeeId,
        subject: {
          name: `${scope.employee.firstName} ${scope.employee.lastName}`,
          email: scope.employee.email,
        },
        blockers: scope.blockers,
        files: scope.files,
        sharedAccounts: scope.sharedAccounts,
        authoredElsewhere: scope.authoredElsewhere,
        tasksElsewhere: scope.tasksElsewhere,
        reviewItems: projection.reviewItems,
        counts: Object.fromEntries(
          [...new Set(scope.items.map((i) => i.kind))].map((kind) => [
            kind,
            scope.items.filter((i) => i.kind === kind).length,
          ]),
        ),
        proof: proofFor(scope.digest, employeeId, actor, now),
      };
    },
    { isolationLevel: "RepeatableRead", timeout: 30000 },
  );
}
export async function confirmErasure(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
  now = new Date(),
) {
  const data = confirmErasureSchema.parse(input);
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('harnois:scheduler',0))`;
      await lockStaff(tx);
      const target = await tx.user.findUnique({
        where: { employeeId: data.employeeId },
        select: { id: true },
      });
      if (target?.id === actor.userId)
        throw new ServiceError("SELF_CHANGE_FORBIDDEN", 403);
      await lockUsers(tx, [actor.userId, ...(target ? [target.id] : [])]);
      await serviceAccess(tx, actor, erasurePermission, true);
      await ledgerConfiguration();
      await tx.$queryRaw`SELECT id FROM "Employee" WHERE id=${data.employeeId} FOR UPDATE`;
      // Lock delivery rows BEFORE the snapshot, so a worker claim cannot cross confirmation.
      const first = await collectErasureScope(tx, data.employeeId, now);
      const notificationIds = first.items
        .filter((i) => i.kind === "Notification")
        .map((i) => i.entityId);
      if (notificationIds.length)
        await tx.$queryRaw(
          Prisma.sql`SELECT id FROM "Notification" WHERE id IN (${Prisma.join(notificationIds)}) ORDER BY id FOR UPDATE`,
        );
      const scope = await collectErasureScope(tx, data.employeeId, now);
      verifyProof(data.proof, scope.digest, data.employeeId, actor, now);
      if (scope.blockers.length)
        throw new ServiceError("PRIVACY_ERASURE_BLOCKED", 409);
      const operation = await tx.privacyOperation.create({
        data: {
          employeeId: data.employeeId,
          subjectUserId: target?.id,
          confirmedById: actor.userId,
          scopeDigest: scope.digest,
          confirmedAt: now,
          items: { create: scope.items },
        },
      });
      await tx.employee.update({
        where: { id: data.employeeId },
        data: { privacyState: "ERASING" },
      });
      if (target) {
        await tx.user.update({
          where: { id: target.id },
          data: { isActive: false, erasedAt: now },
        });
        await tx.session.deleteMany({ where: { userId: target.id } });
      }
      await tx.notification.updateMany({
        where: { id: { in: notificationIds }, status: "PENDING" },
        data: {
          status: "CANCELLED",
          completedAt: now,
          error: "PRIVACY_ERASURE",
        },
      });
      // Revoke pending signup tokens in the confirmation transaction, before the worker starts.
      await tx.invitation.updateMany({
        where: {
          id: {
            in: scope.items
              .filter((i) => i.kind === "Invitation")
              .map((i) => i.entityId),
          },
          revokedAt: null,
        },
        data: { revokedAt: now },
      });
      await writeAudit(tx, {
        userId: actor.userId,
        action: "PRIVACY_ERASURE_CONFIRMED",
        entityType: "PrivacyOperation",
        entityId: operation.id,
        changes: { count: scope.items.length },
      });
      return { id: operation.id, status: operation.status };
    },
    { timeout: 30000 },
  );
}
export async function erasureStatus(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const { employeeId } = erasureEmployeeSchema.parse(input);
  await serviceAccess(db, actor, erasurePermission);
  return db.privacyOperation.findUnique({
    where: { employeeId },
    select: {
      id: true,
      status: true,
      confirmedAt: true,
      completedAt: true,
      _count: { select: { items: { where: { doneAt: null } } } },
    },
  });
}
