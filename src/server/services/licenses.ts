import "server-only";
import {
  assertEmployeeVisible,
  assertItemVisible,
  publicPerson,
} from "@/server/privacy/access";
import { lockEmployeeChecklists } from "@/server/locks";
import { generateProviderTask } from "@/server/checklists/generated-tasks";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  licenseGrantSchema,
  revokeSchema,
  licenseKeySchema,
  softwareQuerySchema,
  type SoftwareQuery,
} from "@/lib/software-validation";
import {
  subscriptionIndicators,
  subscriptionStatusLabels,
} from "@/lib/subscription-status";
import { todayInParis } from "@/lib/date-only";
import { recordId } from "@/lib/admin-validation";
import { serviceAccess, type Actor } from "@/server/auth/service-access";
import { assertPermission } from "@/server/auth/permissions";
import { encryptSecret, decryptSecret } from "@/server/crypto";
import { getServerEnv } from "@/server/env";
import {
  softwareTransaction,
  checkVersion,
  eligibleEmployees,
  personSelect,
  paginate,
  exportLimit,
} from "./software-common";
import { writeAudit } from "./audit";
import { ServiceError } from "./errors";
import { csvRow } from "@/lib/csv";
import { exportFilters } from "./subscriptions";
const select = {
  id: true,
  employeeId: true,
  subscriptionId: true,
  assignedAt: true,
  revokedAt: true,
  updatedAt: true,
  employee: { select: personSelect },
  subscription: {
    select: {
      id: true,
      status: true,
      startDate: true,
      endDate: true,
      renewalDate: true,
      autoRenew: true,
      billingCycle: true,
      plan: {
        select: {
          name: true,
          software: {
            select: {
              id: true,
              name: true,
              logo: { select: { id: true, width: true, height: true } },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.LicenseSelect;
function licenseWhere(
  query: SoftwareQuery,
  employeeId?: string | null,
): Prisma.LicenseWhereInput {
  return {
    employee: { privacyState: "NORMAL" },
    ...(employeeId ? { employeeId } : {}),
    ...(query.subscriptionId ? { subscriptionId: query.subscriptionId } : {}),
    subscription: {
      ...(query.organizationId ? { organizationId: query.organizationId } : {}),
      plan: {
        ...(query.softwareId ? { softwareId: query.softwareId } : {}),
        ...(query.q
          ? { software: { name: { contains: query.q, mode: "insensitive" } } }
          : {}),
      },
    },
  };
}
export async function listLicenses(
  db: PrismaClient,
  actor: Actor,
  input: unknown = {},
) {
  const query = softwareQuerySchema
    .extend({ subscriptionId: recordId.optional() })
    .parse(input);
  const context = await serviceAccess(db, actor);
  const employeeId =
    context.user.role === "EMPLOYEE"
      ? context.user.employeeId
      : query.employeeId;
  assertPermission(context.user, "read", {
    type: "licenses",
    ownerEmployeeId: employeeId,
  });
  const data = await licenseRows(
    db,
    licenseWhere(query, employeeId),
    context.user.role !== "EMPLOYEE",
  );
  return paginate(
    data.filter((r) => !query.status || r.status === query.status),
    query,
  );
}
export async function licenseDetail(
  db: PrismaClient,
  actor: Actor,
  id: string,
) {
  const context = await serviceAccess(db, actor);
  const row = await db.license.findUnique({
    where: { id },
    select: { employeeId: true },
  });
  if (!row) throw new ServiceError("NOT_FOUND", 404);
  await assertEmployeeVisible(db, row.employeeId);
  assertPermission(context.user, "read", {
    type: "licenses",
    ownerEmployeeId: row.employeeId,
  });
  return (await licenseRows(db, { id }, context.user.role !== "EMPLOYEE"))[0];
}
export async function employeeLicenses(
  db: PrismaClient,
  actor: Actor,
  requestedEmployeeId?: string,
) {
  const context = await serviceAccess(db, actor);
  const employeeId =
    context.user.role === "EMPLOYEE"
      ? context.user.employeeId
      : requestedEmployeeId;
  assertPermission(context.user, "read", {
    type: "licenses",
    ownerEmployeeId: employeeId,
  });
  if (!employeeId) throw new ServiceError("FORBIDDEN", 403);
  await assertEmployeeVisible(db, employeeId);
  return licenseRows(db, { employeeId }, context.user.role !== "EMPLOYEE");
}
async function licenseRows(
  db: PrismaClient | Prisma.TransactionClient,
  where: Prisma.LicenseWhereInput,
  internal: boolean,
) {
  const data = await db.license.findMany({
    where,
    select,
    orderBy: [{ assignedAt: "desc" }, { id: "asc" }],
  });
  // Never select the ciphertext for ordinary reads, even for administrators.
  const present = internal
    ? new Set(
        (
          await db.license.findMany({
            where: { AND: [where, { licenseKey: { not: null } }] },
            select: { id: true },
          })
        ).map((r) => r.id),
      )
    : new Set<string>();
  const today = todayInParis();
  return data.map(({ subscription, employee, ...l }) => ({
    ...l,
    assignedAt: l.assignedAt.toISOString(),
    revokedAt: l.revokedAt?.toISOString() ?? null,
    updatedAt: l.updatedAt.toISOString(),
    software: subscription.plan.software,
    planName: subscription.plan.name,
    ...(internal
      ? {
          employee: publicPerson(employee),
          hasKey: employee.privacyState === "NORMAL" && present.has(l.id),
        }
      : {}),
    ...subscriptionIndicators(subscription, today),
    active:
      l.revokedAt === null &&
      subscriptionIndicators(subscription, today).usable,
  }));
}
export async function grantLicenses(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = licenseGrantSchema.parse(input);
  return softwareTransaction(
    db,
    actor,
    { action: "create", resource: "licenses" },
    (tx) => grantLicensesInTransaction(tx, actor, data),
  );
}
export async function grantLicensesInTransaction(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: unknown,
) {
  const data = licenseGrantSchema.parse(input);
  await serviceAccess(tx, actor, { action: "create", resource: "licenses" });
  await lockEmployeeChecklists(tx, data.employeeIds);

  await tx.$queryRaw`SELECT "id" FROM "Subscription" WHERE "id"=${data.subscriptionId} FOR UPDATE`;
  const s = await tx.subscription.findUnique({
    where: { id: data.subscriptionId },
  });
  if (!s) throw new ServiceError("NOT_FOUND", 404);
  if (!subscriptionIndicators(s).usable)
    throw new ServiceError("SUBSCRIPTION_INACTIVE", 409);
  await eligibleEmployees(tx, data.employeeIds);
  const used = await tx.license.count({
    where: { subscriptionId: s.id, revokedAt: null },
  });
  if (used + data.employeeIds.length > s.seats)
    throw new ServiceError("CAPACITY_EXCEEDED", 409);
  const ids: string[] = [];
  for (const employeeId of [...data.employeeIds].sort()) {
    const row = await tx.license.create({
      data: { id: randomUUID(), subscriptionId: s.id, employeeId },
      select: { id: true },
    });
    ids.push(row.id);
    await writeAudit(tx, {
      action: "LICENSE_GRANTED",
      userId: actor.userId,
      entityType: "License",
      entityId: row.id,
      changes: { employeeId, parentId: s.id },
    });
  }
  return { ids };
}

export async function revokeLicenseRows(
  tx: Prisma.TransactionClient,
  actor: Actor,
  where: Prisma.LicenseWhereInput,
) {
  const data = await tx.license.findMany({
    where: { AND: [where, { revokedAt: null }] },
    select: {
      id: true,
      employeeId: true,
      subscriptionId: true,
      subscription: {
        select: { plan: { select: { software: { select: { name: true } } } } },
      },
    },
  });
  await lockEmployeeChecklists(
    tx,
    data.map((row) => row.employeeId),
  );
  for (const id of [...new Set(data.map((l) => l.subscriptionId))].sort())
    await tx.$queryRaw`SELECT "id" FROM "Subscription" WHERE "id"=${id} FOR UPDATE`;
  for (const row of data) {
    await generateProviderTask(tx, actor, {
      employeeId: row.employeeId,
      licenseId: row.id,
      software: row.subscription.plan.software.name,
    });
    await tx.license.update({
      where: { id: row.id },
      data: { revokedAt: new Date() },
    });
    await writeAudit(tx, {
      action: "LICENSE_REVOKED",
      userId: actor.userId,
      entityType: "License",
      entityId: row.id,
      changes: { employeeId: row.employeeId, parentId: row.subscriptionId },
    });
  }
  return data.length;
}
export async function revokeLicenses(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const { ids } = revokeSchema.parse(input);
  return softwareTransaction(
    db,
    actor,
    { action: "archive", resource: "licenses" },
    async (tx) => ({
      count: await revokeLicenseRows(tx, actor, { id: { in: ids } }),
    }),
  );
}
export async function saveLicenseKey(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = licenseKeySchema.parse(input);
  return softwareTransaction(
    db,
    actor,
    { action: "licenses:reveal-key", resource: "licenses" },
    async (tx) => {
      await assertItemVisible(tx, "License", data.id);
      const row = await tx.license.findUnique({
        where: { id: data.id },
        select: { id: true, updatedAt: true },
      });
      checkVersion(row, data.updatedAt);
      await tx.license.update({
        where: { id: data.id },
        data: {
          licenseKey: encryptSecret(
            data.value,
            getServerEnv(),
            `license:${data.id}`,
          ),
        },
      });
      await writeAudit(tx, {
        action: "LICENSE_KEY_UPDATED",
        userId: actor.userId,
        entityType: "License",
        entityId: data.id,
        changes: {},
      });
    },
    true,
  );
}
export async function revealLicenseKey(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const id = recordId.parse(input);
  return softwareTransaction(
    db,
    actor,
    { action: "licenses:reveal-key", resource: "licenses" },
    async (tx) => {
      await assertItemVisible(tx, "License", id);
      const row = await tx.license.findUnique({
        where: { id },
        select: { licenseKey: true },
      });
      if (!row?.licenseKey) throw new ServiceError("NOT_FOUND", 404);
      const value = decryptSecret(
        row.licenseKey,
        getServerEnv(),
        `license:${id}`,
      );
      await writeAudit(tx, {
        action: "LICENSE_KEY_REVEALED",
        userId: actor.userId,
        entityType: "License",
        entityId: id,
        changes: {},
      });
      return value;
    },
    true,
  );
}
export async function exportLicenses(
  db: PrismaClient,
  actor: Actor,
  input: unknown = {},
) {
  const query = softwareQuerySchema.parse(input);
  return softwareTransaction(
    db,
    actor,
    { action: "licenses:export", resource: "licenses" },
    async (tx) => {
      const data = (
        await licenseRows(tx, licenseWhere(query, query.employeeId), true)
      ).filter(
        (r) =>
          (!query.q ||
            r.software.name
              .toLocaleLowerCase("fr")
              .includes(query.q.toLocaleLowerCase("fr"))) &&
          (!query.status || r.status === query.status),
      );
      exportLimit(data);
      await writeAudit(tx, {
        action: "LICENSES_EXPORTED",
        userId: actor.userId,
        entityType: "License",
        changes: { count: data.length, filters: exportFilters(query) },
      });
      return (
        "\uFEFF" +
        csvRow([
          "logiciel",
          "offre",
          "employe",
          "statut_abonnement",
          "attribue_le",
          "retire_le",
        ]) +
        data
          .map((r) =>
            csvRow([
              r.software.name,
              r.planName,
              `${r.employee?.firstName} ${r.employee?.lastName}`,
              subscriptionStatusLabels[r.status],
              r.assignedAt,
              r.revokedAt ?? "",
            ]),
          )
          .join("")
      );
    },
  );
}
export async function entitlementEmployeeOptions(
  db: PrismaClient,
  actor: Actor,
) {
  await serviceAccess(db, actor, { action: "create", resource: "licenses" });
  return db.employee.findMany({
    where: { status: { not: "LEFT" } },
    select: personSelect,
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
}
