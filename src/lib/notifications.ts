import { z } from "zod";
import { todayInParis } from "./date-only";

export const preferenceEvents = [
  "TICKET_CREATED",
  "TICKET_COMMENTED",
  "TICKET_STATUS_CHANGED",
  "TICKET_ASSIGNED",
  "TICKET_URGENT",
  "CHECKLIST_ASSIGNED",
  "CHECKLIST_OVERDUE",
  "DAILY_DIGEST",
] as const;
export const notificationEvents = [
  "PRIVACY_REVIEW",
  ...preferenceEvents,
  "INVITATION",
  "VERIFICATION",
  "PASSWORD_RESET",
  "FACTOR_ADDED",
  "FACTOR_REMOVED",
  "RECOVERY_USED",
  "MFA_RESET",
] as const;
export type NotificationEvent = (typeof notificationEvents)[number];
export const eventLabels: Record<NotificationEvent, string> = {
  PRIVACY_REVIEW: "Dossiers partis à examiner pour effacement",
  TICKET_CREATED: "Ticket créé",
  TICKET_COMMENTED: "Nouveau commentaire public",
  TICKET_STATUS_CHANGED: "Statut du ticket modifié",
  TICKET_ASSIGNED: "Ticket attribué",
  TICKET_URGENT: "Ticket urgent",
  CHECKLIST_ASSIGNED: "Tâche attribuée",
  CHECKLIST_OVERDUE: "Tâche en retard",
  DAILY_DIGEST: "Récapitulatif quotidien",
  INVITATION: "Votre invitation à Harnois",
  VERIFICATION: "Confirmez votre adresse email",
  PASSWORD_RESET: "Réinitialisez votre mot de passe",
  FACTOR_ADDED: "Facteur de sécurité ajouté",
  FACTOR_REMOVED: "Facteur de sécurité supprimé",
  RECOVERY_USED: "Code de secours utilisé",
  MFA_RESET: "Double authentification réinitialisée",
};
export const digestCategories = [
  "renewal7",
  "renewal30",
  "warranty",
  "full",
  "departedSeats",
  "accounts",
  "unreturned",
  "lateLoans",
  "lateInvoices",
] as const;
export const digestLabels: Record<(typeof digestCategories)[number], string> = {
  renewal7: "Renouvellements sous 7 jours",
  renewal30: "Renouvellements sous 30 jours",
  warranty: "Garanties sous 60 jours",
  full: "Abonnements complets",
  departedSeats: "Sièges d’employés partis",
  accounts: "Comptes à revoir",
  unreturned: "Matériel non restitué",
  lateLoans: "Prêts en retard",
  lateInvoices: "Factures en retard",
};
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const notificationPayloadSchema = z
  .object({
    event: z.enum(notificationEvents),
    privacyCount: z.number().int().nonnegative().optional(),
    at: z.iso.datetime(),
    entityId: id.optional(),
    number: z.number().int().positive().optional(),
    priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
    ticketType: z.enum(["INCIDENT", "REQUEST", "QUESTION"]).optional(),
    before: z
      .enum(["OPEN", "IN_PROGRESS", "WAITING", "RESOLVED", "CLOSED"])
      .optional(),
    after: z
      .enum(["OPEN", "IN_PROGRESS", "WAITING", "RESOLVED", "CLOSED"])
      .optional(),
    dueAt: z.iso.datetime().nullable().optional(),
    checklistType: z.enum(["ONBOARDING", "OFFBOARDING", "OTHER"]).optional(),
    counts: z
      .partialRecord(z.enum(digestCategories), z.number().int().nonnegative())
      .optional(),
  })
  .strict();
export type NotificationPayload = z.infer<typeof notificationPayloadSchema>;
export const mandatoryEvent = (event: string) =>
  !preferenceEvents.includes(event as (typeof preferenceEvents)[number]);
export function notificationPath(p: NotificationPayload) {
  if (p.event === "PRIVACY_REVIEW") return "/admin/privacy";
  if (p.event.startsWith("TICKET_")) return `/tickets/${p.entityId}`;
  if (p.event.startsWith("CHECKLIST_")) return `/checklists/${p.entityId}`;
  if (p.event === "DAILY_DIGEST") return "/dashboard";
  return "/profile/security";
}
export const preferenceInputSchema = z
  .object({
    preferences: z
      .array(
        z
          .object({
            event: z.enum(preferenceEvents),
            channel: z.enum(["IN_APP", "EMAIL", "SMS"]),
            enabled: z.boolean(),
          })
          .strict(),
      )
      .max(24),
    ticketCreatedEmail: z.enum(["ALL", "HIGH_URGENT", "NONE"]),
    smsQuietEnabled: z.boolean(),
    smsQuietStart: z.number().int().min(0).max(1439),
    smsQuietEnd: z.number().int().min(0).max(1439),
  })
  .strict();

/** Minutes in the Paris civil calendar; moving by actual minutes handles both DST transitions. */
export function quietUntil(
  now: Date,
  settings?: {
    smsQuietEnabled: boolean;
    smsQuietStart: number;
    smsQuietEnd: number;
  } | null,
) {
  const {
    smsQuietEnabled = true,
    smsQuietStart = 1200,
    smsQuietEnd = 480,
  } = settings ?? {};
  if (!smsQuietEnabled || smsQuietStart === smsQuietEnd) return now;
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Paris",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const isQuiet = (date: Date) => {
    const [h, m] = formatter.format(date).split(":").map(Number);
    const n = h * 60 + m;
    return smsQuietStart < smsQuietEnd
      ? n >= smsQuietStart && n < smsQuietEnd
      : n >= smsQuietStart || n < smsQuietEnd;
  };
  let date = now;
  for (let i = 0; isQuiet(date) && i < 1560; i++)
    date = new Date(Math.floor(+date / 60000) * 60000 + 60000);
  return date;
}
export function workerHealth(
  rows: { state: string; lastSeenAt: Date }[],
  now = new Date(),
) {
  if (!rows.length) return "never" as const;
  if (rows.some((r) => r.state === "RUNNING" && +now - +r.lastSeenAt <= 300000))
    return "running" as const;
  if (
    rows.some((r) => r.state === "DRAINING" && +now - +r.lastSeenAt <= 300000)
  )
    return "draining" as const;
  return "stopped" as const;
}
export const digestDay = todayInParis;

export const statusLabels = {
  PENDING: "En attente",
  PROCESSING: "En cours d’envoi",
  SENT: "Envoyée",
  FAILED: "Échec",
  UNCERTAIN: "Envoi incertain",
  CANCELLED: "Annulée",
};
