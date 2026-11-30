import "server-only";
import type { PrismaClient, Prisma } from "@/generated/prisma/client";
import {
  accountMutationSchema,
  softwareQuerySchema,
  type SoftwareQuery,
} from "@/lib/software-validation";
import { recordId } from "@/lib/admin-validation";
import { serviceAccess, type Actor } from "@/server/auth/service-access";
import {
  softwareTransaction,
  checkVersion,
  paginate,
  personSelect,
  exportLimit,
} from "./software-common";
import { writeAudit } from "./audit";
import { ServiceError } from "./errors";
import { csvRow } from "@/lib/csv";
import { exportFilters } from "./subscriptions";
const select = {
  id: true,
  softwareId: true,
  identifier: true,
  isShared: true,
  status: true,
  mfaEnabled: true,
  url: true,
  notes: true,
  passwordManagerLocation: true,
  lastReviewedAt: true,
  updatedAt: true,
  software: { select: { id: true, name: true } },
  accesses: {
    select: {
      id: true,
      employeeId: true,
      role: true,
      grantedAt: true,
      revokedAt: true,
      employee: { select: personSelect },
    },
    orderBy: { grantedAt: "desc" as const },
  },
} satisfies Prisma.SoftwareAccountSelect;
type Row = Prisma.SoftwareAccountGetPayload<{ select: typeof select }>;
function dto(r: Row, now: Date) {
  const active = r.accesses.filter((a) => !a.revokedAt);
  const reasons: string[] = [];
  if (active.some((a) => a.employee.status === "LEFT"))
    reasons.push("DEPARTED");
  if (r.isShared && !r.mfaEnabled) reasons.push("SHARED_NO_MFA");
  if (!r.lastReviewedAt || +now - +r.lastReviewedAt > 90 * 86400000)
    reasons.push("OVERDUE");
  return {
    ...r,
    updatedAt: r.updatedAt.toISOString(),
    lastReviewedAt: r.lastReviewedAt?.toISOString() ?? null,
    accesses: r.accesses.map((a) => ({
      ...a,
      grantedAt: a.grantedAt.toISOString(),
      revokedAt: a.revokedAt?.toISOString() ?? null,
    })),
    used: active.length,
    reasons,
    priority: reasons.includes("DEPARTED")
      ? 1
      : reasons.includes("SHARED_NO_MFA")
        ? 2
        : reasons.includes("OVERDUE")
          ? 3
          : 4,
  };
}
async function rows(
  db: PrismaClient | Prisma.TransactionClient,
  q: SoftwareQuery,
) {
  const now = new Date();
  const data = (
    await db.softwareAccount.findMany({
      where: {
        ...(q.softwareId ? { softwareId: q.softwareId } : {}),
        ...(q.q
          ? {
              OR: [
                { identifier: { contains: q.q, mode: "insensitive" } },
                { software: { name: { contains: q.q, mode: "insensitive" } } },
              ],
            }
          : {}),
        ...(q.status && ["ACTIVE", "SUSPENDED", "DELETED"].includes(q.status)
          ? { status: q.status as "ACTIVE" | "SUSPENDED" | "DELETED" }
          : {}),
        ...(q.employeeId
          ? {
              accesses: { some: { employeeId: q.employeeId, revokedAt: null } },
            }
          : {}),
      },
      select,
    })
  )
    .map((r) => dto(r, now))
    .filter(
      (r) => !q.review || (r.status !== "DELETED" && r.reasons.length > 0),
    );
  data.sort((a, b) =>
    q.review
      ? a.priority - b.priority ||
        (a.lastReviewedAt ?? "").localeCompare(b.lastReviewedAt ?? "") ||
        a.id.localeCompare(b.id)
      : (q.order === "desc" ? -1 : 1) *
        (a.identifier.localeCompare(b.identifier, "fr") ||
          a.id.localeCompare(b.id)),
  );
  return data;
}
export async function listSoftwareAccounts(
  db: PrismaClient,
  actor: Actor,
  input: unknown = {},
) {
  await serviceAccess(db, actor, { action: "read", resource: "accounts" });
  const query = softwareQuerySchema.parse(input);
  return paginate(await rows(db, query), query);
}
export async function softwareAccountDetail(
  db: PrismaClient,
  actor: Actor,
  id: string,
) {
  await serviceAccess(db, actor, { action: "read", resource: "accounts" });
  const row = await db.softwareAccount.findUnique({ where: { id }, select });
  if (!row) throw new ServiceError("NOT_FOUND", 404);
  return dto(row, new Date());
}
export async function mutateSoftwareAccount(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = accountMutationSchema.parse(input);
  return softwareTransaction(
    db,
    actor,
    { action: data.id ? "update" : "create", resource: "accounts" },
    async (tx) => {
      if (data.id)
        await tx.$queryRaw`SELECT "id" FROM "SoftwareAccount" WHERE "id"=${data.id} FOR UPDATE`;
      const old = data.id
        ? await tx.softwareAccount.findUnique({ where: { id: data.id } })
        : null;
      if (data.id) checkVersion(old, data.updatedAt);
      if (
        old?.status === "DELETED" ||
        (!old && data.fields.status === "DELETED")
      )
        throw new ServiceError("INVALID_TRANSITION", 409);
      if (!(await tx.software.count({ where: { id: data.fields.softwareId } })))
        throw new ServiceError("NOT_FOUND", 404);
      if (old && old.softwareId !== data.fields.softwareId)
        throw new ServiceError("SOFTWARE_IMMUTABLE", 409);
      const used = old
        ? await tx.accountAccess.count({
            where: { accountId: old.id, revokedAt: null },
          })
        : 0;
      if (!data.fields.isShared && used > 1)
        throw new ServiceError("ACCOUNT_NOT_SHARED", 409);
      if (data.fields.status === "DELETED" && used)
        throw new ServiceError("ACCESSES_IN_USE", 409);
      const saved = old
        ? await tx.softwareAccount.update({
            where: { id: old.id },
            data: data.fields,
          })
        : await tx.softwareAccount.create({ data: data.fields });
      await writeAudit(tx, {
        action: old ? "SOFTWARE_ACCOUNT_UPDATED" : "SOFTWARE_ACCOUNT_CREATED",
        userId: actor.userId,
        entityType: "SoftwareAccount",
        entityId: saved.id,
        changes: {
          fields: Object.keys(data.fields).filter(
            (f) => f !== "passwordManagerLocation",
          ),
        },
      });
      return { id: saved.id };
    },
  );
}
export async function reviewSoftwareAccount(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const id = recordId.parse(input);
  return softwareTransaction(
    db,
    actor,
    { action: "accounts:review", resource: "accounts" },
    async (tx) => {
      const row = await tx.softwareAccount.findUnique({
        where: { id },
        select: { status: true },
      });
      if (!row || row.status === "DELETED")
        throw new ServiceError("NOT_FOUND", 404);
      await tx.softwareAccount.update({
        where: { id },
        data: { lastReviewedAt: new Date() },
      });
      await writeAudit(tx, {
        action: "ACCOUNT_REVIEWED",
        userId: actor.userId,
        entityType: "SoftwareAccount",
        entityId: id,
        changes: {},
      });
    },
  );
}
export async function exportSoftwareAccounts(
  db: PrismaClient,
  actor: Actor,
  input: unknown = {},
) {
  const query = softwareQuerySchema.parse(input);
  return softwareTransaction(
    db,
    actor,
    { action: "accounts:export", resource: "accounts" },
    async (tx) => {
      const data = await rows(tx, query);
      exportLimit(data);
      await writeAudit(tx, {
        action: "SOFTWARE_ACCOUNTS_EXPORTED",
        userId: actor.userId,
        entityType: "SoftwareAccount",
        changes: { count: data.length, filters: exportFilters(query) },
      });
      return (
        "\uFEFF" +
        csvRow([
          "logiciel",
          "identifiant",
          "statut",
          "partage",
          "mfa",
          "acces_actifs",
          "derniere_revue",
        ]) +
        data
          .map((r) =>
            csvRow([
              r.software.name,
              r.identifier,
              r.status,
              r.isShared ? "Oui" : "Non",
              r.mfaEnabled ? "Oui" : "Non",
              String(r.used),
              r.lastReviewedAt ?? "",
            ]),
          )
          .join("")
      );
    },
  );
}
