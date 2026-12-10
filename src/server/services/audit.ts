import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { auditQuerySchema, type AuditQuery } from "@/lib/table-query";
import { recordId, roleSchema } from "@/lib/admin-validation";
import { parisDayBoundary, formatDate } from "@/lib/format";
import { csvRow } from "@/lib/csv";
import {
  serviceAccess,
  lockUsers,
  type Actor,
} from "@/server/auth/service-access";
import { ServiceError } from "./errors";
import { checklistEventMetadata } from "@/lib/checklist-events";
import { ticketEventSchemas } from "@/lib/ticket-events";
import { log } from "@/server/operations/log";

const securityActions = [
  "PRIVACY_ERASURE_REVIEWED",
  "PRIVACY_ERASURE_CONFIRMED",
  "PRIVACY_ERASURE_COMPLETED",
  "PRIVACY_ERASURE_REPLAYED",
  "PRIVACY_EXPORT_REVIEWED",
  "PRIVACY_EXPORTED",
  "PRIVACY_RETENTION_DECIDED",
  "PRIVACY_RETENTION_PURGED",
  "OPERATIONS_RESTORE_PREPARED",
  "ENCRYPTION_ROTATION_STARTED",
  "ENCRYPTION_ROTATION_BATCH",
  "ENCRYPTION_ROTATION_COMPLETED",
  "NOTIFICATION_DELIVERY",
  "NOTIFICATIONS_RETRIED",
  "NOTIFICATIONS_READ",
  "NOTIFICATION_PREFERENCES_UPDATED",
  "CHECKLIST_EXPORTED",
  "ASSIGNMENTS_EXPORTED",
  "INVOICES_EXPORTED",
  "SUBSCRIPTIONS_EXPORTED",
  "LICENSES_EXPORTED",
  "SOFTWARE_ACCOUNTS_EXPORTED",
  "LICENSE_KEY_REVEALED",
  "LICENSE_KEY_UPDATED",
  "LICENSE_GRANTED",
  "LICENSE_REVOKED",
  "ACCOUNT_ACCESS_GRANTED",
  "ACCOUNT_ACCESS_REVOKED",
  "ACCOUNT_REVIEWED",
  "EMPLOYEE_ENTITLEMENTS_REVOKED",
  "LOGIN_SUCCEEDED",
  "LOGIN_FAILED",
  "INVITATION_CREATED",
  "INVITATION_REVOKED",
  "INVITATION_ACCEPTED",
  "PROVIDER_LINKED",
  "PROVIDER_UNLINKED",
  "PASSWORD_RESET",
  "PASSWORD_CHANGED",
  "MFA_ENROLLMENT_STARTED",
  "MFA_FACTOR_CONFIRMED",
  "MFA_FACTOR_REMOVED",
  "MFA_VERIFIED",
  "MFA_VERIFICATION_FAILED",
  "MFA_BLOCKED",
  "MFA_RECOVERY_USED",
  "MFA_RECOVERY_REGENERATED",
  "MFA_RESET_ADMIN",
  "MFA_RESET_CLI",
  "MFA_NOTIFICATION_FAILED",
  "PRIMARY_REVERIFIED",
  "USER_ROLE_CHANGED",
  "USER_STATUS_CHANGED",
  "USER_EMPLOYEE_CHANGED",
  "USER_SESSIONS_REVOKED",
  "SESSIONS_REVOKED",
  "AUDIT_EXPORTED",
  "EMPLOYEES_EXPORTED",
  "EQUIPMENT_EXPORTED",
  "EQUIPMENT_DOCUMENT_GENERATED",
  "EQUIPMENT_LABELS_GENERATED",
] as const;
// Future domain services must register their actions explicitly. Unknown events are ADMIN-only.
const businessActions = [
  "SUBSCRIPTION_EXPIRED",
  "CHECKLIST_LAUNCHED",
  "CHECKLIST_STARTED",
  "CHECKLIST_CANCELLED",
  "CHECKLIST_COMPLETED",
  "CHECKLIST_REOPENED",
  "CHECKLIST_RESCHEDULED",
  "CHECKLIST_ITEM_ASSIGNED",
  "CHECKLIST_ITEM_CHECKED",
  "CHECKLIST_ITEM_UNCHECKED",
  "CHECKLIST_ITEM_GENERATED",
  "CHECKLIST_ACTION_EXECUTED",
  "CHECKLIST_ITEM_OVERDUE",
  "CHECKLIST_TEMPLATE_SAVED",

  "TICKET_CREATED",
  "TICKET_COMMENTED",
  "TICKET_STATUS_CHANGED",
  "TICKET_PRIORITY_CHANGED",
  "TICKET_ASSIGNED",
  "INVOICE_CREATED",
  "INVOICE_UPDATED",
  "INVOICE_STATUS_CHANGED",
  "INVOICE_LINKS_UPDATED",
  "ATTACHMENT_CREATED",
  "ATTACHMENT_DELETED",
  "SOFTWARE_CREATED",
  "SOFTWARE_UPDATED",
  "SOFTWARE_DELETED",
  "SOFTWARE_PLAN_CREATED",
  "SOFTWARE_PLAN_UPDATED",
  "SOFTWARE_PLAN_DELETED",
  "SUBSCRIPTION_CREATED",
  "SUBSCRIPTION_UPDATED",
  "SUBSCRIPTION_ACTIVATED",
  "SUBSCRIPTION_CANCELLED",
  "SUBSCRIPTION_RENEWED",
  "SOFTWARE_ACCOUNT_CREATED",
  "SOFTWARE_ACCOUNT_UPDATED",
  "REFERENCE_CREATED",
  "REFERENCE_UPDATED",
  "REFERENCE_DELETED",
  "EMPLOYEE_CREATED",
  "EMPLOYEE_UPDATED",
  "EMPLOYEE_STATUS_CHANGED",
  "EMPLOYEE_IMMEDIATE_DEPARTURE",
  "EMPLOYEES_IMPORTED",
  "EQUIPMENT_CREATED",
  "EQUIPMENT_UPDATED",
  "EQUIPMENT_ARCHIVED",
  "ASSIGNMENT_CREATED",
  "ASSIGNMENT_RETURNED",
  "ASSIGNMENT_LOST",
  "LOAN_DATE_CHANGED",
  "EQUIPMENT_IMPORTED",
  "CATEGORY_CREATED",
  "CATEGORY_UPDATED",
  "CATEGORY_DELETED",
  "SUPPLIER_CREATED",
  "SUPPLIER_UPDATED",
  "SUPPLIER_DELETED",
] as const;
export type AuditAction =
  (typeof securityActions)[number] | (typeof businessActions)[number];
