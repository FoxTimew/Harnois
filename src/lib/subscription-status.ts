import { dateOnly, todayInParis } from "./date-only";

export type SubscriptionDates = {
  status: "TRIAL" | "ACTIVE" | "CANCELLED" | "EXPIRED";
  billingCycle: "MONTHLY" | "YEARLY" | "ONE_TIME";
  startDate: Date | string;
  endDate: Date | string | null;
  renewalDate: Date | string | null;
  autoRenew: boolean;
};
export const subscriptionStatusLabels = {
  UPCOMING: "À venir",
  TRIAL: "Essai",
  ACTIVE: "Actif",
  CANCELLED: "Annulé",
  EXPIRED: "Expiré",
} as const;
export type EffectiveSubscriptionStatus = keyof typeof subscriptionStatusLabels;
const civil = (date: Date | string) =>
  typeof date === "string" ? date.slice(0, 10) : dateOnly(date)!;

/** The only status policy. Reads never persist time-derived transitions. */
export function effectiveSubscriptionStatus(
  s: SubscriptionDates,
  today = todayInParis(),
): EffectiveSubscriptionStatus {
  if (s.status === "CANCELLED" || s.status === "EXPIRED") return s.status;
  if (s.endDate && civil(s.endDate) < today) return "EXPIRED";
  if (civil(s.startDate) > today) return "UPCOMING";
  return s.status;
}
/** Preserve the original day anchor: Jan 31 -> Feb 28 -> Mar 31. */
export function advanceCivilCycle(
  anchor: string,
  cycle: "MONTHLY" | "YEARLY",
  count: number,
): string {
  const [year, month, day] = anchor.split("-").map(Number);
  const absoluteMonth =
    year * 12 + month - 1 + count * (cycle === "YEARLY" ? 12 : 1);
  const y = Math.floor(absoluteMonth / 12),
    m = absoluteMonth % 12;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return `${String(y).padStart(4, "0")}-${String(m + 1).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}
export function nextRenewalDate(
  s: SubscriptionDates,
  today = todayInParis(),
): string | null {
  if (s.billingCycle === "ONE_TIME") return null;
  const status = effectiveSubscriptionStatus(s, today);
  if (status === "CANCELLED" || status === "EXPIRED") return null;
  if (!s.autoRenew) return s.renewalDate ? civil(s.renewalDate) : null;
  const anchor = civil(s.renewalDate ?? s.startDate);
  let count = s.renewalDate ? 0 : 1;
  let next = advanceCivilCycle(anchor, s.billingCycle, count);
  while (next.length === 10 && next < today)
    next = advanceCivilCycle(anchor, s.billingCycle, ++count);
  if (next.length !== 10) return null;
  return s.endDate && next > civil(s.endDate) ? null : next;
}
export function subscriptionIndicators(
  s: SubscriptionDates,
  today = todayInParis(),
) {
  const status = effectiveSubscriptionStatus(s, today),
    nextRenewal = nextRenewalDate(s, today);
  const days = nextRenewal
    ? (Date.parse(nextRenewal + "T00:00:00Z") -
        Date.parse(today + "T00:00:00Z")) /
      86400000
    : null;
  return {
    status,
    nextRenewal,
    renewalSoon: days !== null && days >= 0 && days < 30,
    usable: status === "ACTIVE" || status === "TRIAL",
  };
}
