import type { SoftwareQuery } from "./software-validation";
import { isWithinDays } from "./date-only";
export function matchesSubscription(
  row: {
    status: string;
    usable: boolean;
    used: number;
    seats: number;
    departed: number;
    nextRenewal: string | null;
    billingCycle: string;
    startDate: string;
  },
  q: SoftwareQuery,
  today: string,
) {
  return (
    (!q.status || row.status === q.status) &&
    (!q.current || (row.usable && row.billingCycle !== "ONE_TIME")) &&
    (!q.departed || row.departed > 0) &&
    (!q.capacity ||
      (q.capacity === "full"
        ? row.used >= row.seats
        : row.usable && row.seats > row.used)) &&
    (!q.renewalDays ||
      isWithinDays(row.nextRenewal, today, Number(q.renewalDays))) &&
    (!q.oneTimeYear ||
      (row.billingCycle === "ONE_TIME" &&
        row.status !== "CANCELLED" &&
        row.startDate <= today &&
        row.startDate.startsWith(q.oneTimeYear + "-")))
  );
}
