import { z } from "zod";
import { recordId } from "./admin-validation";
import {
  ticketStatuses,
  ticketPriorities,
  ticketTypes,
} from "./ticket-validation";
export const ticketEventSchemas = {
  CREATED: z
    .object({
      requesterId: recordId,
      priority: z.enum(ticketPriorities),
      type: z.enum(ticketTypes),
    })
    .strict(),
  COMMENTED: z.object({ isInternal: z.boolean() }).strict(),
  STATUS_CHANGED: z
    .object({
      before: z.enum(ticketStatuses),
      after: z.enum(ticketStatuses),
      reason: z.enum([
        "STARTED",
        "RELEASED",
        "WAITING",
        "RESUMED",
        "RESOLVED",
        "CONFIRMED",
        "DISPUTED",
        "REOPENED",
        "REQUESTER_REPLIED",
        "UNASSIGNED",
        "AUTO_CLOSED",
      ]),
    })
    .strict(),
  PRIORITY_CHANGED: z
    .object({
      before: z.enum(ticketPriorities),
      after: z.enum(ticketPriorities),
    })
    .strict(),
  ASSIGNED: z
    .object({ before: recordId.nullable(), after: recordId.nullable() })
    .strict(),
};
export const ticketEventNames = {
  CREATED: "ticket.created",
  COMMENTED: "ticket.commented",
  STATUS_CHANGED: "ticket.status_changed",
  PRIORITY_CHANGED: "ticket.priority_changed",
  ASSIGNED: "ticket.assigned",
} as const;
