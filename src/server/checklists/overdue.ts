import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { todayInParis } from "@/lib/date-only";
import { lockStaff } from "@/server/locks";
import { effectiveItemDoneSql } from "./query";
import { checklistEvent } from "./events";
/** Operator-only scanner, no HTTP route. Read pages never emit or persist overdue events. */
export async function scanChecklistOverdue(
  db: PrismaClient,
  now = new Date(),
  checklistId?: string,
) {
  const today = todayInParis(now);
  return db.$transaction(
    async (tx) => {
      await lockStaff(tx);
      // Staff gate is shared with every task mutation; one scanner runs at a time.
      const scope = checklistId
        ? Prisma.sql`AND c.id=${checklistId}`
        : Prisma.empty;
      const rows = await tx.$queryRaw<
        { id: string; checklistId: string; dueDate: Date }[]
      >(
        Prisma.sql`SELECT i.id,i."checklistId",i."dueDate" FROM "ChecklistItem" i JOIN "Checklist" c ON c.id=i."checklistId" WHERE c.status IN ('PENDING','IN_PROGRESS') AND i."dueDate"<${today}::date AND NOT ${effectiveItemDoneSql(today, now)} ${scope} ORDER BY c.id,i.id`,
      );
      let emitted = 0;
      for (const row of rows) {
        const dueDate = row.dueDate.toISOString().slice(0, 10),
          dedupeKey = `overdue:${row.id}:${dueDate}`;
        if (
          await tx.checklistEvent.findUnique({
            where: { dedupeKey },
            select: { id: true },
          })
        )
          continue;
        await checklistEvent(tx, {
          checklistId: row.checklistId,
          itemId: row.id,
          type: "ITEM_OVERDUE",
          dedupeKey,
          metadata: { dueDate },
        });
        emitted++;
      }
      return { examined: rows.length, emitted };
    },
    { timeout: 30000 },
  );
}
