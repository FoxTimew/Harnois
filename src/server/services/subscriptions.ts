import "server-only";
import type { PrismaClient, Prisma } from "@/generated/prisma/client";
import {
  subscriptionMutationSchema,
  softwareQuerySchema,
  type SoftwareQuery,
} from "@/lib/software-validation";
import {
  subscriptionIndicators,
  effectiveSubscriptionStatus,
  subscriptionStatusLabels,
} from "@/lib/subscription-status";
import {
  subscriptionCosts,
  totalSubscriptionCosts,
  formatCost,
} from "@/lib/subscription-costs";
import { dateOnly, todayInParis } from "@/lib/date-only";
import { serviceAccess, type Actor } from "@/server/auth/service-access";
import {
  softwareTransaction,
  checkVersion,
  paginate,
  exportLimit,
} from "./software-common";
import { writeAudit } from "./audit";
import { ServiceError } from "./errors";
import { csvRow } from "@/lib/csv";
import { matchesSubscription } from "@/lib/subscription-filter";
const include = {
  plan: {
    select: {
      id: true,
      name: true,
      softwareId: true,
      software: { select: { id: true, name: true } },
    },
  },
  organization: { select: { id: true, name: true } },
  licenses: {
    where: { revokedAt: null },
    select: { employee: { select: { status: true } } },
  },
} satisfies Prisma.SubscriptionInclude;
type Row = Prisma.SubscriptionGetPayload<{ include: typeof include }>;
function dto(row: Row, today: string) {
  const { licenses, ...s } = row,
    used = licenses.length,
    departed = licenses.filter((l) => l.employee.status === "LEFT").length;
  const costs = subscriptionCosts(row, today),
    departedCosts = subscriptionCosts(row, today, departed);
  return {
    ...s,
    unitPrice: s.unitPrice.toString(),
    startDate: dateOnly(s.startDate)!,
    endDate: dateOnly(s.endDate),
    renewalDate: dateOnly(s.renewalDate),
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
    storedStatus: s.status,
    ...subscriptionIndicators(row, today),
    used,
    departed,
    full: used >= row.seats,
    costs: {
      cycle: costs.cycle.toString(),
      monthly: costs.monthly.toString(),
      annual: costs.annual.toString(),
      oneTime: costs.oneTime.toString(),
      departedMonthly: departedCosts.monthly.toString(),
    },
  };
}
async function rows(
  db: PrismaClient | Prisma.TransactionClient,
  query: SoftwareQuery,
) {
  const today = todayInParis();
  const raw = await db.subscription.findMany({
    where: {
      ...(query.softwareId ? { plan: { softwareId: query.softwareId } } : {}),
      ...(query.organizationId ? { organizationId: query.organizationId } : {}),
      ...(query.q
        ? {
            OR: [
              { plan: { name: { contains: query.q, mode: "insensitive" } } },
              {
                plan: {
                  software: {
                    name: { contains: query.q, mode: "insensitive" },
                  },
                },
              },
              { contractRef: { contains: query.q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    include,
  });
  const data = raw
    .map((r) => dto(r, today))
    .filter((r) => matchesSubscription(r, query, today));
  data.sort((a, b) => {
    const compared =
      query.sort === "used"
        ? a.used - b.used
        : query.sort === "nextRenewal"
          ? (a.nextRenewal ?? "9999").localeCompare(b.nextRenewal ?? "9999")
          : query.sort === "status"
            ? a.status.localeCompare(b.status)
            : a.plan.software.name.localeCompare(b.plan.software.name, "fr");
    return (
      (query.order === "desc" ? -1 : 1) * (compared || a.id.localeCompare(b.id))
    );
  });
  const selected = new Set(data.map((s) => s.id));
  const costs = totalSubscriptionCosts(
    raw.filter((r) => selected.has(r.id)),
    today,
  );
  return {
    data,
    totals: {
      annual: costs.annual.toString(),
      monthly: costs.monthly.toString(),
      oneTime: costs.oneTime.toString(),
    },
  };
}
export async function listSubscriptions(
  db: PrismaClient,
  actor: Actor,
  input: unknown = {},
) {
  await serviceAccess(db, actor, { action: "read", resource: "subscriptions" });
  const query = softwareQuerySchema.parse(input),
    result = await rows(db, query);
  return {
    ...paginate(result.data, query),
    totals: result.totals,
    available: result.data.reduce(
      (sum, r) => sum + (r.usable ? Math.max(0, r.seats - r.used) : 0),
      0,
    ),
    organizations: await db.organization.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  };
}
export async function subscriptionDetail(
  db: PrismaClient,
  actor: Actor,
  id: string,
) {
  await serviceAccess(db, actor, { action: "read", resource: "subscriptions" });
  const row = await db.subscription.findUnique({ where: { id }, include });
  if (!row) throw new ServiceError("NOT_FOUND", 404);
  return dto(row, todayInParis());
}
export async function subscriptionOptions(db: PrismaClient, actor: Actor) {
  await serviceAccess(db, actor, { action: "read", resource: "subscriptions" });
  return {
    plans: await db.softwarePlan.findMany({
      select: {
        id: true,
        name: true,
        billingCycle: true,
        software: { select: { name: true } },
      },
      orderBy: { name: "asc" },
    }),
    organizations: await db.organization.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  };
}
export async function mutateSubscription(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = subscriptionMutationSchema.parse(input);
  return softwareTransaction(
    db,
    actor,
    { action: data.id ? "update" : "create", resource: "subscriptions" },
    async (tx) => {
      if (data.id)
        await tx.$queryRaw`SELECT "id" FROM "Subscription" WHERE "id"=${data.id} FOR UPDATE`;
      const old = data.id
        ? await tx.subscription.findUnique({
            where: { id: data.id },
            include: { plan: true },
          })
        : null;
      if (data.id) checkVersion(old, data.updatedAt);
      if (!old && data.operation !== "save")
        throw new ServiceError("INVALID_TRANSITION", 409);
      if (old?.status === "CANCELLED")
        throw new ServiceError("INVALID_TRANSITION", 409);
      const plan = await tx.softwarePlan.findUnique({
        where: { id: data.fields.planId },
      });
      if (!plan) throw new ServiceError("NOT_FOUND", 404);
      if (
        data.fields.organizationId &&
        !(await tx.organization.count({
          where: { id: data.fields.organizationId },
        }))
      )
        throw new ServiceError("NOT_FOUND", 404);
      const used = old
        ? await tx.license.count({
            where: { subscriptionId: old.id, revokedAt: null },
          })
        : 0;
      if (data.fields.seats < used) throw new ServiceError("SEATS_IN_USE", 409);
      if (
        old &&
        old.plan.softwareId !== plan.softwareId &&
        (await tx.license.count({ where: { subscriptionId: old.id } }))
      )
        throw new ServiceError("SOFTWARE_IMMUTABLE", 409);
      let status: "ACTIVE" | "TRIAL" | "EXPIRED" | "CANCELLED" =
        old?.status ?? data.initialStatus;
      const today = todayInParis();
      if (old && data.operation === "activate") {
        if (effectiveSubscriptionStatus(old, today) !== "TRIAL")
          throw new ServiceError("INVALID_TRANSITION", 409);
        status = "ACTIVE";
      }
      if (old && data.operation === "cancel") status = "CANCELLED";
      if (old && data.operation === "renew") {
        if (effectiveSubscriptionStatus(old, today) !== "EXPIRED")
          throw new ServiceError("INVALID_TRANSITION", 409);
        status = "ACTIVE";
        if (data.fields.endDate && data.fields.endDate < today)
          throw new ServiceError("INVALID_TRANSITION", 409);
      }
      if (
        old &&
        data.operation === "save" &&
        effectiveSubscriptionStatus(old, today) === "EXPIRED" &&
        (old.startDate.toISOString().slice(0, 10) !== data.fields.startDate ||
          dateOnly(old.endDate) !== data.fields.endDate)
      )
        throw new ServiceError("RENEW_REQUIRED", 409);
      const fields = {
        ...data.fields,
        status,
        startDate: new Date(data.fields.startDate),
        endDate: data.fields.endDate ? new Date(data.fields.endDate) : null,
        renewalDate: data.fields.renewalDate
          ? new Date(data.fields.renewalDate)
          : null,
      };
      const saved = old
        ? await tx.subscription.update({ where: { id: old.id }, data: fields })
        : await tx.subscription.create({ data: fields });
      const action = !old
        ? "SUBSCRIPTION_CREATED"
        : data.operation === "cancel"
          ? "SUBSCRIPTION_CANCELLED"
          : data.operation === "renew"
            ? "SUBSCRIPTION_RENEWED"
            : data.operation === "activate"
              ? "SUBSCRIPTION_ACTIVATED"
              : "SUBSCRIPTION_UPDATED";
      await writeAudit(tx, {
        action,
        userId: actor.userId,
        entityType: "Subscription",
        entityId: saved.id,
        changes: { fields: Object.keys(fields) },
      });
      return { id: saved.id };
    },
  );
}
export function exportFilters(query: SoftwareQuery) {
  const { softwareId, organizationId, employeeId, status, review, q } = query;
  return {
    subscriptionId: query.subscriptionId,
    softwareId,
    organizationId,
    employeeId,
    status,
    review,
    searchUsed: Boolean(q),
    reviewReason: query.reviewReason,
    capacity: query.capacity,
    renewalDays: query.renewalDays,
    current: query.current,
    departed: query.departed,
    oneTimeYear: query.oneTimeYear,
  };
}
export async function exportSubscriptions(
  db: PrismaClient,
  actor: Actor,
  input: unknown = {},
) {
  const query = softwareQuerySchema.parse(input);
  return softwareTransaction(
    db,
    actor,
    { action: "subscriptions:export", resource: "subscriptions" },
    async (tx) => {
      const { data } = await rows(tx, query);
      exportLimit(data);
      await writeAudit(tx, {
        action: "SUBSCRIPTIONS_EXPORTED",
        userId: actor.userId,
        entityType: "Subscription",
        changes: { count: data.length, filters: exportFilters(query) },
      });
      return (
        "\uFEFF" +
        csvRow([
          "logiciel",
          "offre",
          "organisation",
          "statut",
          "sieges",
          "utilises",
          "prochaine_echeance",
          "mensuel_ht_eur",
          "annuel_ht_eur",
          "achat_unique_ht_eur",
        ]) +
        data
          .map((r) =>
            csvRow([
              r.plan.software.name,
              r.plan.name,
              r.organization?.name ?? "",
              subscriptionStatusLabels[r.status],
              String(r.seats),
              String(r.used),
              r.nextRenewal ?? "",
              formatCost(r.costs.monthly),
              formatCost(r.costs.annual),
              formatCost(r.costs.oneTime),
            ]),
          )
          .join("")
      );
    },
  );
}