export const auditRegistry = Object.fromEntries([
  ...securityActions.map((action) => [action, "security"]),
  ...businessActions.map((action) => [action, "business"]),
]) as Record<AuditAction, "security" | "business">;
export const sensitiveAuditFields = [
  "password",
  "passwordHash",
  "secret",
  "encryptedSecret",
  "totpSecret",
  "token",
  "tokenHash",
  "accessToken",
  "refreshToken",
  "idToken",
  "sessionToken",
  "licenseKey",
  "encryptionKey",
  "privateKey",
  "publicKey",
  "credentialId",
  "challenge",
  "recoveryCodes",
  "backupCodes",
  "codeHash",
  "hash",
  "cookie",
  "authorization",
  "email",
  "name",
  "firstName",
  "lastName",
  "ipAddress",
  "userAgent",
  "body",
  "recipient",
  "phone",
  "startDate",
  "endDate",
  "address",
  "jobTitle",
  "searchText",
  "managerEmail",
] as const;
const normalizedKey = (key: string) =>
  key.toLowerCase().replace(/[^a-z0-9]/g, "");
const excluded = new Set<string>(sensitiveAuditFields.map(normalizedKey));
/** Defense in depth for legacy nested objects, arrays and aliases. */
export function sanitizeAudit(
  value: unknown,
  depth = 0,
): Prisma.InputJsonValue | null {
  if (depth > 12) return null;
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (Array.isArray(value))
    return value.map((item) => sanitizeAudit(item, depth + 1));
  if (typeof value !== "object") return null;
  const result: Record<string, Prisma.InputJsonValue | null> = {};
  for (const [key, item] of Object.entries(value)) {
    const normalized = normalizedKey(key);
    if (
      ["__proto__", "constructor", "prototype"].includes(key) ||
      excluded.has(normalized) ||
      /password|secret|token|hash|licensekey|privatekey|recoverycode|backupcode|challenge/.test(
        normalized,
      )
    )
      continue;
    result[key] = sanitizeAudit(item, depth + 1);
  }
  return result;
}
const beforeAfter = (schema: z.ZodType) =>
  z.object({ before: schema, after: schema });
