import "server-only";
import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { verifiedLedger, ledgerDigest } from "./ledger";
import { collectErasureScope } from "./erasure-scope";
import { runErasureBatch } from "./erasure-runner";
import { lockStaff } from "@/server/locks";
import { lockUsers } from "@/server/auth/service-access";
import type { Storage } from "@/server/storage";
import { ServiceError } from "@/server/services/errors";
import { writeAudit } from "@/server/services/audit";
export const checkpointSchema = z.object({
  version: z.literal(1),
  count: z.number().int().nonnegative(),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  mac: z.string().optional(),
});
/** Host flock and stopped writers are mandatory. The caller supplies the latest OFF-SERVER checkpoint. */
export async function replayErasures(
  db: PrismaClient,
  checkpoint: unknown,
  snapshotCheckpoint: unknown,
  storage?: Storage,
) {
  const expected = checkpointSchema.parse(checkpoint),
    previous = checkpointSchema.parse(snapshotCheckpoint);
  const ledger = await verifiedLedger();
  if (
    expected.count !== ledger.head.count ||
    expected.digest !== ledger.head.digest ||
    previous.count > expected.count ||
    previous.digest !==
      (previous.count
        ? ledgerDigest(ledger.records[previous.count - 1])
        : "0".repeat(64))
  )
    throw new ServiceError("PRIVACY_LEDGER_STALE", 503);
  let count = 0;
  for (const entry of ledger.records) {
    const r = entry.record,
      digest = ledgerDigest(entry);
    if (!(await db.employee.count({ where: { id: r.employeeId } }))) continue;
    const done = await db.privacyOperation.findUnique({
      where: { id: r.operationId },
    });
    if (done?.status === "COMPLETE" && done.ledgerDigest === digest) continue;
    await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('harnois:scheduler',0))`;
        await lockStaff(tx);
        const currentUser = await tx.user.findUnique({
          where: { employeeId: r.employeeId },
          select: { id: true },
        });
        await lockUsers(tx, [
          ...new Set([
            ...(r.subjectUserId ? [r.subjectUserId] : []),
            ...(currentUser ? [currentUser.id] : []),
          ]),
        ]);
        await tx.$queryRaw`SELECT id FROM "Employee" WHERE id=${r.employeeId} FOR UPDATE`;
        // Recollect the OLD snapshot too: rows purged since that backup may not appear in the current record.
        const scope = await collectErasureScope(tx, r.employeeId);
        const items = [
          ...new Map(
            [...scope.items, ...r.items].map((i) => [
              `${i.kind}:${i.entityId}`,
              i,
            ]),
          ).values(),
        ];
        const data = {
          subjectUserId: currentUser?.id ?? r.subjectUserId,
          confirmedById: "restore",
          status: "RUNNING" as const,
          confirmedAt: new Date(r.confirmedAt),
          completedAt: null,
          scopeDigest: scope.digest,
          ledgerDigest: digest,
        };
        const op = await tx.privacyOperation.upsert({
          where: { employeeId: r.employeeId },
          create: { id: r.operationId, employeeId: r.employeeId, ...data },
          update: data,
        });
        if (op.id !== r.operationId)
          throw new ServiceError("PRIVACY_LEDGER_CONFLICT", 503);
        await tx.privacyOperationItem.deleteMany({
          where: { operationId: op.id },
        });
        await tx.privacyOperationItem.createMany({
          data: items.map((i) => ({ ...i, operationId: op.id })),
        });
        await tx.employee.update({
          where: { id: r.employeeId },
          data: { privacyState: "ERASING" },
        });
        if (currentUser) {
          await tx.user.update({
            where: { id: currentUser.id },
            data: { isActive: false, erasedAt: new Date(r.confirmedAt) },
          });
          await tx.session.deleteMany({ where: { userId: currentUser.id } });
        }
        await tx.notification.updateMany({
          where: {
            id: {
              in: items
                .filter((i) => i.kind === "Notification")
                .map((i) => i.entityId),
            },
            status: { in: ["PENDING", "PROCESSING", "UNCERTAIN", "FAILED"] },
          },
          data: {
            status: "CANCELLED",
            completedAt: new Date(),
            leaseToken: null,
            leaseOwner: null,
            leaseExpiresAt: null,
          },
        });
      },
      { timeout: 30000 },
    );
    while (
      (
        await db.privacyOperation.findUniqueOrThrow({
          where: { id: r.operationId },
        })
      ).status !== "COMPLETE"
    )
      await runErasureBatch(db, storage);
    count++;
  }
  await db.$transaction((tx) =>
    writeAudit(tx, {
      action: "PRIVACY_ERASURE_REPLAYED",
      entityType: "PrivacyOperation",
      entityId: "restore",
      changes: { count },
    }),
  );
  return { ...ledger.head, replayed: count };
}
