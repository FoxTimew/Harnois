import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { todayInParis, isWithinDays, dateOnly } from "@/lib/date-only";
import {
  nextRenewalDate,
  effectiveSubscriptionStatus,
} from "@/lib/subscription-status";
import { accountReviewSql } from "@/server/services/account-review";
import { enqueue, dedupeHash } from "@/server/notifications/enqueue";
import {
  digestCategories,
  type NotificationPayload,
} from "@/lib/notifications";
type Alert = {
  id: string;
  category: (typeof digestCategories)[number];
  occurrence: string;
};
export async function digestAlerts(
  tx: Prisma.TransactionClient,
  now: Date,
): Promise<Alert[]> {
  const today = todayInParis(now),
    alerts: Alert[] = [];
  // Subscriptions share their pure date policy. Pagination bounds each database result.
  let cursor: string | undefined;
  for (;;) {
    const subscriptions = await tx.subscription.findMany({
      where: cursor ? { id: { gt: cursor } } : {},
      orderBy: { id: "asc" },
      take: 200,
      include: {
        _count: { select: { licenses: { where: { revokedAt: null } } } },
      },
    });
    for (const s of subscriptions) {
      const due = nextRenewalDate(s, today),
        status = effectiveSubscriptionStatus(s, today);
      if (isWithinDays(due, today, 30)) {
        const threshold = isWithinDays(due, today, 7) ? 7 : 30;
        alerts.push({
          id: s.id,
          category: threshold === 7 ? "renewal7" : "renewal30",
          occurrence: `${due}:${threshold}`,
        });
      }
      if (["ACTIVE", "TRIAL"].includes(status) && s._count.licenses >= s.seats)
        alerts.push({ id: s.id, category: "full", occurrence: today });
    }
    if (subscriptions.length < 200) break;
    cursor = subscriptions.at(-1)!.id;
  }
  const review = accountReviewSql(today);
  const rows = await tx.$queryRaw<
    { id: string; category: Alert["category"]; deadline: Date | null }[]
  >(Prisma.sql`
    SELECT id,'warranty' AS category,"warrantyEndDate" AS deadline FROM "Equipment" WHERE status<>'RETIRED' AND "warrantyEndDate">=${today}::date AND "warrantyEndDate"<=${today}::date+60
    UNION ALL SELECT l.id,'departedSeats',NULL FROM "License" l JOIN "Employee" e ON e.id=l."employeeId" WHERE l."revokedAt" IS NULL AND e.status='LEFT'
    UNION ALL SELECT a.id,'accounts',NULL FROM "SoftwareAccount" a WHERE a.status<>'DELETED' AND ${review.any}
    UNION ALL SELECT a.id,'unreturned',NULL FROM "EquipmentAssignment" a JOIN "Employee" e ON e.id=a."employeeId" WHERE a."returnedAt" IS NULL AND e.status='LEFT'
    UNION ALL SELECT id,'lateLoans',NULL FROM "EquipmentAssignment" WHERE "returnedAt" IS NULL AND kind='LOAN' AND "expectedReturnDate"<${today}::date
    UNION ALL SELECT id,'lateInvoices',NULL FROM "Invoice" WHERE status='PENDING' AND "dueDate"<${today}::date`);
  alerts.push(
    ...rows.map((r) => ({
      id: r.id,
      category: r.category,
      occurrence: dateOnly(r.deadline) ?? today,
    })),
  );
  return alerts;
}
export async function sendDigestBatch(
  tx: Prisma.TransactionClient,
  cursor: string | null,
  now: Date,
) {
  const users = await tx.user.findMany({
    where: {
      id: cursor ? { gt: cursor } : undefined,
      isActive: true,
      role: { in: ["ADMIN", "IT_MANAGER"] },
    },
    orderBy: { id: "asc" },
    take: 5,
    include: { notificationPreferences: true },
  });
  if (users.length) {
    const alerts = await digestAlerts(tx, now),
      today = todayInParis(now);
    for (const user of users)
      for (const channel of ["EMAIL", "IN_APP"] as const) {
        if (
          user.notificationPreferences.some(
            (p) =>
              p.event === "DAILY_DIGEST" && p.channel === channel && !p.enabled,
          )
        )
          continue;
        const counts: NotificationPayload["counts"] = {};
        for (const category of digestCategories) {
          const keys = alerts
            .filter((a) => a.category === category)
            .map((a) => ({
              key: dedupeHash(
                "digest-alert",
                a.id,
                category,
                a.occurrence,
                user.id,
                channel,
              ),
            }));
          let count = 0;
          for (let i = 0; i < keys.length; i += 200)
            count += (
              await tx.notificationDedupe.createMany({
                data: keys.slice(i, i + 200),
                skipDuplicates: true,
              })
            ).count;
          if (count) counts[category] = count;
        }
        if (Object.keys(counts).length)
          await enqueue(tx, {
            key: `digest:${today}`,
            userId: user.id,
            channel,
            payload: { event: "DAILY_DIGEST", at: now.toISOString(), counts },
          });
      }
  }
  return { cursor: users.at(-1)?.id ?? cursor, done: users.length < 5 };
}
