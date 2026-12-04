import { z } from "zod";
import { recordId } from "./admin-validation";
export const checklistEventMetadata = z
  .object({
    itemId: recordId.optional(),
    templateId: recordId.optional(),
    employeeId: recordId.optional(),
    assigneeId: recordId.nullable().optional(),
    sourceLicenseId: recordId.optional(),
    sourceAccessId: recordId.optional(),
    actionKey: z.string().max(40).optional(),
    version: z.number().int().optional(),
    count: z.number().int().nonnegative().optional(),
    event: z
      .enum(["checklist.item_assigned", "checklist.item_overdue"])
      .optional(),
    dueDate: z.iso.date().nullable().optional(),
  })
  .strict();
export type ChecklistEventMetadata = z.infer<typeof checklistEventMetadata>;
