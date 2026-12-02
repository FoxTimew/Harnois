import { z } from "zod";
import { tableQuerySchema } from "./table-query";
import { recordId } from "./admin-validation";
export const assignmentQuerySchema = tableQuerySchema.extend({
  sort: z.enum(["name"]).catch("name"),
  organizationId: recordId.optional().catch(undefined),
  departmentId: recordId.optional().catch(undefined),
  locationId: recordId.optional().catch(undefined),
  status: z
    .enum(["ONBOARDING", "ACTIVE", "OFFBOARDING"])
    .optional()
    .catch(undefined),
  noEquipment: z.enum(["true"]).optional().catch(undefined),
  noLicense: z.enum(["true"]).optional().catch(undefined),
});
export type AssignmentQuery = z.infer<typeof assignmentQuerySchema>;
export const assignmentDetailSchema = z.object({
  employeeId: recordId,
  kind: z.enum(["equipment", "licenses", "accounts"]),
  page: tableQuerySchema.shape.page,
});
