import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { softwareQuerySchema } from "@/lib/software-validation";
import { todayInParis } from "@/lib/date-only";
import { normalizeSearch } from "@/lib/search-text";
import { matchesSubscription } from "@/lib/subscription-filter";
import { serviceAccess, type Actor } from "@/server/auth/service-access";
import { subscriptionOverview } from "./subscription-overview";
import { paginate } from "./software-common";
import { ServiceError } from "./errors";
export async function listOperationalSubscriptions(
  db: PrismaClient,
  actor: Actor,
  input: unknown = {},
) {
  const query = softwareQuerySchema.parse(input);
  await serviceAccess(db, actor, {
    action: "subscriptions:read-operational",
    resource: "subscriptions",
  });
  const today = todayInParis(),
    overview = await subscriptionOverview(db, today, query.organizationId);
  const data = overview.rows.filter(
    (r) =>
      (!query.softwareId || r.softwareId === query.softwareId) &&
      (!query.q ||
        normalizeSearch(r.softwareName + " " + r.planName).includes(
          normalizeSearch(query.q),
        )) &&
      matchesSubscription(r, query, today),
  );
  data.sort(
    (a, b) =>
      (query.order === "desc" ? -1 : 1) *
      ((query.sort === "used"
        ? a.used - b.used
        : query.sort === "nextRenewal"
          ? (a.nextRenewal ?? "9999").localeCompare(b.nextRenewal ?? "9999")
          : query.sort === "status"
            ? a.status.localeCompare(b.status)
            : a.softwareName.localeCompare(b.softwareName, "fr")) ||
        a.id.localeCompare(b.id)),
  );
  return {
    ...paginate(data, query),
    organizations: await db.organization.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    available: data.reduce((sum, r) => sum + r.available, 0),
    used: data.reduce((sum, r) => sum + r.used, 0),
  };
}
export async function operationalSubscriptionDetail(
  db: PrismaClient,
  actor: Actor,
  id: string,
) {
  await serviceAccess(db, actor, {
    action: "subscriptions:read-operational",
    resource: "subscriptions",
  });
  const row = (
    await subscriptionOverview(db, todayInParis(), undefined, false, id)
  ).rows[0];
  if (!row) throw new ServiceError("NOT_FOUND", 404);
  return row;
}
