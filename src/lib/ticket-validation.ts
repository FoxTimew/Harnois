import { z } from "zod";
import { recordId } from "./admin-validation";
import { tableQuerySchema } from "./table-query";
import { normalizeSearch } from "./search-text";
export const ticketStatuses = [
  "OPEN",
  "IN_PROGRESS",
  "WAITING",
  "RESOLVED",
  "CLOSED",
] as const;
export const ticketPriorities = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export const ticketTypes = ["INCIDENT", "REQUEST", "QUESTION"] as const;
export const ticketStatusLabels = {
  OPEN: "Ouvert",
  IN_PROGRESS: "En cours",
  WAITING: "En attente",
  RESOLVED: "Résolu",
  CLOSED: "Fermé",
};
export const ticketPriorityLabels = {
  LOW: "Basse",
  MEDIUM: "Normale",
  HIGH: "Haute",
  URGENT: "Urgente",
};
export const ticketTypeLabels = {
  INCIDENT: "Incident",
  REQUEST: "Demande",
  QUESTION: "Question",
};
const text = (max: number) =>
  z
    .string()
    .transform((s) => s.replace(/\r\n?/g, "\n").trim())
    .pipe(z.string().min(1).max(max));
export const ticketCreateSchema = z
  .object({
    title: text(200),
    description: text(20_000),
    type: z.enum(ticketTypes),
    priority: z.enum(ticketPriorities),
    requesterId: recordId.optional(),
    equipmentId: recordId.nullish(),
    softwareId: recordId.nullish(),
  })
  .strict();
export const ticketCommentSchema = z
  .object({ body: text(10_000), isInternal: z.boolean().default(false) })
  .strict();
export const ticketTransitionSchema = z
  .object({
    action: z.enum([
      "start",
      "release",
      "wait",
      "resume",
      "resolve",
      "confirm",
      "dispute",
      "reopen",
    ]),
    updatedAt: z.iso.datetime(),
    body: text(10_000).optional(),
  })
  .strict();
export const ticketPrioritySchema = z
  .object({ priority: z.enum(ticketPriorities), updatedAt: z.iso.datetime() })
  .strict();
export const ticketAssignmentSchema = z
  .object({ assigneeId: recordId.nullable(), updatedAt: z.iso.datetime() })
  .strict();
export const ticketQuerySchema = z.object({
  q: z.string().max(200).default("").transform(normalizeSearch),
  status: z.enum(ticketStatuses).optional().catch(undefined),
  priority: z.enum(ticketPriorities).optional().catch(undefined),
  type: z.enum(ticketTypes).optional().catch(undefined),
  assigneeId: recordId.optional().catch(undefined),
  requesterId: recordId.optional().catch(undefined),
  equipmentId: recordId.optional().catch(undefined),
  softwareId: recordId.optional().catch(undefined),
  overdue: z.enum(["true", "false"]).optional().catch(undefined),
  open: z.enum(["true", "false"]).optional().catch(undefined),
  mine: z.enum(["true", "false"]).optional().catch(undefined),
  assignedToMe: z.enum(["true", "false"]).optional().catch(undefined),
  organizationId: recordId.optional().catch(undefined),
  page: tableQuerySchema.shape.page,
  pageSize: tableQuerySchema.shape.pageSize,
  columns: tableQuerySchema.shape.columns,
  sort: z
    .enum(["createdAt", "dueAt", "priority", "number"])
    .default("createdAt")
    .catch("createdAt"),
  order: z.enum(["asc", "desc"]).default("desc").catch("desc"),
});
export const ticketMessages: Record<string, string> = {
  TICKET_CLOSED: "Ce ticket est fermé. Seule l’équipe IT peut le rouvrir.",
  TICKET_RESOLVED:
    "Utilisez « Contester et rouvrir » pour répondre à la résolution.",
  TICKET_TRANSITION: "Cette transition n’est pas autorisée.",
  TICKET_REASON_REQUIRED:
    "Ajoutez un commentaire public pour expliquer cette action.",
  TICKET_RATE_LIMIT:
    "Vous avez créé 20 tickets dans la dernière heure. Réessayez plus tard.",
  TICKET_ASSIGNEE: "Choisissez un membre actif de l’équipe IT.",
  TICKET_REQUESTER: "Le demandeur doit être un employé non parti.",
  TICKET_ASSOCIATION:
    "Cet équipement ou logiciel n’est pas disponible pour cette demande.",
  TICKET_STALE: "Le ticket a changé. Rechargez la fiche avant de réessayer.",
};
