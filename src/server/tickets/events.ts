import "server-only";
import type { Prisma, TicketEventType } from "@/generated/prisma/client";
import { ticketEventSchemas, ticketEventNames } from "@/lib/ticket-events";
import { writeAudit, type AuditAction } from "@/server/services/audit";
import { ticketNotifications } from "@/server/notifications/events";

/** Durable event and outbox emission in the caller's transaction. */
export async function emitTicketEvent(
  tx: Prisma.TransactionClient,
  input: {
    ticketId: string;
    actorId?: string;
    type: TicketEventType;
    metadata: unknown;
    commentId?: string;
    now: Date;
  },
) {
  const metadata = ticketEventSchemas[input.type].parse(input.metadata);
  const event = await tx.ticketEvent.create({
    data: {
      ticketId: input.ticketId,
      actorId: input.actorId,
      type: input.type,
      commentId: input.commentId,
      createdAt: input.now,
      metadata,
    },
  });
  await writeAudit(tx, {
    userId: input.actorId,
    action: ("TICKET_" + input.type) as AuditAction,
    entityType: "Ticket",
    entityId: input.ticketId,
    changes: metadata,
  });
  await ticketNotifications(tx, event);
  return { id: event.id, name: ticketEventNames[input.type] };
}
