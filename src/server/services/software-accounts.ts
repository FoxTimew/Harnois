import "server-only";
import { assertItemVisible, publicPerson } from "@/server/privacy/access";
import { normalizeSearch, escapeSearchPattern } from "@/lib/search-text";
import { type PrismaClient, Prisma } from "@/generated/prisma/client";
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
  personSelect,
  exportLimit,
} from "./software-common";
import { writeAudit } from "./audit";
import { ServiceError } from "./errors";
import { csvRow } from "@/lib/csv";
import { exportFilters } from "./subscriptions";
import { accountReviewSql } from "./account-review";
import { todayInParis } from "@/lib/date-only";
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
    where: { employee: { privacyState: "NORMAL" } },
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
function dto(r: Row, reasons: string[]) {
  const active = r.accesses.filter((a) => !a.revokedAt);
  return {
    ...r,
    updatedAt: r.updatedAt.toISOString(),
    lastReviewedAt: r.lastReviewedAt?.toISOString() ?? null,
    accesses: r.accesses.map((a) => ({
      ...a,
      employee: publicPerson(a.employee),
      role: a.employee.privacyState === "NORMAL" ? a.role : null,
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
  exporting = false,
) {
  const review = accountReviewSql(todayInParis(), q.organizationId);
  const reason =
    q.reviewReason === "DEPARTED"
      ? review.departed
      : q.reviewReason === "SHARED_NO_MFA"
        ? review.shared
        : review.overdue;
  const where = Prisma.sql`${review.scope} AND NOT EXISTS(SELECT 1 FROM "PrivacyOperationItem" pi WHERE pi.kind='SoftwareAccount' AND pi."entityId"=a.id)
    ${q.softwareId ? Prisma.sql`AND a."softwareId"=${q.softwareId}` : Prisma.empty}
    ${q.q ? Prisma.sql`AND (a."searchText" LIKE ${"%" + escapeSearchPattern(q.q) + "%"} OR sw."searchText" LIKE ${"%" + escapeSearchPattern(q.q) + "%"})` : Prisma.empty}
    ${q.status ? Prisma.sql`AND a.status::text=${q.status}` : Prisma.empty}
    ${q.employeeId ? Prisma.sql`AND EXISTS(SELECT 1 FROM "AccountAccess" ac WHERE ac."accountId"=a.id AND ac."employeeId"=${q.employeeId} AND ac."revokedAt" IS NULL)` : Prisma.empty}
    ${q.review || q.reviewReason ? Prisma.sql`AND a.status<>'DELETED' AND ${q.reviewReason ? reason : review.any}` : Prisma.empty}`;
  const total = (
    await db.$queryRaw<{ count: number }[]>(
      Prisma.sql`SELECT count(*)::int AS count FROM "SoftwareAccount" a JOIN "Software" sw ON sw.id=a."softwareId" WHERE ${where}`,
    )
  )[0].count;
  if (exporting && total > 10000) throw new ServiceError("EXPORT_LIMIT", 422);
  const page = Math.min(q.page, Math.max(1, Math.ceil(total / q.pageSize)));
  const selected = await db.$queryRaw<
    { id: string; reasons: string[] }[]
  >(Prisma.sql`SELECT a.id,${review.reasons} AS reasons FROM "SoftwareAccount" a JOIN "Software" sw ON sw.id=a."softwareId" WHERE ${where}
    ORDER BY ${q.review || q.reviewReason ? Prisma.sql`CASE WHEN ${review.departed} THEN 1 WHEN ${review.shared} THEN 2 WHEN ${review.overdue} THEN 3 ELSE 4 END,a."lastReviewedAt" NULLS FIRST,` : Prisma.empty}
    a.identifier ${q.order === "desc" ? Prisma.sql`DESC` : Prisma.sql`ASC`},a.id LIMIT ${exporting ? 10001 : q.pageSize} OFFSET ${exporting ? 0 : (page - 1) * q.pageSize}`);
  const raw = await db.softwareAccount.findMany({
    where: { id: { in: selected.map((r) => r.id) } },
    select,
  });
  const byId = new Map(raw.map((r) => [r.id, r]));
  return {
    rows: selected.flatMap((r) => {
      const item = byId.get(r.id);
      return item ? [dto(item, r.reasons)] : [];
    }),
    total,
    query: { ...q, page },
  };
}
export async function listSoftwareAccounts(
  db: PrismaClient,
  actor: Actor,
  input: unknown = {},
) {
  await serviceAccess(db, actor, { action: "read", resource: "accounts" });
  const query = softwareQuerySchema.parse(input);
  return {
    ...(await rows(db, query)),
    organizations: await db.organization.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  };
}
export async function softwareAccountDetail(
  db: PrismaClient,
  actor: Actor,
  id: string,
) {
  await serviceAccess(db, actor, { action: "read", resource: "accounts" });
  await assertItemVisible(db, "SoftwareAccount", id);
  const row = await db.softwareAccount.findUnique({ where: { id }, select });
  if (!row) throw new ServiceError("NOT_FOUND", 404);
  const review = accountReviewSql(todayInParis());
  const result = await db.$queryRaw<{ reasons: string[] }[]>(
    Prisma.sql`SELECT ${review.reasons} AS reasons FROM "SoftwareAccount" a WHERE a.id=${id}`,
  );
  return dto(row, result[0].reasons);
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
      if (data.id) await assertItemVisible(tx, "SoftwareAccount", data.id);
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
      const fields = {
        ...data.fields,
        searchText: normalizeSearch(data.fields.identifier),
      };
      const saved = old
        ? await tx.softwareAccount.update({
            where: { id: old.id },
            data: fields,
          })
        : await tx.softwareAccount.create({ data: fields });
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
      await assertItemVisible(tx, "SoftwareAccount", id);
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
      const { rows: data } = await rows(tx, query, true);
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
