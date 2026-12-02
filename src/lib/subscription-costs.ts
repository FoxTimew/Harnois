import { Prisma } from "@/generated/prisma/browser";
import {
  effectiveSubscriptionStatus,
  type SubscriptionDates,
} from "./subscription-status";
import { todayInParis } from "./date-only";
import { formatMoney } from "./format";

export const CostDecimal = Prisma.Decimal.clone({
  precision: 40,
  rounding: Prisma.Decimal.ROUND_HALF_UP,
});
export type CostSubscription = SubscriptionDates & {
  unitPrice: string | InstanceType<typeof Prisma.Decimal>;
  seats: number;
};
export function subscriptionCosts(
  s: CostSubscription,
  today = todayInParis(),
  seats = s.seats,
) {
  const cycle = new CostDecimal(s.unitPrice.toString()).times(seats);
  const status = effectiveSubscriptionStatus(s, today);
  const current = status === "ACTIVE" || status === "TRIAL";
  const annual =
    !current || s.billingCycle === "ONE_TIME"
      ? new CostDecimal(0)
      : s.billingCycle === "YEARLY"
        ? cycle
        : cycle.times(12);
  return {
    cycle,
    annual,
    monthly: annual.div(12),
    oneTime: s.billingCycle === "ONE_TIME" ? cycle : new CostDecimal(0),
  };
}
export function totalSubscriptionCosts(
  rows: CostSubscription[],
  today = todayInParis(),
) {
  const annual = rows.reduce(
    (sum, s) => sum.plus(subscriptionCosts(s, today).annual),
    new CostDecimal(0),
  );
  const oneTime = rows.reduce(
    (sum, s) => sum.plus(subscriptionCosts(s, today).oneTime),
    new CostDecimal(0),
  );
  return { annual, monthly: annual.div(12), oneTime };
}
export function formatCost(
  value: InstanceType<typeof Prisma.Decimal> | string,
) {
  return formatMoney(
    new CostDecimal(value.toString()).toFixed(2, CostDecimal.ROUND_HALF_UP),
  );
}
