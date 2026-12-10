import { z } from "zod";
import { recordId } from "./admin-validation";

export const erasureEmployeeSchema = z
  .object({ employeeId: recordId })
  .strict();
export const confirmErasureSchema = erasureEmployeeSchema.extend({
  proof: z.string().min(20).max(2048),
  confirmation: z.literal("EFFACER"),
  reviewedElsewhere: z.literal(true),
  reviewedSharedAccounts: z.literal(true),
});
export const erasureLabels = {
  QUEUED: "En attente du registre",
  RUNNING: "Effacement en cours",
  WAITING_STORAGE: "En attente de suppression des fichiers",
  COMPLETE: "Données identifiantes effacées",
} as const;
export const erasedLabel = "Dossier effacé";
