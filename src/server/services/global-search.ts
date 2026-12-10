import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import {
  globalSearchSchema,
  type SearchHit,
  type SearchResult,
} from "@/lib/global-search";
import { escapeSearchPattern } from "@/lib/search-text";
import { serviceAccess, type Actor } from "@/server/auth/service-access";
import { can } from "@/server/auth/permissions";
import { ServiceError } from "./errors";

export async function globalSearch(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
): Promise<SearchResult> {
  const { q } = globalSearchSchema.parse(input);
  const { user } = await serviceAccess(db, actor);
  const own = user.role === "EMPLOYEE",
    employeeId = user.employeeId;
  if (own && !employeeId) return { results: [], exactHref: null };
  const pattern = "%" + escapeSearchPattern(q) + "%";
  const clauses: Prisma.Sql[] = [];
  if (own || can(user, "read", "employees"))
    clauses.push(
      Prisma.sql`(SELECT 'employees' AS type,e.id,e."firstName" || ' ' || e."lastName" AS label,e."jobTitle" AS detail,'/employees/' || e.id AS href,false AS exact FROM "Employee" e WHERE e."privacyState"='NORMAL' AND e."searchText" LIKE ${pattern} ${own ? Prisma.sql`AND e.id=${employeeId}` : Prisma.empty} ORDER BY e."lastName",e."firstName",e.id LIMIT 5)`,
    );
  if (own || can(user, "read", "equipment")) {
    const number = /^\d{1,9}$/.test(q) ? Number(q) : null;
    const exact = Prisma.sql`(lower(e."assetTag")=${q} OR e."inventoryNumber"=${number})`;
    clauses.push(
      Prisma.sql`(SELECT 'equipment' AS type,e.id,e."assetTag" || ' · ' || e.name AS label,e."serialNumber" AS detail,'/equipment/' || e.id AS href,COALESCE(${exact},false) AS exact FROM "Equipment" e WHERE (e."searchText" LIKE ${pattern} OR ${exact}) ${own ? Prisma.sql`AND EXISTS(SELECT 1 FROM "EquipmentAssignment" a WHERE a."equipmentId"=e.id AND a."employeeId"=${employeeId} AND a."returnedAt" IS NULL)` : Prisma.empty} ORDER BY exact DESC,e."assetTag",e.id LIMIT 5)`,
    );
  }
  const softwareOwn = Prisma.sql`(EXISTS(SELECT 1 FROM "License" l JOIN "Subscription" s ON s.id=l."subscriptionId" JOIN "SoftwarePlan" p ON p.id=s."planId" WHERE p."softwareId"=sw.id AND l."employeeId"=${employeeId} AND l."revokedAt" IS NULL) OR EXISTS(SELECT 1 FROM "AccountAccess" ac JOIN "SoftwareAccount" a ON a.id=ac."accountId" WHERE a."softwareId"=sw.id AND ac."employeeId"=${employeeId} AND ac."revokedAt" IS NULL))`;
  if (own || can(user, "read", "software"))
    clauses.push(
      Prisma.sql`(SELECT 'software' AS type,sw.id,sw.name AS label,sw.vendor AS detail,${own ? Prisma.sql`'/my-space?softwareId='` : Prisma.sql`'/software/'`} || sw.id AS href,false AS exact FROM "Software" sw WHERE sw."searchText" LIKE ${pattern} ${own ? Prisma.sql`AND ${softwareOwn}` : Prisma.empty} ORDER BY sw.name,sw.id LIMIT 5)`,
    );
  if (own || can(user, "read", "accounts"))
    clauses.push(
      Prisma.sql`(SELECT 'accounts' AS type,a.id,a.identifier AS label,sw.name AS detail,${own ? Prisma.sql`'/my-space?accountId='` : Prisma.sql`'/accounts/'`} || a.id AS href,false AS exact FROM "SoftwareAccount" a JOIN "Software" sw ON sw.id=a."softwareId" WHERE NOT EXISTS(SELECT 1 FROM "PrivacyOperationItem" pi WHERE pi.kind='SoftwareAccount' AND pi."entityId"=a.id) AND (a."searchText" LIKE ${pattern} OR sw."searchText" LIKE ${pattern}) ${own ? Prisma.sql`AND EXISTS(SELECT 1 FROM "AccountAccess" ac WHERE ac."accountId"=a.id AND ac."employeeId"=${employeeId} AND ac."revokedAt" IS NULL)` : Prisma.empty} ORDER BY sw.name,a.identifier,a.id LIMIT 5)`,
    );
  if (can(user, "read", "invoices"))
    clauses.push(
      Prisma.sql`(SELECT 'invoices' AS type,i.id,i.number AS label,s.name AS detail,'/invoices/' || i.id AS href,false AS exact FROM "Invoice" i JOIN "Supplier" s ON s.id=i."supplierId" WHERE i."searchText" LIKE ${pattern} OR s."searchText" LIKE ${pattern} ORDER BY i."issueDate" DESC,i.id LIMIT 5)`,
    );
  if (own || can(user, "read", "tickets")) {
    const number = /^#?\d{1,9}$/.test(q) ? Number(q.replace("#", "")) : null;
    clauses.push(
      Prisma.sql`(SELECT 'tickets' AS type,t.id,'#' || t.number || ' · ' || t.title AS label,NULL::text AS detail,'/tickets/' || t.id AS href,COALESCE(t.number=${number},false) AS exact FROM "Ticket" t WHERE EXISTS(SELECT 1 FROM "Employee" pe WHERE pe.id=t."requesterId" AND pe."privacyState"='NORMAL') AND (t."searchText" LIKE ${pattern} OR t.number=${number}) ${own ? Prisma.sql`AND t."requesterId"=${employeeId}` : Prisma.empty} ORDER BY exact DESC,t."createdAt" DESC,t.id LIMIT 5)`,
    );
  }
  if (!clauses.length) return { results: [], exactHref: null };
  try {
    const results = await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET LOCAL statement_timeout = '2000ms'`;
        return tx.$queryRaw<SearchHit[]>(Prisma.join(clauses, " UNION ALL "));
      },
      { timeout: 4000 },
    );
    const exact = results.filter((r) => r.exact);
    return { results, exactHref: exact.length === 1 ? exact[0].href : null };
  } catch (error) {
    // Neither SQL text nor bind parameters may enter logs or the HTTP response.
    if (
      error instanceof Error &&
      "code" in error &&
      ["P2010", "P2028"].includes(String(error.code))
    )
      throw new ServiceError("SEARCH_RETRY", 503);
    throw error;
  }
}
