import "server-only";
import { normalizeSearch } from "@/lib/search-text";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  softwareMutationSchema,
  softwareQuerySchema,
} from "@/lib/software-validation";
import { serviceAccess, type Actor } from "@/server/auth/service-access";
import { can } from "@/server/auth/permissions";
import { softwareTransaction, checkVersion, paginate } from "./software-common";
import { writeAudit } from "./audit";
import { ServiceError } from "./errors";
import { listSubscriptions } from "./subscriptions";
const select = {
  id: true,
  name: true,
  vendor: true,
  category: true,
  website: true,
  description: true,
  supplierId: true,
  logo: { select: { id: true, width: true, height: true } },
  updatedAt: true,
  supplier: { select: { id: true, name: true } },
  _count: { select: { plans: true, accounts: true } },
} as const;
export async function listSoftware(
  db: PrismaClient,
  actor: Actor,
  input: unknown = {},
) {
  await serviceAccess(db, actor, { action: "read", resource: "software" });
  const query = softwareQuerySchema.parse(input);
  const rows = await db.software.findMany({
    where: {
      OR: [
        { name: { contains: query.q, mode: "insensitive" } },
        { vendor: { contains: query.q, mode: "insensitive" } },
        { category: { contains: query.q, mode: "insensitive" } },
      ],
    },
    select,
    orderBy: { name: query.order },
  });
  return paginate(
    rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() })),
    query,
  );
}
export async function softwareDetail(
  db: PrismaClient,
  actor: Actor,
  id: string,
) {
  const context = await serviceAccess(db, actor, {
    action: "read",
    resource: "software",
  });
  const row = await db.software.findUnique({ where: { id }, select });
  if (!row) throw new ServiceError("NOT_FOUND", 404);
  const financial = can(context.user, "financials:read", {
    type: "financials",
  });
  const plans = await db.softwarePlan.findMany({
    where: { softwareId: id },
    select: {
      id: true,
      name: true,
      softwareId: true,
      billingCycle: true,
      currency: true,
      updatedAt: true,
      ...(financial ? { listPrice: true } : {}),
      _count: { select: { subscriptions: true } },
    },
    orderBy: { name: "asc" },
  });
  const subscriptions = financial
    ? await listSubscriptions(db, actor, { softwareId: id, pageSize: 100 })
    : null;
  const accounts = await db.softwareAccount.findMany({
    where: { softwareId: id },
    select: {
      id: true,
      identifier: true,
      status: true,
      isShared: true,
      mfaEnabled: true,
    },
    orderBy: { identifier: "asc" },
  });
  const totals = await db.subscription.aggregate({
    where: { plan: { softwareId: id } },
    _sum: { seats: true },
  });
  const used = await db.license.count({
    where: { subscription: { plan: { softwareId: id } }, revokedAt: null },
  });
  return {
    ...row,
    updatedAt: row.updatedAt.toISOString(),
    financial,
    plans: plans.map(({ listPrice, ...p }) => ({
      ...p,
      updatedAt: p.updatedAt.toISOString(),
      ...(financial ? { listPrice: listPrice?.toString() ?? null } : {}),
    })),
    subscriptions,
    accounts,
    seats: totals._sum.seats ?? 0,
    used,
  };
}
export async function softwareOptions(db: PrismaClient, actor: Actor) {
  await serviceAccess(db, actor, { action: "read", resource: "software" });
  return {
    software: await db.software.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    suppliers: await db.supplier.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  };
}
export async function mutateSoftware(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = softwareMutationSchema.parse(input);
  return softwareTransaction(
    db,
    actor,
    {
      action:
        data.operation === "delete" ? "archive" : data.id ? "update" : "create",
      resource: "software",
    },
    async (tx) => {
      const old = data.id
        ? await tx.software.findUnique({ where: { id: data.id } })
        : null;
      if (data.id) checkVersion(old, data.updatedAt);
      if (data.operation === "delete") {
        if (!old) throw new ServiceError("NOT_FOUND", 404);
        const used = await tx.software.findUniqueOrThrow({
          where: { id: old.id },
          select: {
            logo: { select: { id: true } },
            _count: { select: { plans: true, accounts: true, tickets: true } },
          },
        });
        if (used.logo)
          throw new ServiceError("REFERENCE_IN_USE", 409, { attachments: 1 });
        if (Object.values(used._count).some(Boolean))
          throw new ServiceError("REFERENCE_IN_USE", 409, used._count);
        await tx.software.delete({ where: { id: old.id } });
        await writeAudit(tx, {
          action: "SOFTWARE_DELETED",
          userId: actor.userId,
          entityType: "Software",
          entityId: old.id,
          changes: {},
        });
        return { id: old.id };
      }
      if (
        data.fields.supplierId &&
        !(await tx.supplier.count({ where: { id: data.fields.supplierId } }))
      )
        throw new ServiceError("NOT_FOUND", 404);
      const fields = {
        ...data.fields,
        searchText: normalizeSearch(
          [data.fields.name, data.fields.vendor].filter(Boolean).join(" "),
        ),
      };
      const saved = old
        ? await tx.software.update({ where: { id: old.id }, data: fields })
        : await tx.software.create({ data: fields });
      await writeAudit(tx, {
        action: old ? "SOFTWARE_UPDATED" : "SOFTWARE_CREATED",
        userId: actor.userId,
        entityType: "Software",
        entityId: saved.id,
        changes: { fields: Object.keys(data.fields) },
      });
      return { id: saved.id };
    },
  );
}
