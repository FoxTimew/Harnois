import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { todayInParis } from "@/lib/date-only";
/** Fixed aliases i (item), c (checklist). SQL counterpart of realActionState, tested against it. */
export function actionSatisfiedSql(today = todayInParis(), now = new Date()) {
  const ids = Prisma.sql`jsonb_array_elements_text(CASE WHEN jsonb_typeof(i."actionEvidence"->'ids')='array' THEN i."actionEvidence"->'ids' ELSE '[]'::jsonb END)`;
  const selected = (available: Prisma.Sql) =>
    Prisma.sql`(EXISTS(${available}) AND NOT EXISTS(SELECT 1 FROM ${ids} wanted(id) WHERE NOT EXISTS(SELECT 1 FROM (${available}) available WHERE available.id=wanted.id)))`;
  const equipment = Prisma.sql`SELECT a.id FROM "EquipmentAssignment" a WHERE a."employeeId"=c."employeeId" AND a."returnedAt" IS NULL`;
  const licenses = Prisma.sql`SELECT l.id FROM "License" l JOIN "Subscription" s ON s.id=l."subscriptionId" WHERE l."employeeId"=c."employeeId" AND l."revokedAt" IS NULL AND s.status IN ('ACTIVE','TRIAL') AND s."startDate"<=${today}::date AND (s."endDate" IS NULL OR s."endDate">=${today}::date)`;
  const accesses = Prisma.sql`SELECT a.id FROM "AccountAccess" a JOIN "SoftwareAccount" s ON s.id=a."accountId" WHERE a."employeeId"=c."employeeId" AND a."revokedAt" IS NULL AND s.status='ACTIVE'`;
  return Prisma.sql`CASE i."actionKey"
    WHEN 'RETURN_ALL_EQUIPMENT' THEN NOT EXISTS(${equipment})
    WHEN 'REVOKE_ALL_LICENSES' THEN NOT EXISTS(SELECT 1 FROM "License" l WHERE l."employeeId"=c."employeeId" AND l."revokedAt" IS NULL)
    WHEN 'REVOKE_ALL_ACCESSES' THEN NOT EXISTS(SELECT 1 FROM "AccountAccess" a WHERE a."employeeId"=c."employeeId" AND a."revokedAt" IS NULL)
    WHEN 'DEACTIVATE_USER' THEN NOT EXISTS(SELECT 1 FROM "User" u WHERE u."employeeId"=c."employeeId" AND (u."isActive" OR EXISTS(SELECT 1 FROM "Session" s WHERE s."userId"=u.id)))
    WHEN 'INVITE_EMPLOYEE' THEN (EXISTS(SELECT 1 FROM "User" u WHERE u."employeeId"=c."employeeId" AND u."isActive") OR (COALESCE(i."actionEvidence"->>'mailAccepted','false')='true' AND EXISTS(SELECT 1 FROM "Invitation" v WHERE v.id=i."actionEvidence"->>'invitationId' AND v."employeeId"=c."employeeId" AND v."revokedAt" IS NULL AND v."acceptedAt" IS NULL AND v."expiresAt">${now})))
    WHEN 'ASSIGN_EQUIPMENT' THEN ${selected(equipment)}
    WHEN 'GRANT_LICENSES' THEN ${selected(licenses)}
    WHEN 'GRANT_ACCOUNT_ACCESSES' THEN ${selected(accesses)}
    ELSE true END`;
}
export function effectiveItemDoneSql(today = todayInParis(), now = new Date()) {
  return Prisma.sql`(i."isDone" AND (c.status NOT IN ('PENDING','IN_PROGRESS') OR ${actionSatisfiedSql(today, now)}))`;
}
export function checklistFactsSql(today = todayInParis(), now = new Date()) {
  return Prisma.sql`WITH task_state AS (SELECT i.*,c."employeeId",c.status AS "checklistStatus",${effectiveItemDoneSql(today, now)} AS done FROM "ChecklistItem" i JOIN "Checklist" c ON c.id=i."checklistId"),
    facts AS (SELECT c.id,c.title,c.type,c.status,c.version,c."employeeId",c."createdAt",c."referenceDate",e."firstName",e."lastName",e."organizationId",
      count(i.id)::int AS total,count(i.id) FILTER(WHERE i.done)::int AS completed,
      count(i.id) FILTER(WHERE i."isRequired")::int AS required,
      count(i.id) FILTER(WHERE i."isRequired" AND i.done)::int AS "requiredCompleted",
      count(i.id) FILTER(WHERE c.status IN ('PENDING','IN_PROGRESS') AND NOT i.done AND i."dueDate"<${today}::date)::int AS "lateTasks",
      count(i.id) FILTER(WHERE c.status IN ('PENDING','IN_PROGRESS') AND i."isRequired" AND NOT i.done AND i."dueDate"<${today}::date)::int AS "lateRequired"
      FROM "Checklist" c JOIN "Employee" e ON e.id=c."employeeId" LEFT JOIN task_state i ON i."checklistId"=c.id
      WHERE e."privacyState"='NORMAL' GROUP BY c.id,e.id)`;
}