const payloadSchemas: Partial<Record<AuditAction, z.ZodType>> = {
  PRIVACY_ERASURE_REVIEWED: z
    .object({ count: z.number().int().nonnegative() })
    .strict(),
  PRIVACY_ERASURE_CONFIRMED: z
    .object({ count: z.number().int().nonnegative() })
    .strict(),
  PRIVACY_ERASURE_COMPLETED: z
    .object({ count: z.number().int().nonnegative() })
    .strict(),
  PRIVACY_ERASURE_REPLAYED: z
    .object({ count: z.number().int().nonnegative() })
    .strict(),
  PRIVACY_EXPORT_REVIEWED: z
    .object({ reviewCount: z.number().int().nonnegative() })
    .strict(),
  PRIVACY_EXPORTED: z
    .object({
      format: z.enum(["json", "pdf", "attachment"]),
      recordCount: z.number().int().nonnegative(),
      exclusionCount: z.number().int().nonnegative(),
    })
    .strict(),
  PRIVACY_RETENTION_DECIDED: z
    .object({
      scope: z.enum(["BUSINESS_ARCHIVE", "AUDIT", "NOTIFICATIONS"]),
      decision: z.enum(["RETAIN", "REFER_FOR_ERASURE", "RELEASE"]),
      reviewDueAt: z.iso.date(),
    })
    .strict(),
  PRIVACY_RETENTION_PURGED: z
    .object({
      scope: z.enum(["AUDIT", "NOTIFICATIONS"]),
      count: z.number().int().nonnegative(),
    })
    .strict(),
  OPERATIONS_RESTORE_PREPARED: z
    .object({
      notifications: z.number().int().nonnegative(),
      sessions: z.number().int().nonnegative(),
    })
    .strict(),
  ENCRYPTION_ROTATION_STARTED: z.object({ targetKeyId: z.string() }).strict(),
  ENCRYPTION_ROTATION_BATCH: z
    .object({
      targetKeyId: z.string(),
      category: z.enum(["TOTP", "LICENSE", "NOTIFICATION"]),
      count: z.number().int(),
      totpCount: z.number().int(),
      licenseCount: z.number().int(),
      notificationCount: z.number().int(),
    })
    .strict(),
  ENCRYPTION_ROTATION_COMPLETED: z
    .object({
      targetKeyId: z.string(),
      category: z.enum(["TOTP", "LICENSE", "NOTIFICATION"]),
      count: z.number().int(),
      totpCount: z.number().int(),
      licenseCount: z.number().int(),
      notificationCount: z.number().int(),
    })
    .strict(),
  NOTIFICATION_DELIVERY: z
    .object({
      status: z.enum(["SENT", "PENDING", "FAILED", "UNCERTAIN", "CANCELLED"]),
      cycle: z.number().int(),
      attempt: z.number().int(),
      error: z.string().nullable(),
    })
    .strict(),
  NOTIFICATIONS_RETRIED: z
    .object({ count: z.number().int(), uncertainConfirmed: z.boolean() })
    .strict(),
  NOTIFICATIONS_READ: z.object({ count: z.number().int() }).strict(),
  NOTIFICATION_PREFERENCES_UPDATED: z
    .object({ events: z.array(z.string()) })
    .strict(),
  SUBSCRIPTION_EXPIRED: z
    .object({
      before: z.enum(["ACTIVE", "TRIAL"]),
      after: z.literal("EXPIRED"),
    })
    .strict(),
  CHECKLIST_LAUNCHED: checklistEventMetadata,
  CHECKLIST_STARTED: checklistEventMetadata,
  CHECKLIST_CANCELLED: checklistEventMetadata,
  CHECKLIST_COMPLETED: checklistEventMetadata,
  CHECKLIST_REOPENED: checklistEventMetadata,
  CHECKLIST_RESCHEDULED: checklistEventMetadata,
  CHECKLIST_ITEM_ASSIGNED: checklistEventMetadata,
  CHECKLIST_ITEM_CHECKED: checklistEventMetadata,
  CHECKLIST_ITEM_UNCHECKED: checklistEventMetadata,
  CHECKLIST_ITEM_GENERATED: checklistEventMetadata,
  CHECKLIST_ACTION_EXECUTED: checklistEventMetadata,
  CHECKLIST_ITEM_OVERDUE: checklistEventMetadata,
  CHECKLIST_TEMPLATE_SAVED: checklistEventMetadata,
  CHECKLIST_EXPORTED: checklistEventMetadata,

  TICKET_CREATED: ticketEventSchemas.CREATED,
  TICKET_COMMENTED: ticketEventSchemas.COMMENTED,
  TICKET_STATUS_CHANGED: ticketEventSchemas.STATUS_CHANGED,
  TICKET_PRIORITY_CHANGED: ticketEventSchemas.PRIORITY_CHANGED,
  TICKET_ASSIGNED: ticketEventSchemas.ASSIGNED,
  ASSIGNMENTS_EXPORTED: z
    .object({
      count: z.number().int().min(0).max(10000),
      filters: z
        .object({
          organizationId: recordId.optional(),
          departmentId: recordId.optional(),
          locationId: recordId.optional(),
          status: z.enum(["ONBOARDING", "ACTIVE", "OFFBOARDING"]).optional(),
          noEquipment: z.literal("true").optional(),
          noLicense: z.literal("true").optional(),
          sort: z.literal("name"),
          order: z.enum(["asc", "desc"]),
          searchUsed: z.boolean(),
        })
        .strict(),
    })
    .strict(),
  ATTACHMENT_CREATED: z
    .object({
      parentId: recordId,
      kind: z.enum([
        "invoice",
        "equipment",
        "software",
        "ticket",
        "ticketComment",
      ]),
      sizeBytes: z.number().int(),
      replaced: z.boolean(),
    })
    .strict(),
  ATTACHMENT_DELETED: z
    .object({
      parentId: recordId,
      kind: z.enum([
        "invoice",
        "equipment",
        "software",
        "ticket",
        "ticketComment",
      ]),
    })
    .strict(),
  INVOICE_CREATED: z
    .object({ status: z.enum(["PENDING", "PAID", "CANCELLED"]) })
    .strict(),
  INVOICE_UPDATED: z.object({ fields: z.array(z.string()) }).strict(),
  INVOICE_STATUS_CHANGED: z
    .object({
      before: z.enum(["PENDING", "PAID", "CANCELLED"]),
      after: z.enum(["PENDING", "PAID", "CANCELLED"]),
    })
    .strict(),
  INVOICE_LINKS_UPDATED: z
    .object({ equipment: z.number().int(), subscriptions: z.number().int() })
    .strict(),
  INVOICES_EXPORTED: z
    .object({
      count: z.number().int().max(10000),
      filters: z
        .object({
          from: z.string(),
          to: z.string(),
          supplierId: recordId.optional(),
          status: z.string().optional(),
          overdue: z.boolean(),
          excludeCancelled: z.literal("true").optional(),
          searchUsed: z.boolean(),
        })
        .strict(),
    })
    .strict(),
  ...Object.fromEntries(
    [
      "SOFTWARE_CREATED",
      "SOFTWARE_UPDATED",
      "SOFTWARE_DELETED",
      "SOFTWARE_PLAN_CREATED",
      "SOFTWARE_PLAN_UPDATED",
      "SOFTWARE_PLAN_DELETED",
      "SUBSCRIPTION_CREATED",
      "SUBSCRIPTION_UPDATED",
      "SUBSCRIPTION_ACTIVATED",
      "SUBSCRIPTION_CANCELLED",
      "SUBSCRIPTION_RENEWED",
      "SOFTWARE_ACCOUNT_CREATED",
      "SOFTWARE_ACCOUNT_UPDATED",
      "LICENSE_KEY_UPDATED",
      "LICENSE_KEY_REVEALED",
      "ACCOUNT_REVIEWED",
    ].map((action) => [
      action,
      z
        .object({ fields: z.array(z.string().max(40)).max(30).optional() })
        .strict(),
    ]),
  ),
  ...Object.fromEntries(
    [
      "LICENSE_GRANTED",
      "LICENSE_REVOKED",
      "ACCOUNT_ACCESS_GRANTED",
      "ACCOUNT_ACCESS_REVOKED",
    ].map((action) => [
      action,
      z.object({ employeeId: recordId, parentId: recordId }).strict(),
    ]),
  ),
  EMPLOYEE_ENTITLEMENTS_REVOKED: z
    .object({ licenses: z.number().int(), accesses: z.number().int() })
    .strict(),
  ...Object.fromEntries(
    [
      "SUBSCRIPTIONS_EXPORTED",
      "LICENSES_EXPORTED",
      "SOFTWARE_ACCOUNTS_EXPORTED",
    ].map((action) => [
      action,
      z
        .object({
          count: z.number().int().max(10000),
          filters: z
            .object({
              softwareId: recordId.optional(),
              subscriptionId: recordId.optional(),
              organizationId: recordId.optional(),
              employeeId: recordId.optional(),
              status: z.string().optional(),
              review: z.string().optional(),
              reviewReason: z
                .enum(["DEPARTED", "SHARED_NO_MFA", "OVERDUE"])
                .optional(),
              capacity: z.enum(["available", "full"]).optional(),
              renewalDays: z.enum(["30", "60"]).optional(),
              current: z.literal("true").optional(),
              departed: z.literal("true").optional(),
              oneTimeYear: z
                .string()
                .regex(/^\d{4}$/)
                .optional(),
              searchUsed: z.boolean(),
            })
            .strict(),
        })
        .strict(),
    ]),
  ),
  ...Object.fromEntries(
    [
      "EQUIPMENT_CREATED",
      "EQUIPMENT_UPDATED",
      "EQUIPMENT_ARCHIVED",
      "CATEGORY_CREATED",
      "CATEGORY_UPDATED",
      "CATEGORY_DELETED",
      "SUPPLIER_CREATED",
      "SUPPLIER_UPDATED",
      "SUPPLIER_DELETED",
    ].map((action) => [
      action,
      z
        .object({
          fields: z.array(z.string().max(40)).max(40),
          before: z.string().optional(),
          after: z.string().optional(),
        })
        .strict(),
    ]),
  ),
  ASSIGNMENT_CREATED: z
    .object({
      equipmentId: recordId,
      employeeId: recordId,
      kind: z.enum(["PERMANENT", "LOAN"]),
    })
    .strict(),
  ASSIGNMENT_RETURNED: z
    .object({
      equipmentId: recordId,
      employeeId: recordId,
      condition: z.string(),
    })
    .strict(),
  ASSIGNMENT_LOST: z
    .object({ equipmentId: recordId, employeeId: recordId })
    .strict(),
  LOAN_DATE_CHANGED: z
    .object({ equipmentId: recordId, employeeId: recordId })
    .strict(),
  EQUIPMENT_IMPORTED: z
    .object({
      created: z.number().int(),
      updated: z.number().int(),
      unchanged: z.number().int(),
      categories: z.number().int(),
      suppliers: z.number().int(),
    })
    .strict(),
  EQUIPMENT_EXPORTED: z
    .object({
      count: z.number().int().max(10000),
      filters: z
        .object({
          categoryId: recordId.optional(),
          supplierId: recordId.optional(),
          locationId: recordId.optional(),
          employeeId: recordId.optional(),
          status: z.string().optional(),
          warranty: z.string().optional(),
          departed: z.string().optional(),
          organizationId: recordId.optional(),
          lateLoan: z.literal("true").optional(),
          categoryExact: z.literal("true").optional(),
          lifecycle: z.literal("current").optional(),
          valuation: z.enum(["eligible", "missing"]).optional(),
          searchUsed: z.boolean(),
        })
        .strict(),
    })
    .strict(),
  EQUIPMENT_DOCUMENT_GENERATED: z
    .object({
      kind: z.enum(["handover", "return"]),
      count: z.number().int().max(100),
      employeeId: recordId,
    })
    .strict(),
  EQUIPMENT_LABELS_GENERATED: z
    .object({ count: z.number().int().max(210) })
    .strict(),
  REFERENCE_CREATED: z.object({
    fields: z.array(z.enum(["name", "organizationId", "address", "city"])),
  }),
  REFERENCE_UPDATED: z.object({
    fields: z.array(z.enum(["name", "organizationId", "address", "city"])),
  }),
  REFERENCE_DELETED: z.object({ fields: z.array(z.string()).max(0) }),
  EMPLOYEE_CREATED: z.object({
    fields: z.array(
      z.enum([
        "firstName",
        "lastName",
        "email",
        "phone",
        "jobTitle",
        "status",
        "startDate",
        "endDate",
        "organizationId",
        "departmentId",
        "locationId",
        "managerId",
      ]),
    ),
  }),
  EMPLOYEE_UPDATED: z.object({
    fields: z.array(
      z.enum([
        "firstName",
        "lastName",
        "email",
        "phone",
        "jobTitle",
        "status",
        "startDate",
        "endDate",
        "organizationId",
        "departmentId",
        "locationId",
        "managerId",
      ]),
    ),
  }),
  EMPLOYEE_STATUS_CHANGED: z.object({
    before: z.enum(["ONBOARDING", "ACTIVE", "OFFBOARDING", "LEFT"]),
    after: z.enum(["ONBOARDING", "ACTIVE", "OFFBOARDING", "LEFT"]),
  }),
  EMPLOYEE_IMMEDIATE_DEPARTURE: z.object({
    before: z.literal("ACTIVE"),
    after: z.literal("LEFT"),
  }),
  EMPLOYEES_IMPORTED: z.object({
    created: z.number().int().nonnegative(),
    updated: z.number().int().nonnegative(),
    unchanged: z.number().int().nonnegative(),
    organizations: z.number().int().nonnegative(),
    departments: z.number().int().nonnegative(),
  }),
  EMPLOYEES_EXPORTED: z.object({
    count: z.number().int().min(0).max(10_000),
    columns: z.array(
      z.enum([
        "email",
        "prenom",
        "nom",
        "poste",
        "statut",
        "date_arrivee",
        "date_depart",
        "organisation",
        "pole",
        "site",
        "manager_email",
      ]),
    ),
    filters: z.object({
      searchUsed: z.boolean(),
      status: z
        .enum(["ONBOARDING", "ACTIVE", "OFFBOARDING", "LEFT"])
        .optional(),
      organizationId: recordId.optional(),
      departmentId: recordId.optional(),
      locationId: recordId.optional(),
      managerId: recordId.optional(),
      sort: z.enum(["lastName", "firstName", "email", "status", "jobTitle"]),
      order: z.enum(["asc", "desc"]),
    }),
  }),
  USER_ROLE_CHANGED: beforeAfter(z.object({ role: roleSchema })),
  USER_STATUS_CHANGED: beforeAfter(z.object({ isActive: z.boolean() })),
  USER_EMPLOYEE_CHANGED: beforeAfter(
    z.object({ employeeId: recordId.nullable() }),
  ),
  USER_SESSIONS_REVOKED: z.object({ count: z.number().int().nonnegative() }),
  SESSIONS_REVOKED: z.object({
    count: z.number().int().nonnegative(),
    scope: z.enum(["one", "others"]),
  }),
  AUDIT_EXPORTED: z.object({
    count: z.number().int().min(0).max(10_000),
    filters: auditQuerySchema.pick({
      from: true,
      to: true,
      userId: true,
      entityId: true,
      entityType: true,
      action: true,
      sort: true,
      order: true,
    }),
  }),
};
type AuditDatabase = Pick<PrismaClient | Prisma.TransactionClient, "auditLog">;
/** Closed action-specific payloads: never accept request bodies or model snapshots. */
export function writeAudit(
  db: AuditDatabase,
  input: {
    action: AuditAction;
    userId?: string;
    entityType:
      | "Retention"
      | "RetentionHold"
      | "PrivacyOperation"
      | "EncryptionRotation"
      | "User"
      | "Invitation"
      | "Account"
      | "Authentication"
      | "Mfa"
      | "AuditLog"
      | "Equipment"
      | "Assignment"
      | "Employee"
      | "Organization"
      | "Department"
      | "Location"
      | "Category"
      | "Supplier"
      | "Software"
      | "SoftwarePlan"
      | "Subscription"
      | "License"
      | "SoftwareAccount"
      | "AccountAccess"
      | "Invoice"
      | "Attachment"
      | "Ticket"
      | "Checklist"
      | "ChecklistTemplate"
      | "Notification";
    // Software domain entities never carry raw model snapshots in audit changes.

    entityId?: string;
    providerId?: string;
    method?: "TOTP" | "WEBAUTHN" | "RECOVERY_CODE" | "PASSWORD";
    reason?: "INVALID_PROOF" | "COUNTER_REGRESSION" | "CHALLENGE_INVALID";
    changes?: unknown;
  },
) {
  const payload = payloadSchemas[input.action]?.parse(input.changes) ?? {
    ...(input.providerId
      ? {
          providerId: z
            .enum(["google", "microsoft", "credential"])
            .parse(input.providerId),
        }
      : {}),
    ...(input.method ? { method: input.method } : {}),
    ...(input.reason ? { reason: input.reason } : {}),
  };
  // This trace records the attempt, not the surrounding transaction's commit.
  // Never pass the audit input (identities and domain values) to operational logs.
  log("info", "AUDIT_WRITE");
  return db.auditLog.create({
    data: {
      action: input.action,
      userId: input.userId,
      entityType: input.entityType,
      entityId: input.entityId ?? randomUUID(),
      changes: sanitizeAudit(payload) ?? {},
    },
  });
}
function scope(query: AuditQuery, admin: boolean): Prisma.AuditLogWhereInput {
  return {
    AND: [
      ...(admin ? [] : [{ action: { in: [...businessActions] } }]),
      ...(query.action ? [{ action: query.action }] : []),
      ...(query.entityType ? [{ entityType: query.entityType }] : []),
      ...(query.entityId ? [{ entityId: query.entityId }] : []),
      ...(query.userId ? [{ userId: query.userId }] : []),
      {
        createdAt: {
          ...(query.from ? { gte: parisDayBoundary(query.from) } : {}),
          ...(query.to ? { lt: parisDayBoundary(query.to, true) } : {}),
        },
      },
    ],
  };
}
const auditSelect = {
  id: true,
  userId: true,
  action: true,
  entityType: true,
  entityId: true,
  changes: true,
  createdAt: true,
  user: { select: { name: true } },
} satisfies Prisma.AuditLogSelect;
const clean = <T extends { changes: unknown }>(row: T) => ({
  ...row,
  changes: sanitizeAudit(row.changes),
});
export async function listAudit(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const query = auditQuerySchema.parse(input);
  return db.$transaction(
    async (tx) => {
      const { user } = await serviceAccess(tx, actor, {
        action: "read",
        resource: { type: "audit", category: "business" },
      });
      const where = {
        ...scope(query, user.role === "ADMIN"),
        id: {
          notIn: (
            await tx.privacyOperationItem.findMany({
              where: { kind: "AuditLog" },
              select: { entityId: true },
            })
          ).map((i) => i.entityId),
        },
      };
      const total = await tx.auditLog.count({ where });
      const rows = await tx.auditLog.findMany({
        where,
        select: auditSelect,
        orderBy: [{ [query.sort]: query.order }, { id: "asc" }],
        take: query.pageSize,
        skip: (query.page - 1) * query.pageSize,
      });
      return { rows: rows.map(clean), total, query };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
export async function auditDetail(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const id = recordId.parse(input);
  const { user } = await serviceAccess(db, actor, {
    action: "read",
    resource: { type: "audit", category: "business" },
  });
  if (
    await db.privacyOperationItem.count({
      where: { kind: "AuditLog", entityId: id },
    })
  )
    throw new ServiceError("PRIVACY_ARCHIVED", 403);
  const row = await db.auditLog.findFirst({
    where: {
      id,
      ...(user.role === "ADMIN"
        ? {}
        : { action: { in: [...businessActions] } }),
    },
    select: auditSelect,
  });
  if (!row) throw new ServiceError("NOT_FOUND", 404);
  return clean(row);
}
export async function exportAudit(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const query = auditQuerySchema.parse(input);
  return db.$transaction(
    async (tx) => {
      await lockUsers(tx, [actor.userId]);
      const { user } = await serviceAccess(tx, actor, {
        action: "audit:export",
        resource: { type: "audit", category: "business" },
      });
      const where = {
        ...scope(query, user.role === "ADMIN"),
        id: {
          notIn: (
            await tx.privacyOperationItem.findMany({
              where: { kind: "AuditLog" },
              select: { entityId: true },
            })
          ).map((i) => i.entityId),
        },
      };
      const count = await tx.auditLog.count({ where });
      if (count > 10_000) throw new ServiceError("EXPORT_TOO_LARGE", 422);
      let csv =
        "\uFEFF" +
        csvRow([
          "Date (Europe/Paris)",
          "Auteur",
          "Action",
          "Type",
          "Identifiant",
          "Changements",
        ]);
      for (let skip = 0; skip < count; skip += 500) {
        const rows = await tx.auditLog.findMany({
          where,
          select: auditSelect,
          orderBy: [{ [query.sort]: query.order }, { id: "asc" }],
          skip,
          take: 500,
        });
        for (const row of rows)
          csv += csvRow([
            formatDate(row.createdAt),
            row.user?.name ?? "Système",
            row.action,
            row.entityType,
            row.entityId,
            JSON.stringify(sanitizeAudit(row.changes)),
          ]);
      }
      await writeAudit(tx, {
        action: "AUDIT_EXPORTED",
        userId: actor.userId,
        entityType: "AuditLog",
        changes: { count, filters: query },
      });
      return csv;
    },
    { isolationLevel: "RepeatableRead", timeout: 30_000 },
  );
}
