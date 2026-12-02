import "server-only";
import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { recordId } from "@/lib/admin-validation";
import { tableQuerySchema } from "@/lib/table-query";
import { serviceAccess, type Actor } from "@/server/auth/service-access";
import { subscriptionIndicators } from "@/lib/subscription-status";
import { dateOnly, todayInParis } from "@/lib/date-only";
const schema = z.object({
  softwareId: recordId.optional().catch(undefined),
  accountId: recordId.optional().catch(undefined),
  equipmentPage: tableQuerySchema.shape.page,
  licensePage: tableQuerySchema.shape.page,
  accountPage: tableQuerySchema.shape.page,
});
export async function mySpace(
  db: PrismaClient,
  actor: Actor,
  input: unknown = {},
) {
  const query = schema.parse(input),
    { user } = await serviceAccess(db, actor),
    employeeId = user.employeeId;
  if (!employeeId)
    return {
      linked: false as const,
      query,
      equipment: [],
      licenses: [],
      accounts: [],
      more: { equipment: false, licenses: false, accounts: false },
    };
  const equipment = await db.equipmentAssignment.findMany({
    where: { employeeId, returnedAt: null },
    select: {
      id: true,
      kind: true,
      expectedReturnDate: true,
      equipment: { select: { id: true, name: true, assetTag: true } },
    },
    orderBy: [{ assignedAt: "desc" }, { id: "asc" }],
    skip: (query.equipmentPage - 1) * 20,
    take: 21,
  });
  const licenses = await db.license.findMany({
    where: {
      employeeId,
      revokedAt: null,
      ...(query.softwareId
        ? { subscription: { plan: { softwareId: query.softwareId } } }
        : {}),
    },
    select: {
      id: true,
      subscription: {
        select: {
          status: true,
          billingCycle: true,
          autoRenew: true,
          startDate: true,
          endDate: true,
          renewalDate: true,
          plan: {
            select: { name: true, software: { select: { name: true } } },
          },
        },
      },
    },
    orderBy: [{ assignedAt: "desc" }, { id: "asc" }],
    skip: (query.licensePage - 1) * 20,
    take: 21,
  });
  const accounts = await db.accountAccess.findMany({
    where: {
      employeeId,
      revokedAt: null,
      ...(query.accountId ? { accountId: query.accountId } : {}),
      ...(query.softwareId
        ? { account: { softwareId: query.softwareId } }
        : {}),
    },
    select: {
      id: true,
      account: {
        select: {
          id: true,
          identifier: true,
          status: true,
          url: true,
          mfaEnabled: true,
          software: { select: { name: true } },
        },
      },
    },
    orderBy: [{ grantedAt: "desc" }, { id: "asc" }],
    skip: (query.accountPage - 1) * 20,
    take: 21,
  });
  const today = todayInParis();
  return {
    linked: true as const,
    query,
    equipment: equipment.slice(0, 20).map((r) => ({
      ...r,
      expectedReturnDate: dateOnly(r.expectedReturnDate),
    })),
    licenses: licenses.slice(0, 20).map((r) => ({
      id: r.id,
      name: r.subscription.plan.software.name,
      plan: r.subscription.plan.name,
      ...subscriptionIndicators(r.subscription, today),
    })),
    accounts: accounts.slice(0, 20),
    more: {
      equipment: equipment.length > 20,
      licenses: licenses.length > 20,
      accounts: accounts.length > 20,
    },
  };
}
