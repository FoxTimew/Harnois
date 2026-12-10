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
export const erasureKindLabels: Record<string, string> = {
  Employee: "Employé",
  User: "Compte utilisateur",
  Account: "Méthodes de connexion",
  Session: "Sessions",
  TotpFactor: "Facteur TOTP",
  WebAuthnCredential: "Clés de sécurité",
  RecoveryCode: "Codes de secours",
  Invitation: "Invitations",
  Verification: "Vérifications temporaires",
  RateLimit: "Compteurs de protection",
  EquipmentAssignment: "Mouvements de matériel",
  License: "Licences",
  AccountAccess: "Accès",
  SoftwareAccount: "Comptes individuels",
  Ticket: "Tickets",
  TicketComment: "Commentaires",
  TicketEvent: "Événements de tickets",
  Checklist: "Checklists",
  ChecklistItem: "Tâches",
  ChecklistEvent: "Événements de checklists",
  Notification: "Notifications",
  Attachment: "Fichiers",
  AuditLog: "Journal d’audit",
  RetentionHold: "Décisions de conservation",
};
