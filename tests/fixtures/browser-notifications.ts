import type { PrismaClient, Prisma } from "../../src/generated/prisma/client";
/** Delete only this browser fixture's technical outbox and anti-replay records. */
export async function cleanupBrowserNotifications(
  db: PrismaClient,
  userIds: string[],
  entityIds: string[] = [],
) {
  const where: Prisma.NotificationWhereInput = {
    OR: [{ userId: { in: userIds } }, { entityId: { in: entityIds } }],
  };
  const rows = await db.notification.findMany({
    where,
    select: { id: true, dedupeKey: true },
  });
  await db.auditLog.deleteMany({
    where: { entityId: { in: rows.map((r) => r.id) } },
  });
  await db.notification.deleteMany({ where });
  await db.notificationDedupe.deleteMany({
    where: { key: { in: rows.map((r) => r.dedupeKey) } },
  });
}
