import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { addCivilDays } from "@/lib/date-only";

/** Shared SQL policy for dashboard, filtered list, DTO reasons and exports. Alias a. */
export function accountReviewSql(today: string, organizationId?: string) {
  const organization = organizationId
    ? Prisma.sql`AND e."organizationId" = ${organizationId}`
    : Prisma.empty;
  const scope = organizationId
    ? Prisma.sql`EXISTS (
    SELECT 1 FROM "AccountAccess" x JOIN "Employee" e ON e.id=x."employeeId"
    WHERE x."accountId"=a.id AND x."revokedAt" IS NULL ${organization})`
    : Prisma.sql`TRUE`;
  const departed = Prisma.sql`EXISTS (
    SELECT 1 FROM "AccountAccess" x JOIN "Employee" e ON e.id=x."employeeId"
    WHERE x."accountId"=a.id AND x."revokedAt" IS NULL AND e.status='LEFT' ${organization})`;
  const shared = Prisma.sql`a."isShared" AND NOT a."mfaEnabled"`;
  // Prisma stores DateTime as UTC timestamp without time zone.
  const overdue = Prisma.sql`(a."lastReviewedAt" IS NULL OR
    (a."lastReviewedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Paris')::date < ${addCivilDays(today, -90)}::date)`;
  const reasons = Prisma.sql`array_remove(ARRAY[
    CASE WHEN ${departed} THEN 'DEPARTED' END,
    CASE WHEN ${shared} THEN 'SHARED_NO_MFA' END,
    CASE WHEN ${overdue} THEN 'OVERDUE' END],NULL)`;
  return {
    scope,
    departed,
    shared,
    overdue,
    reasons,
    any: Prisma.sql`(${departed} OR (${shared}) OR ${overdue})`,
  };
}
