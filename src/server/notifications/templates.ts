import {
  eventLabels,
  digestLabels,
  notificationPath,
  notificationPayloadSchema,
  type NotificationPayload,
} from "@/lib/notifications";
import { formatDate } from "@/lib/format";
const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export function notificationText(payload: NotificationPayload) {
  const p = notificationPayloadSchema.parse(payload);
  return [
    eventLabels[p.event],
    p.privacyCount !== undefined
      ? `${p.privacyCount} dossier(s) à examiner. Aucun effacement automatique.`
      : null,
    p.number ? `Ticket #${p.number}` : null,
    p.ticketType
      ? `Type : ${{ INCIDENT: "Incident", REQUEST: "Demande", QUESTION: "Question" }[p.ticketType]}`
      : null,
    p.checklistType
      ? `Checklist : ${{ ONBOARDING: "Arrivée", OFFBOARDING: "Départ", OTHER: "Autre" }[p.checklistType]}`
      : null,
    p.priority
      ? `Priorité : ${{ LOW: "Basse", MEDIUM: "Moyenne", HIGH: "Haute", URGENT: "Urgente" }[p.priority]}`
      : null,
    p.before && p.after
      ? `Statut : ${{ OPEN: "Ouvert", IN_PROGRESS: "En cours", WAITING: "En attente", RESOLVED: "Résolu", CLOSED: "Fermé" }[p.before]} → ${{ OPEN: "Ouvert", IN_PROGRESS: "En cours", WAITING: "En attente", RESOLVED: "Résolu", CLOSED: "Fermé" }[p.after]}`
      : null,
    `Date : ${formatDate(p.at)}`,
    p.dueAt ? `Échéance : ${formatDate(p.dueAt)}` : null,
    ...(p.counts
      ? Object.entries(p.counts).map(
          ([k, v]) => `${digestLabels[k as keyof typeof digestLabels]} : ${v}`,
        )
      : []),
    ["FACTOR_ADDED", "FACTOR_REMOVED", "RECOVERY_USED", "MFA_RESET"].includes(
      p.event,
    )
      ? "Si vous n’êtes pas à l’origine de cette opération, contactez votre administrateur et changez votre mot de passe."
      : null,
    p.event === "MFA_RESET" ? "Toutes vos sessions ont été révoquées." : null,
  ]
    .filter(Boolean)
    .join("\n");
}
/** secretUrl exists only in worker memory, never in the durable consultable payload. */
export function renderNotification(
  payload: NotificationPayload,
  origin: string,
  secretUrl?: string,
) {
  const p = notificationPayloadSchema.parse(payload);
  const link = secretUrl ?? new URL(notificationPath(p), origin).href;
  const preferences = new URL("/profile/notifications", origin).href;
  const body = notificationText(p);
  return {
    subject: eventLabels[p.event],
    text: `Harnois\n\n${body}\n\nOuvrir : ${link}\nPréférences : ${preferences}`,
    html: `<!doctype html><html lang="fr"><body style="font-family:Arial,sans-serif;background:#f8f8f3;color:#253125;padding:24px"><main style="max-width:560px;margin:auto;background:white;padding:28px;border:1px solid #dce0d4;border-radius:12px"><p>harnois.</p><h1 style="font-size:24px">${escape(eventLabels[p.event])}</h1>${body
      .split("\n")
      .map((line) => `<p>${escape(line)}</p>`)
      .join(
        "",
      )}<p><a href="${escape(link)}">Ouvrir dans Harnois</a></p><p><a href="${escape(preferences)}">Mes préférences de notification</a></p></main></body></html>`,
  };
}
