import { z } from "zod";
import { recordId } from "./admin-validation";
import { dateOnlySchema } from "./date-only";
import { returnSchema, assignmentSchema } from "./assignment-validation";

export const checklistTypes = ["ONBOARDING", "OFFBOARDING", "OTHER"] as const;
export const checklistStatuses = [
  "PENDING",
  "IN_PROGRESS",
  "DONE",
  "CANCELLED",
] as const;
export const checklistActionKeys = [
  "RETURN_ALL_EQUIPMENT",
  "REVOKE_ALL_LICENSES",
  "REVOKE_ALL_ACCESSES",
  "DEACTIVATE_USER",
  "INVITE_EMPLOYEE",
  "ASSIGN_EQUIPMENT",
  "GRANT_LICENSES",
  "GRANT_ACCOUNT_ACCESSES",
] as const;
export const checklistTypeLabels = {
  ONBOARDING: "Arrivée",
  OFFBOARDING: "Départ",
  OTHER: "Autre",
};
export const checklistStatusLabels = {
  PENDING: "À démarrer",
  IN_PROGRESS: "En cours",
  DONE: "Terminée",
  CANCELLED: "Annulée",
};
export const checklistActionLabels = {
  RETURN_ALL_EQUIPMENT: "Récupérer tout le matériel",
  REVOKE_ALL_LICENSES: "Retirer toutes les licences",
  REVOKE_ALL_ACCESSES: "Révoquer tous les accès",
  DEACTIVATE_USER: "Désactiver le compte Harnois",
  INVITE_EMPLOYEE: "Inviter dans Harnois",
  ASSIGN_EQUIPMENT: "Attribuer du matériel",
  GRANT_LICENSES: "Attribuer des licences",
  GRANT_ACCOUNT_ACCESSES: "Attribuer des accès",
};
const text = z.string().trim().max(4000);
export const templateItemSchema = z
  .object({
    id: recordId.optional(),
    label: z.string().trim().min(1).max(200),
    description: text.default(""),
    isRequired: z.boolean().default(true),
    isActive: z.boolean().default(true),
    dueOffsetDays: z
      .number()
      .int()
      .min(-3650)
      .max(3650)
      .nullable()
      .default(null),
    defaultAssigneeRole: z
      .enum(["ADMIN", "IT_MANAGER", "TECHNICIAN"])
      .nullable()
      .default(null),
    actionKey: z.enum(checklistActionKeys).nullable().default(null),
  })
  .strict();
export const templateSchema = z
  .object({
    id: recordId.optional(),
    version: z.number().int().positive().optional(),
    name: z.string().trim().min(1).max(120),
    type: z.enum(checklistTypes),
    description: text.default(""),
    isActive: z.boolean().default(true),
    items: z.array(templateItemSchema).min(1).max(100),
  })
  .strict()
  .refine((d) => d.items.some((i) => i.isActive && i.isRequired), {
    message: "Au moins une tâche active obligatoire est nécessaire.",
  })
  .refine(
    (d) =>
      new Set(d.items.flatMap((i) => (i.id ? [i.id] : []))).size ===
      d.items.filter((i) => i.id).length,
    { message: "Tâches dupliquées." },
  );
export const launchChecklistSchema = z
  .object({
    templateId: recordId,
    employeeId: recordId,
    referenceDate: dateOnlySchema.nullable().optional(),
  })
  .strict();
const version = z.number().int().positive();
export const checklistMutationSchema = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("start"), id: recordId, version }),
  z.strictObject({
    operation: z.literal("cancel"),
    id: recordId,
    version,
    reason: text.min(1),
  }),
  z.strictObject({
    operation: z.literal("reopen"),
    id: recordId,
    version,
    reason: text.min(1),
    itemId: recordId,
  }),
  z.strictObject({
    operation: z.literal("reschedule"),
    id: recordId,
    version,
    referenceDate: dateOnlySchema.nullable(),
  }),
]);
export const checklistItemMutationSchema = z.discriminatedUnion("operation", [
  z.strictObject({
    operation: z.literal("check"),
    id: recordId,
    version,
    confirmOptional: z.boolean().default(false),
  }),
  z.strictObject({
    operation: z.literal("uncheck"),
    id: recordId,
    version,
    reason: text.min(1),
  }),
  z.strictObject({
    operation: z.literal("comment"),
    id: recordId,
    version,
    message: text.min(1),
  }),
  z.strictObject({
    operation: z.literal("assign"),
    id: recordId,
    version,
    assigneeId: recordId.nullable(),
  }),
]);
export const executeChecklistSchema = z
  .object({
    id: recordId,
    version,
    confirmed: z.literal(true),
    confirmOptional: z.boolean().default(false),
    returns: z.array(returnSchema).max(1000).optional(),
    assignments: z
      .array(assignmentSchema.omit({ employeeId: true }))
      .min(1)
      .max(100)
      .optional(),
    subscriptionId: recordId.optional(),
    accountId: recordId.optional(),
    accessRole: z.string().trim().max(120).optional(),
  })
  .strict();
export const checklistQuerySchema = z.object({
  type: z.enum(checklistTypes).optional(),
  status: z.enum([...checklistStatuses, "ACTIVE"]).default("ACTIVE"),
  assigneeId: recordId.optional(),
  employeeId: recordId.optional(),
  organizationId: recordId.optional(),
  mine: z.literal("true").optional(),
  late: z.literal("true").optional(),
  taskLate: z.literal("true").optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ChecklistQuery = z.infer<typeof checklistQuerySchema>;
