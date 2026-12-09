import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { todayInParis } from "@/lib/date-only";
import { effectiveSubscriptionStatus } from "@/lib/subscription-status";
import {
  effectiveTicketStatus,
  effectiveClosedAt,
} from "@/server/tickets/policy";
import { emitTicketEvent } from "@/server/tickets/events";
import { checklistEvent } from "@/server/checklists/events";
import { effectiveItemDoneSql } from "@/server/checklists/query";
import { writeAudit } from "@/server/services/audit";
import { lockStaff } from "@/server/locks";
import { getServerEnv } from "@/server/env";
import { getStorage, type Storage } from "@/server/storage";
import { cleanupStorageRow } from "@/server/storage/cleanup";
import { sendDigestBatch } from "./digest";
import type { TaskName } from "./schedule";
export async function runTaskBatch(
  tx: Prisma.TransactionClient,
  name: TaskName,
  cursor: string | null,
  now: Date,
  storage?: Storage,
) {
  const today = todayInParis(now),
    after = cursor ?? "";
  if (name === "daily-digest") return sendDigestBatch(tx, cursor, now);
  if (name === "expire-subscriptions") {
    await lockStaff(tx);
    const rows = await tx.subscription.findMany({
      where: { id: { gt: after }, status: { in: ["ACTIVE", "TRIAL"] } },
      orderBy: { id: "asc" },
      take: 50,
    });
    for (const row of rows)
      if (effectiveSubscriptionStatus(row, today) === "EXPIRED") {
        await tx.subscription.update({
          where: { id: row.id },
          data: { status: "EXPIRED" },
        });
        await tx.subscriptionEvent.create({
          data: {
            subscriptionId: row.id,
            type: "EXPIRED",
            beforeStatus: row.status,
            afterStatus: "EXPIRED",
            createdAt: now,
          },
        });
        await writeAudit(tx, {
          action: "SUBSCRIPTION_EXPIRED",
          entityType: "Subscription",
          entityId: row.id,
          changes: { before: row.status, after: "EXPIRED" },
        });
      }
    return { cursor: rows.at(-1)?.id ?? cursor, done: rows.length < 50 };
  }
  if (name === "close-tickets") {
    await lockStaff(tx);
    const rows = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM "Ticket" WHERE id>${after} AND status='RESOLVED' ORDER BY id LIMIT 50 FOR UPDATE`;
    for (const row of rows) {
      const ticket = await tx.ticket.findUniqueOrThrow({
        where: { id: row.id },
      });
      if (effectiveTicketStatus(ticket, now) !== "CLOSED") continue;
      await tx.ticket.update({
        where: { id: row.id },
        data: { status: "CLOSED", closedAt: effectiveClosedAt(ticket, now) },
      });
      await emitTicketEvent(tx, {
        ticketId: row.id,
        type: "STATUS_CHANGED",
        metadata: {
          before: "RESOLVED",
          after: "CLOSED",
          reason: "AUTO_CLOSED",
        },
        now,
      });
    }
    return { cursor: rows.at(-1)?.id ?? cursor, done: rows.length < 50 };
  }
  if (name === "checklist-overdue") {
    await lockStaff(tx);
    const rows = await tx.$queryRaw<
      { id: string; checklistId: string; dueDate: Date }[]
    >(
      Prisma.sql`SELECT i.id,i."checklistId",i."dueDate" FROM "ChecklistItem" i JOIN "Checklist" c ON c.id=i."checklistId" WHERE i.id>${after} AND c.status IN ('PENDING','IN_PROGRESS') AND i."dueDate"<${today}::date AND NOT ${effectiveItemDoneSql(today, now)} ORDER BY i.id LIMIT 50`,
    );
    for (const row of rows) {
      const dueDate = row.dueDate.toISOString().slice(0, 10);
      await checklistEvent(tx, {
        checklistId: row.checklistId,
        itemId: row.id,
        type: "ITEM_OVERDUE",
        dedupeKey: `overdue:${row.id}:${dueDate}`,
        metadata: { dueDate },
      });
    }
    return { cursor: rows.at(-1)?.id ?? cursor, done: rows.length < 50 };
  }
  if (name === "storage-cleanup") {
    const rows = await tx.storageCleanup.findMany({
      where: { id: { gt: after }, notBefore: { lte: now } },
      orderBy: { id: "asc" },
      take: 1,
    });
    for (const row of rows)
      await cleanupStorageRow(tx, row.id, storage ?? getStorage(), now);
    return { cursor: rows.at(-1)?.id ?? cursor, done: !rows.length };
  }
  if (name === "purge-notifications") {
    const cutoff = new Date(
      +now - getServerEnv().NOTIFICATION_RETENTION_DAYS * 86400000,
    );
    const rows = await tx.notification.findMany({
      where: {
        id: { gt: after },
        status: "SENT",
        OR: [
          { channel: "IN_APP", readAt: { lt: cutoff } },
          { channel: { in: ["EMAIL", "SMS"] }, sentAt: { lt: cutoff } },
        ],
      },
      orderBy: { id: "asc" },
      take: 200,
      select: { id: true },
    });
    await tx.notification.deleteMany({
      where: { id: { in: rows.map((r) => r.id) } },
    });
    return { cursor: rows.at(-1)?.id ?? cursor, done: rows.length < 200 };
  }
  // All current authentication namespaces have <=15 minute windows. Keep 24h conservatively;
  // recheck expiration in DELETE to preserve a concurrently renewed counter/session.
  let remaining = false;
  const cutoff = BigInt(+now - 86400000);
  for (const table of [
    "Session",
    "Verification",
    "NotificationSecret",
    "RateLimit",
  ] as const) {
    const field =
      table === "RateLimit"
        ? Prisma.sql`"lastRequest"<=${cutoff}`
        : Prisma.sql`"expiresAt"<=${now}`;
    const key = table === "NotificationSecret" ? "notificationId" : "id";
    const removed = await tx.$executeRaw(
      Prisma.sql`DELETE FROM ${Prisma.raw(`"${table}"`)} WHERE ${Prisma.raw(`"${key}"`)} IN (SELECT ${Prisma.raw(`"${key}"`)} FROM ${Prisma.raw(`"${table}"`)} WHERE ${field} LIMIT 200 FOR UPDATE SKIP LOCKED) AND ${field}`,
    );
    remaining ||= removed === 200;
  }
  return { cursor: null, done: !remaining };
}
