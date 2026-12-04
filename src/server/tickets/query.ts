import "server-only";
import { Prisma, type TicketStatus } from "@/generated/prisma/client";
import { resolutionWindowMs, openTicketStatuses } from "./policy";
export function ticketStatusWhere(
  status: TicketStatus,
  now: Date,
): Prisma.TicketWhereInput {
  const cutoff = new Date(now.getTime() - resolutionWindowMs);
  if (status === "CLOSED")
    return {
      OR: [
        { status: "CLOSED" },
        { status: "RESOLVED", resolvedAt: { lte: cutoff } },
      ],
    };
  if (status === "RESOLVED")
    return {
      status,
      OR: [{ resolvedAt: { gt: cutoff } }, { resolvedAt: null }],
    };
  return { status };
}
export function ticketStatusSql(now: Date) {
  const cutoff = new Date(now.getTime() - resolutionWindowMs);
  return Prisma.sql`CASE WHEN t.status='RESOLVED' AND t."resolvedAt" <= ${cutoff} THEN 'CLOSED'::"TicketStatus" ELSE t.status END`;
}
export function ticketOverdueWhere(now: Date): Prisma.TicketWhereInput {
  return { status: { in: openTicketStatuses }, dueAt: { lt: now } };
}
