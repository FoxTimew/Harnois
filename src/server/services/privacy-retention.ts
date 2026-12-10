import "server-only";
import { assertEmployeeWritable } from "@/server/privacy/access";
import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { retentionDecisionSchema } from "@/lib/privacy-validation";
import {
  serviceAccess,
  lockUsers,
  type Actor,
} from "@/server/auth/service-access";
import { lockStaff } from "@/server/locks";
import { todayInParis, addCivilDays } from "@/lib/date-only";
import { getServerEnv } from "@/server/env";
import { monthsBefore } from "@/server/privacy/retention";
import { writeAudit } from "./audit";
import { ServiceError } from "./errors";
export const retentionPermission = {
  action: "privacy:retention",
  resource: { type: "privacy" as const },
};
export async function listRetention(
  db: PrismaClient,
  actor: Actor,
  input: unknown = 1,
  now = new Date(),
) {
  const page = z.coerce.number().int().min(1).max(100000).parse(input);
  await serviceAccess(db, actor, retentionPermission);
  const [employees, total, holds] = await Promise.all([
    db.employee.findMany({
      where: { status: "LEFT" },
      orderBy: [{ endDate: "asc" }, { id: "asc" }],
      skip: (page - 1) * 25,
      take: 25,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        endDate: true,
        privacyState: true,
        privacyOperations: { select: { status: true } },
        retentionHolds: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 1,
          select: {
            id: true,
            decision: true,
            reason: true,
            reviewDueAt: true,
            createdAt: true,
          },
        },
      },
    }),
    db.employee.count({ where: { status: "LEFT" } }),
    db.retentionHold.findMany({
      where: { employeeId: null, releasedAt: null, decision: "RETAIN" },
      orderBy: { createdAt: "desc" },
      select: { id: true, scope: true, reason: true, reviewDueAt: true },
    }),
  ]);
  return {
    page,
    total,
    holds,
    employees: employees.map((e) => ({
      ...e,
      ageEligible:
        e.privacyState === "NORMAL" &&
        !!e.endDate &&
        e.endDate.toISOString().slice(0, 10) <=
          todayInParis(
            monthsBefore(now, getServerEnv().PRIVACY_ERASURE_AFTER_MONTHS),
          ),
      reviewRequired:
        !e.retentionHolds[0] ||
        e.retentionHolds[0].reviewDueAt.toISOString().slice(0, 10) <=
          todayInParis(now),
    })),
  };
}
export async function decideRetention(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
  now = new Date(),
) {
  const data = retentionDecisionSchema.parse(input);
  const today = todayInParis(now);
  if (data.reviewDate <= today || data.reviewDate > addCivilDays(today, 365))
    throw new ServiceError("INVALID_REVIEW_DATE");
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('harnois:scheduler',0))`;
    await lockStaff(tx);
    if (data.employeeId) await assertEmployeeWritable(tx, [data.employeeId]);
    await lockUsers(tx, [actor.userId]);
    await serviceAccess(tx, actor, retentionPermission, true);
    if (data.employeeId) {
      await tx.$queryRaw`SELECT id FROM "Employee" WHERE id=${data.employeeId} FOR UPDATE`;
      const e = await tx.employee.findUnique({
        where: { id: data.employeeId },
        select: { status: true },
      });
      if (e?.status !== "LEFT")
        throw new ServiceError("INVALID_EMPLOYEE_STATUS");
    } else if (data.decision === "REFER_FOR_ERASURE")
      throw new ServiceError("INVALID_REQUEST");
    await tx.retentionHold.updateMany({
      where: {
        scope: data.scope,
        employeeId: data.employeeId ?? null,
        releasedAt: null,
      },
      data: { releasedAt: now },
    });
    const row = await tx.retentionHold.create({
      data: {
        scope: data.scope,
        employeeId: data.employeeId,
        decision: data.decision,
        reason: data.reason,
        reviewDueAt: new Date(data.reviewDate + "T00:00:00Z"),
        decidedById: actor.userId,
        ...(data.decision === "RELEASE" ? { releasedAt: now } : {}),
      },
    });
    await writeAudit(tx, {
      userId: actor.userId,
      action: "PRIVACY_RETENTION_DECIDED",
      entityType: "RetentionHold",
      entityId: row.id,
      changes: {
        scope: row.scope,
        decision: row.decision,
        reviewDueAt: data.reviewDate,
      },
    });
    return { id: row.id };
  });
}
