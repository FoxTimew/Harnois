import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import {
  effectiveSubscriptionStatus,
  nextRenewalDate,
  type SubscriptionDates,
} from "@/lib/subscription-status";
import { CostDecimal, subscriptionCosts } from "@/lib/subscription-costs";
import { isWithinDays } from "@/lib/date-only";

type Projection = SubscriptionDates & {
  id: string;
  seats: number;
  used: number;
  departed: number;
  softwareId: string;
  softwareName: string;
  planName: string;
  organizationId: string | null;
  organizationName: string | null;
  startDate: string;
  endDate: string | null;
  renewalDate: string | null;
  unitPrice?: string;
};
export async function subscriptionOverview(
  db: PrismaClient | Prisma.TransactionClient,
  today: string,
  organizationId?: string,
  financial = false,
  id?: string,
) {
  const raw = await db.$queryRaw<Projection[]>(Prisma.sql`
    WITH usage AS (
      SELECT l."subscriptionId", count(*)::int AS used,
        count(*) FILTER (WHERE e.status='LEFT')::int AS departed
      FROM "License" l JOIN "Employee" e ON e.id=l."employeeId"
      WHERE l."revokedAt" IS NULL GROUP BY l."subscriptionId"
    )
    SELECT s.id,s.seats,s.status,s."billingCycle",s."autoRenew",
      s."startDate"::text,s."endDate"::text,s."renewalDate"::text,s."organizationId",
      o.name AS "organizationName",p.name AS "planName",sw.id AS "softwareId",sw.name AS "softwareName",
      COALESCE(u.used,0)::int AS used,COALESCE(u.departed,0)::int AS departed
      ${financial ? Prisma.sql`,s."unitPrice"::text` : Prisma.empty}
    FROM "Subscription" s JOIN "SoftwarePlan" p ON p.id=s."planId"
    JOIN "Software" sw ON sw.id=p."softwareId"
    LEFT JOIN "Organization" o ON o.id=s."organizationId"
    LEFT JOIN usage u ON u."subscriptionId"=s.id
    WHERE TRUE ${organizationId ? Prisma.sql`AND s."organizationId"=${organizationId}` : Prisma.empty}
    ${id ? Prisma.sql`AND s.id=${id}` : Prisma.empty}
    ORDER BY sw.name,p.name,s.id`);
  if (raw.length > 2000)
    console.warn(
      JSON.stringify({
        code: "DASHBOARD_SUBSCRIPTION_THRESHOLD",
        count: raw.length,
        threshold: 2000,
      }),
    );
  let annual = new CostDecimal(0),
    departedAnnual = new CostDecimal(0),
    oneTime = new CostDecimal(0);
  const rows = raw.map((s) => {
    const status = effectiveSubscriptionStatus(s, today),
      nextRenewal = nextRenewalDate(s, today);
    const usable = status === "ACTIVE" || status === "TRIAL";
    if (financial) {
      const costs = subscriptionCosts({ ...s, unitPrice: s.unitPrice! }, today);
      annual = annual.plus(costs.annual);
      departedAnnual = departedAnnual.plus(
        subscriptionCosts({ ...s, unitPrice: s.unitPrice! }, today, s.departed)
          .annual,
      );
      if (
        s.billingCycle === "ONE_TIME" &&
        status !== "CANCELLED" &&
        s.startDate <= today &&
        s.startDate.slice(0, 4) === today.slice(0, 4)
      )
        oneTime = oneTime.plus(costs.oneTime);
    }
    const { unitPrice: _price, ...safe } = s;
    void _price;
    return {
      ...safe,
      storedStatus: s.status,
      status,
      nextRenewal,
      usable,
      available: usable ? Math.max(0, s.seats - s.used) : 0,
      full: s.used >= s.seats,
      renewalSoon: isWithinDays(nextRenewal, today, 30),
      renewal60: isWithinDays(nextRenewal, today, 60),
    };
  });
  return {
    rows,
    ...(financial
      ? {
          costs: {
            annual: annual.toString(),
            monthly: annual.div(12).toString(),
            departedAnnual: departedAnnual.toString(),
            departedMonthly: departedAnnual.div(12).toString(),
            oneTime: oneTime.toString(),
          },
        }
      : {}),
  };
}
