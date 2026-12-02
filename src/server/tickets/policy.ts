import type { TicketPriority, TicketStatus } from "@/generated/prisma/client";
export const resolutionWindowMs = 168 * 3_600_000;
export const priorityHours: Record<TicketPriority, number> = {
  URGENT: 4,
  HIGH: 24,
  MEDIUM: 72,
  LOW: 168,
};
export const openTicketStatuses: TicketStatus[] = [
  "OPEN",
  "IN_PROGRESS",
  "WAITING",
];
export type TicketState = {
  status: TicketStatus;
  resolvedAt: Date | null;
  closedAt: Date | null;
};
export function effectiveTicketStatus(
  ticket: Pick<TicketState, "status" | "resolvedAt">,
  now: Date,
): TicketStatus {
  return ticket.status === "RESOLVED" &&
    ticket.resolvedAt &&
    now.getTime() >= ticket.resolvedAt.getTime() + resolutionWindowMs
    ? "CLOSED"
    : ticket.status;
}
export function effectiveClosedAt(ticket: TicketState, now: Date) {
  if (ticket.status === "CLOSED") return ticket.closedAt;
  return effectiveTicketStatus(ticket, now) === "CLOSED" && ticket.resolvedAt
    ? new Date(ticket.resolvedAt.getTime() + resolutionWindowMs)
    : null;
}
export function ticketDeadline(cycleStartedAt: Date, priority: TicketPriority) {
  return new Date(
    cycleStartedAt.getTime() + priorityHours[priority] * 3_600_000,
  );
}
export function ticketOverdue(
  ticket: Pick<TicketState, "status" | "resolvedAt"> & { dueAt: Date | null },
  now: Date,
) {
  return (
    openTicketStatuses.includes(effectiveTicketStatus(ticket, now)) &&
    !!ticket.dueAt &&
    ticket.dueAt < now
  );
}
