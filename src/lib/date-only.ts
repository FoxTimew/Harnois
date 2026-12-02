import { z } from "zod";

/** Civil dates use UTC midnight for PostgreSQL date, never a browser timezone. */
export const dateOnlySchema = z.iso
  .date({ error: "Date de calendrier invalide." })
  .refine((value) => !value.startsWith("0000"), "Année invalide.");
export function parseCivilDate(value: string): string {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  return dateOnlySchema.parse(
    match ? `${match[3]}-${match[2]}-${match[1]}` : value,
  );
}
export function dateOnly(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}
export function todayInParis(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function displayCivilDate(value: string | null): string {
  if (!value) return "—";
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

/** Calendar arithmetic, independent of DST and the server/browser timezone. */
export function addCivilDays(date: string, days: number): string {
  const result = new Date(date + "T00:00:00Z");
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}
export function civilWindow(today: string, days: number) {
  return { from: today, to: addCivilDays(today, days) };
}
/** "Within N days" includes both today and today + N. */
export function isWithinDays(date: string | null, today: string, days: number) {
  const { from, to } = civilWindow(today, days);
  return date !== null && date >= from && date <= to;
}
