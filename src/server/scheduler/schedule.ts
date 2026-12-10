import { addCivilDays, todayInParis } from "@/lib/date-only";
export const taskNames = [
  "privacy-candidates",
  "expire-subscriptions",
  "close-tickets",
  "checklist-overdue",
  "storage-cleanup",
  "purge-technical",
  "daily-digest",
  "purge-notifications",
  "purge-audit",
] as const;
export type TaskName = (typeof taskNames)[number];
const minutes: Record<TaskName, number> = {
  "privacy-candidates": 60,
  "expire-subscriptions": 10,
  "close-tickets": 5,
  "checklist-overdue": 20,
  "storage-cleanup": 30,
  "purge-technical": 40,
  "daily-digest": 480,
  "purge-notifications": 180,
  "purge-audit": 50,
};
export function parisInstant(day: string, minute: number) {
  const desired = Date.parse(`${day}T00:00:00Z`) + minute * 60000;
  let actual = desired;
  const formatter = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  for (let i = 0; i < 3; i++)
    actual +=
      desired -
      Date.parse(formatter.format(new Date(actual)).replace(" ", "T") + "Z");
  return new Date(actual);
}
export function taskSlot(
  name: TaskName,
  now: Date,
): { key: string; at: Date; next: Date } | null {
  if (name === "close-tickets") {
    let ms = Math.floor(+now / 3600000) * 3600000 + 300000;
    if (ms > +now) ms -= 3600000;
    return {
      key: new Date(ms).toISOString(),
      at: new Date(ms),
      next: new Date(ms + 3600000),
    };
  }
  let day = todayInParis(now);
  if (name === "purge-notifications") {
    const weekday = new Date(day + "T00:00:00Z").getUTCDay();
    day = addCivilDays(day, -((weekday + 6) % 7));
  }
  let at = parisInstant(day, minutes[name]);
  if (at > now) {
    if (name === "daily-digest") return null;
    day = addCivilDays(day, name === "purge-notifications" ? -7 : -1);
    at = parisInstant(day, minutes[name]);
  }
  return {
    key: day,
    at,
    next: parisInstant(
      addCivilDays(day, name === "purge-notifications" ? 7 : 1),
      minutes[name],
    ),
  };
}

export const taskLabels: Record<TaskName, string> = {
  "privacy-candidates": "Dossiers à examiner pour effacement",
  "expire-subscriptions": "Expiration des abonnements",
  "close-tickets": "Clôture des tickets résolus",
  "checklist-overdue": "Tâches de checklist en retard",
  "storage-cleanup": "Nettoyage du stockage",
  "purge-technical": "Purge des données techniques",
  "daily-digest": "Récapitulatif quotidien",
  "purge-notifications": "Purge des anciennes notifications",
  "purge-audit": "Purge du journal d’audit",
};
