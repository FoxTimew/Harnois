import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { todayInParis } from "@/lib/date-only";
import { parisInstant } from "@/server/scheduler/schedule";
import { getServerEnv } from "@/server/env";
import { writeAudit } from "@/server/services/audit";

/** Same civil day, clamped to the last day of the destination month. */
export function monthsBefore(now: Date, months: number) {
  const [year, month, day] = todayInParis(now).split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 - months, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return parisInstant(target.toISOString().slice(0, 10), 0);
}
/** Called under the scheduler gate, shared by retention decisions. Recheck predicates in DELETE. */
export async function purgeRetentionBatch(
  tx: Prisma.TransactionClient,
  kind: "audit" | "notifications",
  now: Date,
) {
  const scope = kind === "audit" ? "AUDIT" : "NOTIFICATIONS";
  const held = await tx.retentionHold.count({
    where: { scope, decision: "RETAIN", releasedAt: null },
  });
  if (held) return { cursor: null, done: true };
  const env = getServerEnv();
  const predicate =
    kind === "audit"
      ? Prisma.sql`"createdAt" < ${monthsBefore(now, env.AUDIT_RETENTION_MONTHS)}`
      : Prisma.sql`((status='SENT' AND ((channel='IN_APP' AND "readAt" < ${new Date(+now - env.NOTIFICATION_RETENTION_DAYS * 86400000)}) OR (channel IN ('EMAIL','SMS') AND "sentAt" < ${new Date(+now - env.NOTIFICATION_RETENTION_DAYS * 86400000)}) OR (channel='IN_APP' AND "readAt" IS NULL AND "createdAt" < ${monthsBefore(now, env.NOTIFICATION_UNREAD_RETENTION_MONTHS)}))) OR (status='CANCELLED' AND "completedAt" < ${new Date(+now - env.NOTIFICATION_RETENTION_DAYS * 86400000)}))`;
  const table = Prisma.raw(kind === "audit" ? '"AuditLog"' : '"Notification"');
  const removed = await tx.$executeRaw(
    Prisma.sql`DELETE FROM ${table} WHERE id IN (SELECT id FROM ${table} WHERE ${predicate} ORDER BY id LIMIT 200 FOR UPDATE SKIP LOCKED) AND ${predicate}`,
  );
  if (removed)
    await writeAudit(tx, {
      action: "PRIVACY_RETENTION_PURGED",
      entityType: "Retention",
      entityId: scope,
      changes: { scope, count: removed },
    });
  return { cursor: null, done: removed < 200 };
}
