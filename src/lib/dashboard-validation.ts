import { z } from "zod";
import { recordId } from "./admin-validation";
export const dashboardQuerySchema = z.object({
  organizationId: recordId.optional().catch(undefined),
});
