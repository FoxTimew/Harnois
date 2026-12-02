import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import {
  assignmentQuerySchema,
  assignmentDetailSchema,
  type AssignmentQuery,
} from "@/lib/assignment-query";
import { normalizeSearch, escapeSearchPattern } from "@/lib/search-text";
import {
  effectiveSubscriptionStatus,
  type SubscriptionDates,
} from "@/lib/subscription-status";
import { todayInParis } from "@/lib/date-only";
import { csvRow } from "@/lib/csv";
import {
  serviceAccess,
  lockUsers,
  type Actor,
} from "@/server/auth/service-access";
import { writeAudit } from "./audit";
import { ServiceError } from "./errors";
type Database = PrismaClient | Prisma.TransactionClient;
export type AssignmentRow = {
  id: string;
  firstName: string;
  lastName: string;
  status: string;
  organization: string | null;
  department: string | null;
  location: string | null;
  equipment: number;
  licenses: number;
  accounts: number;
  preview: { equipment: string[]; licenses: string[]; accounts: string[] };
};
function where(q: AssignmentQuery) {
  return Prisma.sql`e.status<>'LEFT'
    ${q.organizationId ? Prisma.sql`AND e."organizationId"=${q.organizationId}` : Prisma.empty}
    ${q.departmentId ? Prisma.sql`AND e."departmentId"=${q.departmentId}` : Prisma.empty}
    ${q.locationId ? Prisma.sql`AND e."locationId"=${q.locationId}` : Prisma.empty}
    ${q.status ? Prisma.sql`AND e.status::text=${q.status}` : Prisma.empty}
    ${q.q ? Prisma.sql`AND e."searchText" LIKE ${"%" + escapeSearchPattern(normalizeSearch(q.q)) + "%"}` : Prisma.empty}
    ${q.noEquipment ? Prisma.sql`AND NOT EXISTS(SELECT 1 FROM "EquipmentAssignment" a WHERE a."employeeId"=e.id AND a."returnedAt" IS NULL)` : Prisma.empty}
    ${q.noLicense ? Prisma.sql`AND NOT EXISTS(SELECT 1 FROM "License" l WHERE l."employeeId"=e.id AND l."revokedAt" IS NULL)` : Prisma.empty}`;
}
async function count(db: Database, q: AssignmentQuery) {
  return (
    await db.$queryRaw<{ count: number }[]>(
      Prisma.sql`SELECT count(*)::int AS count FROM "Employee" e WHERE ${where(q)}`,
    )
  )[0].count;
}
export async function listAssignments(
  db: PrismaClient,
  actor: Actor,
  input: unknown = {},
) {
  const query = assignmentQuerySchema.parse(input);
  await serviceAccess(db, actor, {
    action: "assignments:overview",
    resource: "assignments",
  });
  const total = await count(db, query),
    page = Math.min(query.page, Math.max(1, Math.ceil(total / query.pageSize)));
  const rows = await db.$queryRaw<AssignmentRow[]>(Prisma.sql`
    WITH selected AS (SELECT e.id,e."firstName",e."lastName",e.status,e."organizationId",e."departmentId",e."locationId" FROM "Employee" e WHERE ${where(query)} ORDER BY e."lastName" ${query.order === "desc" ? Prisma.sql`DESC` : Prisma.sql`ASC`},e."firstName",e.id LIMIT ${query.pageSize} OFFSET ${(page - 1) * query.pageSize})
    SELECT e.id,e."firstName",e."lastName",e.status,o.name AS organization,d.name AS department,loc.name AS location,
      (SELECT count(*)::int FROM "EquipmentAssignment" a WHERE a."employeeId"=e.id AND a."returnedAt" IS NULL) AS equipment,
      (SELECT count(*)::int FROM "License" l WHERE l."employeeId"=e.id AND l."revokedAt" IS NULL) AS licenses,
      (SELECT count(*)::int FROM "AccountAccess" a WHERE a."employeeId"=e.id AND a."revokedAt" IS NULL) AS accounts,
      jsonb_build_object('equipment',ARRAY(SELECT eq."assetTag" || ' · ' || eq.name FROM "EquipmentAssignment" a JOIN "Equipment" eq ON eq.id=a."equipmentId" WHERE a."employeeId"=e.id AND a."returnedAt" IS NULL ORDER BY eq."assetTag",eq.id LIMIT 3),
      'licenses',ARRAY(SELECT sw.name FROM "License" l JOIN "Subscription" s ON s.id=l."subscriptionId" JOIN "SoftwarePlan" p ON p.id=s."planId" JOIN "Software" sw ON sw.id=p."softwareId" WHERE l."employeeId"=e.id AND l."revokedAt" IS NULL ORDER BY sw.name,l.id LIMIT 3),
      'accounts',ARRAY(SELECT sw.name || ' · ' || a.identifier FROM "AccountAccess" ac JOIN "SoftwareAccount" a ON a.id=ac."accountId" JOIN "Software" sw ON sw.id=a."softwareId" WHERE ac."employeeId"=e.id AND ac."revokedAt" IS NULL ORDER BY sw.name,a.identifier,ac.id LIMIT 3)) AS preview
    FROM selected e LEFT JOIN "Organization" o ON o.id=e."organizationId" LEFT JOIN "Department" d ON d.id=e."departmentId" LEFT JOIN "Location" loc ON loc.id=e."locationId"
    ORDER BY e."lastName" ${query.order === "desc" ? Prisma.sql`DESC` : Prisma.sql`ASC`},e."firstName",e.id`);
  return { rows, total, query: { ...query, page } };
}
export async function assignmentOptions(db: PrismaClient, actor: Actor) {
  await serviceAccess(db, actor, {
    action: "assignments:overview",
    resource: "assignments",
  });
  const organizations = await db.organization.findMany({
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const departments = await db.department.findMany({
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const locations = await db.location.findMany({
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return { organizations, departments, locations };
}
export async function assignmentContents(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const q = assignmentDetailSchema.parse(input);
  await serviceAccess(db, actor, {
    action: "assignments:overview",
    resource: "assignments",
  });
  if (
    !(await db.employee.count({
      where: { id: q.employeeId, status: { not: "LEFT" } },
    }))
  )
    throw new ServiceError("NOT_FOUND", 404);
  const tail = Prisma.sql`LIMIT 21 OFFSET ${(q.page - 1) * 20}`;
  type Item = {
    id: string;
    label: string;
    href: string;
    detail: string | null;
  };
  let items: Item[];
  if (q.kind === "equipment")
    items = await db.$queryRaw<Item[]>(
      Prisma.sql`SELECT a.id,e."assetTag" || ' · ' || e.name AS label,'/equipment/' || e.id AS href,CASE WHEN a.kind='LOAN' THEN 'Prêt · retour prévu le ' || a."expectedReturnDate"::text ELSE 'Affectation' END AS detail FROM "EquipmentAssignment" a JOIN "Equipment" e ON e.id=a."equipmentId" WHERE a."employeeId"=${q.employeeId} AND a."returnedAt" IS NULL ORDER BY e."assetTag",a.id ${tail}`,
    );
  else if (q.kind === "accounts")
    items = await db.$queryRaw<Item[]>(
      Prisma.sql`SELECT ac.id,sw.name || ' · ' || a.identifier AS label,'/accounts/' || a.id AS href,CASE WHEN a.status='ACTIVE' THEN 'Accès actif' ELSE 'Compte inactif' END AS detail FROM "AccountAccess" ac JOIN "SoftwareAccount" a ON a.id=ac."accountId" JOIN "Software" sw ON sw.id=a."softwareId" WHERE ac."employeeId"=${q.employeeId} AND ac."revokedAt" IS NULL ORDER BY sw.name,a.identifier,ac.id ${tail}`,
    );
  else {
    const raw = await db.$queryRaw<(Item & SubscriptionDates)[]>(
      Prisma.sql`SELECT l.id,sw.name || ' · ' || p.name AS label,'/subscriptions/' || s.id AS href,s.status,s."startDate"::text,s."endDate"::text,s."renewalDate"::text,s."autoRenew",s."billingCycle" FROM "License" l JOIN "Subscription" s ON s.id=l."subscriptionId" JOIN "SoftwarePlan" p ON p.id=s."planId" JOIN "Software" sw ON sw.id=p."softwareId" WHERE l."employeeId"=${q.employeeId} AND l."revokedAt" IS NULL ORDER BY sw.name,l.id ${tail}`,
    );
    const today = todayInParis();
    items = raw.map((r) => ({
      id: r.id,
      label: r.label,
      href: r.href,
      detail: ["ACTIVE", "TRIAL"].includes(
        effectiveSubscriptionStatus(r, today),
      )
        ? "Licence active"
        : "Licence inactive · siège occupé",
    }));
  }
  return {
    items: items.slice(0, 20),
    hasMore: items.length > 20,
    page: q.page,
  };
}
export async function exportAssignments(
  db: PrismaClient,
  actor: Actor,
  input: unknown = {},
) {
  const q = assignmentQuerySchema.parse(input);
  return db.$transaction(
    async (tx) => {
      await lockUsers(tx, [actor.userId]);
      await serviceAccess(tx, actor, {
        action: "assignments:export",
        resource: "assignments",
      });
      if ((await count(tx, q)) > 10000)
        throw new ServiceError("EXPORT_LIMIT", 422);
      const rows = await tx.$queryRaw<
        {
          name: string;
          organization: string | null;
          equipment: string | null;
          licenses: string | null;
          accounts: string | null;
        }[]
      >(Prisma.sql`SELECT e."firstName" || ' ' || e."lastName" AS name,o.name AS organization,
      (SELECT string_agg(eq."assetTag",' | ' ORDER BY eq."assetTag") FROM "EquipmentAssignment" a JOIN "Equipment" eq ON eq.id=a."equipmentId" WHERE a."employeeId"=e.id AND a."returnedAt" IS NULL) AS equipment,
      (SELECT string_agg(sw.name,' | ' ORDER BY sw.name,l.id) FROM "License" l JOIN "Subscription" s ON s.id=l."subscriptionId" JOIN "SoftwarePlan" p ON p.id=s."planId" JOIN "Software" sw ON sw.id=p."softwareId" WHERE l."employeeId"=e.id AND l."revokedAt" IS NULL) AS licenses,
      (SELECT string_agg(sw.name || ' · ' || a.identifier,' | ' ORDER BY sw.name,a.identifier,ac.id) FROM "AccountAccess" ac JOIN "SoftwareAccount" a ON a.id=ac."accountId" JOIN "Software" sw ON sw.id=a."softwareId" WHERE ac."employeeId"=e.id AND ac."revokedAt" IS NULL) AS accounts
      FROM "Employee" e LEFT JOIN "Organization" o ON o.id=e."organizationId" WHERE ${where(q)} ORDER BY e."lastName",e."firstName",e.id LIMIT 10001`);
      if (rows.length > 10000) throw new ServiceError("EXPORT_LIMIT", 422);
      const {
        q: search,
        page: _page,
        pageSize: _size,
        columns: _cols,
        ...filters
      } = q;
      void _page;
      void _size;
      void _cols;
      await writeAudit(tx, {
        action: "ASSIGNMENTS_EXPORTED",
        userId: actor.userId,
        entityType: "Employee",
        changes: {
          count: rows.length,
          filters: { ...filters, searchUsed: Boolean(search) },
        },
      });
      return (
        "\uFEFF" +
        csvRow([
          "employe",
          "organisation",
          "materiel",
          "logiciels",
          "comptes",
        ]) +
        rows
          .map((r) =>
            csvRow([
              r.name,
              r.organization ?? "",
              r.equipment ?? "",
              r.licenses ?? "",
              r.accounts ?? "",
            ]),
          )
          .join("")
      );
    },
    { isolationLevel: "RepeatableRead", timeout: 20000 },
  );
}
