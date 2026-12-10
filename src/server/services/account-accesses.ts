import "server-only";
import { assertItemVisible } from "@/server/privacy/access";
import { lockEmployeeChecklists } from "@/server/locks";
import { generateProviderTask } from "@/server/checklists/generated-tasks";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { accessGrantSchema, revokeSchema } from "@/lib/software-validation";
import { serviceAccess, type Actor } from "@/server/auth/service-access";
import { assertPermission } from "@/server/auth/permissions";
import { softwareTransaction, eligibleEmployees } from "./software-common";
import { writeAudit } from "./audit";
import { ServiceError } from "./errors";
export async function grantAccountAccesses(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = accessGrantSchema.parse(input);
  return softwareTransaction(
    db,
    actor,
    { action: "create", resource: "accounts" },
    (tx) => grantAccountAccessesInTransaction(tx, actor, data),
  );
}
export async function grantAccountAccessesInTransaction(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: unknown,
) {
  const data = accessGrantSchema.parse(input);
  await serviceAccess(tx, actor, { action: "create", resource: "accounts" });
  await assertItemVisible(tx, "SoftwareAccount", data.accountId);
  await lockEmployeeChecklists(tx, data.employeeIds);

  await tx.$queryRaw`SELECT "id" FROM "SoftwareAccount" WHERE "id"=${data.accountId} FOR UPDATE`;
  const account = await tx.softwareAccount.findUnique({
    where: { id: data.accountId },
  });
  if (!account) throw new ServiceError("NOT_FOUND", 404);
  if (account.status !== "ACTIVE")
    throw new ServiceError("ACCOUNT_INACTIVE", 409);
  await eligibleEmployees(tx, data.employeeIds);
  const used = await tx.accountAccess.count({
    where: { accountId: account.id, revokedAt: null },
  });
  if (!account.isShared && used + data.employeeIds.length > 1)
    throw new ServiceError("ACCOUNT_NOT_SHARED", 409);
  const ids: string[] = [];
  for (const employeeId of [...data.employeeIds].sort()) {
    const row = await tx.accountAccess.create({
      data: { accountId: account.id, employeeId, role: data.role },
      select: { id: true },
    });
    ids.push(row.id);
    await writeAudit(tx, {
      action: "ACCOUNT_ACCESS_GRANTED",
      userId: actor.userId,
      entityType: "AccountAccess",
      entityId: row.id,
      changes: { employeeId, parentId: account.id },
    });
  }
  return { ids };
}

export async function revokeAccessRows(
  tx: Prisma.TransactionClient,
  actor: Actor,
  where: Prisma.AccountAccessWhereInput,
) {
  const data = await tx.accountAccess.findMany({
    where: { AND: [where, { revokedAt: null }] },
    select: {
      id: true,
      accountId: true,
      employeeId: true,
      account: { select: { software: { select: { name: true } } } },
    },
  });
  await lockEmployeeChecklists(
    tx,
    data.map((row) => row.employeeId),
  );
  for (const id of [...new Set(data.map((a) => a.accountId))].sort())
    await tx.$queryRaw`SELECT "id" FROM "SoftwareAccount" WHERE "id"=${id} FOR UPDATE`;
  for (const row of data) {
    await generateProviderTask(tx, actor, {
      employeeId: row.employeeId,
      accessId: row.id,
      software: row.account.software.name,
    });
    await tx.accountAccess.update({
      where: { id: row.id },
      data: { revokedAt: new Date() },
    });
    await writeAudit(tx, {
      action: "ACCOUNT_ACCESS_REVOKED",
      userId: actor.userId,
      entityType: "AccountAccess",
      entityId: row.id,
      changes: { employeeId: row.employeeId, parentId: row.accountId },
    });
  }
  return data.length;
}
export async function revokeAccountAccesses(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const { ids } = revokeSchema.parse(input);
  return softwareTransaction(
    db,
    actor,
    { action: "archive", resource: "accounts" },
    async (tx) => ({
      count: await revokeAccessRows(tx, actor, { id: { in: ids } }),
    }),
  );
}
export async function employeeAccounts(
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
    type: "accounts",
    ownerEmployeeId: employeeId,
  });
  if (!employeeId) throw new ServiceError("FORBIDDEN", 403);
  const rows = await db.accountAccess.findMany({
    where: { employeeId },
    select: {
      id: true,
      accountId: true,
      role: true,
      grantedAt: true,
      revokedAt: true,
      account: {
        select: {
          identifier: true,
          url: true,
          status: true,
          isShared: true,
          mfaEnabled: true,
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
    orderBy: [{ grantedAt: "desc" }, { id: "asc" }],
  });
  return rows.map((r) => ({
    ...r,
    grantedAt: r.grantedAt.toISOString(),
    revokedAt: r.revokedAt?.toISOString() ?? null,
  }));
}
