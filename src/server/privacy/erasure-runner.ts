import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { lockStaff, lockInventory } from "@/server/locks";
import { lockUsers } from "@/server/auth/service-access";
import { getStorage, type Storage } from "@/server/storage";
import { writeAudit } from "@/server/services/audit";
import { ServiceError } from "@/server/services/errors";
import {
  appendErasureRecord,
  verifiedLedger,
  ledgerDigest,
  type ErasureItem,
} from "./ledger";
import { erasedLabel } from "@/lib/privacy-erasure";

const placeholderEmail = (id: string) => `erased-${id}@example.invalid`;
/** Lock all parent tiers before dependent rows, including contributions to other dossiers. */
async function lockScopeParents(
  tx: Prisma.TransactionClient,
  operationId: string,
) {
  const items = await tx.privacyOperationItem.findMany({
    where: { operationId },
  });
  const ids = (kind: string) =>
    items.filter((i) => i.kind === kind).map((i) => i.entityId);
  const checklists = await tx.checklist.findMany({
    where: {
      OR: [
        { id: { in: ids("Checklist") } },
        { items: { some: { id: { in: ids("ChecklistItem") } } } },
        { events: { some: { id: { in: ids("ChecklistEvent") } } } },
      ],
    },
    select: { id: true },
  });
  const licenses = await tx.license.findMany({
    where: { id: { in: ids("License") } },
    select: { subscriptionId: true },
  });
  const accesses = await tx.accountAccess.findMany({
    where: { id: { in: ids("AccountAccess") } },
    select: { accountId: true },
  });
  const assignments = await tx.equipmentAssignment.findMany({
    where: { id: { in: ids("EquipmentAssignment") } },
    select: { equipmentId: true },
  });
  for (const [table, keys] of [
    ["Checklist", checklists.map((c) => c.id)],
    ["Subscription", licenses.map((l) => l.subscriptionId)],
    [
      "SoftwareAccount",
      [...ids("SoftwareAccount"), ...accesses.map((a) => a.accountId)],
    ],
    ["Equipment", assignments.map((a) => a.equipmentId)],
  ] as const) {
    const sorted = [...new Set(keys)].sort();
    if (sorted.length)
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM ${Prisma.raw(`"${table}"`)} WHERE id IN (${Prisma.join(sorted)}) ORDER BY id FOR UPDATE`,
      );
  }
}
/** Preserve only documented structural event values. No free text survives. */
function structural(value: Prisma.JsonValue): Prisma.InputJsonObject {
  if (!value || Array.isArray(value) || typeof value !== "object") return {};
  const result: Record<string, Prisma.InputJsonValue> = {};
  const keys = new Set([
    "before",
    "after",
    "status",
    "priority",
    "type",
    "version",
    "count",
    "isDone",
    "isRequired",
    "position",
    "previousPosition",
    "newPosition",
    "actionKey",
  ]);
  for (const [k, v] of Object.entries(value))
    if (
      keys.has(k) &&
      (typeof v === "boolean" ||
        typeof v === "number" ||
        (typeof v === "string" && /^[A-Z_]{1,40}$/.test(v)))
    )
      result[k] = v;
  return result;
}
export async function scrubErasureItem(
  tx: Prisma.TransactionClient,
  item: ErasureItem,
  now: Date,
) {
  const where = { id: item.entityId };
  switch (item.kind) {
    case "Employee":
      await tx.employee.updateMany({
        where,
        data: {
          firstName: "Dossier",
          lastName: "effacé",
          email: placeholderEmail(item.entityId),
          phone: null,
          jobTitle: null,
          searchText: "",
          managerId: null,
        },
      });
      break;
    case "User":
      await tx.user.updateMany({
        where,
        data: {
          name: erasedLabel,
          email: placeholderEmail(item.entityId),
          image: null,
          emailVerified: false,
          isActive: false,
          erasedAt: now,
          lastLoginAt: null,
        },
      });
      await tx.notificationPreference.deleteMany({
        where: { userId: item.entityId },
      });
      await tx.notificationSettings.deleteMany({
        where: { userId: item.entityId },
      });
      break;
    case "Account":
      await tx.account.deleteMany({ where });
      break;
    case "Session":
      await tx.session.deleteMany({ where });
      break;
    case "TotpFactor":
      await tx.totpFactor.deleteMany({ where });
      break;
    case "WebAuthnCredential":
      await tx.webAuthnCredential.deleteMany({ where });
      break;
    case "RecoveryCode":
      await tx.recoveryCode.deleteMany({ where });
      break;
    case "Verification":
      await tx.verification.deleteMany({ where });
      break;
    case "RateLimit":
      await tx.rateLimit.deleteMany({ where });
      break;
    case "Invitation":
      await tx.invitation.updateMany({
        where,
        data: {
          email: placeholderEmail(item.entityId),
          tokenHash: `erased-${item.entityId}`,
          revokedAt: now,
        },
      });
      break;
    case "EquipmentAssignment":
      await tx.equipmentAssignment.updateMany({
        where,
        data: { notes: null, returnNotes: null },
      });
      break;
    case "License":
      await tx.license.updateMany({ where, data: { licenseKey: null } });
      break;
    case "AccountAccess":
      await tx.accountAccess.updateMany({ where, data: { role: null } });
      break;
    case "SoftwareAccount":
      await tx.softwareAccount.updateMany({
        where,
        data: {
          identifier: `erased-${item.entityId}`,
          searchText: "",
          url: null,
          notes: null,
          passwordManagerLocation: null,
          status: "DELETED",
        },
      });
      break;
    case "Ticket":
      await tx.ticket.updateMany({
        where,
        data: {
          title: erasedLabel,
          description: "Données identifiantes effacées.",
          searchText: "",
        },
      });
      break;
    case "TicketComment":
      await tx.ticketComment.updateMany({
        where,
        data: {
          body: "Contenu effacé dans le cadre d’une demande de confidentialité.",
        },
      });
      break;
    case "TicketEvent": {
      const row = await tx.ticketEvent.findUnique({ where });
      if (row)
        await tx.ticketEvent.update({
          where,
          data: { metadata: structural(row.metadata) },
        });
      break;
    }
    case "Checklist":
      await tx.checklist.updateMany({
        where,
        data: { title: erasedLabel, description: null },
      });
      break;
    case "ChecklistItem":
      await tx.checklistItem.updateMany({
        where,
        data: {
          label: "Tâche archivée",
          description: null,
          comment: null,
          actionEvidence: Prisma.DbNull,
        },
      });
      break;
    case "ChecklistEvent": {
      const row = await tx.checklistEvent.findUnique({ where });
      if (row)
        await tx.checklistEvent.update({
          where,
          data: { metadata: structural(row.metadata), message: null },
        });
      break;
    }
    case "Notification":
      await tx.notificationSecret.deleteMany({
        where: { notificationId: item.entityId },
      });
      await tx.notification.updateMany({
        where,
        data: {
          recipient: null,
          subject: null,
          body: "Contenu effacé.",
          payload: {},
          error: null,
          leaseToken: null,
          leaseOwner: null,
          leaseExpiresAt: null,
        },
      });
      break;
    case "Attachment":
      if (!item.storageKey)
        throw new ServiceError("PRIVACY_SCOPE_INVALID", 500);
      await tx.storageCleanup.upsert({
        where: { storageKey: item.storageKey },
        create: { storageKey: item.storageKey, notBefore: now },
        update: { notBefore: now },
      });
      await tx.attachment.deleteMany({ where });
      break;
    case "AuditLog":
      await tx.auditLog.updateMany({
        where,
        data: {
          userId: null,
          entityId: "erased",
          changes: Prisma.DbNull,
          ipAddress: null,
        },
      });
      break;
    case "RetentionHold":
      await tx.retentionHold.updateMany({
        where,
        data: {
          reason:
            "Décision archivée après effacement des données identifiantes.",
        },
      });
      break;
  }
}

/** One bounded batch. Ledger mirrors are fsynced before any identifying value is removed. */
export async function runErasureBatch(
  db: PrismaClient,
  storage?: Storage,
  now = new Date(),
) {
  const outcome = await db.$transaction(
    async (tx) => {
      const gate = await tx.$queryRaw<
        { locked: boolean }[]
      >`SELECT pg_try_advisory_xact_lock(hashtextextended('harnois:scheduler',0)) AS locked`;
      if (!gate[0].locked) return null;
      const operation = await tx.privacyOperation.findFirst({
        where: { status: { not: "COMPLETE" } },
        orderBy: [{ confirmedAt: "asc" }, { id: "asc" }],
      });
      if (!operation) return null;
      await lockStaff(tx);
      await lockInventory(tx);
      if (operation.subjectUserId)
        await lockUsers(tx, [operation.subjectUserId]);
      await tx.$queryRaw`SELECT id FROM "Employee" WHERE id=${operation.employeeId} FOR UPDATE`;
      await lockScopeParents(tx, operation.id);
      // Staff excludes all business writes; user locking also excludes authentication writes.
      const persisted = await tx.privacyOperation.findMany({
        where: { ledgerDigest: { not: null } },
        select: { id: true, ledgerDigest: true },
      });
      if (persisted.length) {
        const currentLedger = await verifiedLedger(
          operation.status === "QUEUED",
        );
        const known = new Map(
          currentLedger.records.map((e) => [
            e.record.operationId,
            ledgerDigest(e),
          ]),
        );
        if (persisted.some((p) => known.get(p.id) !== p.ledgerDigest))
          throw new ServiceError("PRIVACY_LEDGER_STALE", 503);
      }
      if (operation.status === "QUEUED") {
        const items = await tx.privacyOperationItem.findMany({
          where: { operationId: operation.id },
          orderBy: [{ kind: "asc" }, { entityId: "asc" }],
          select: { kind: true, entityId: true, storageKey: true },
        });
        const digest = await appendErasureRecord({
          operationId: operation.id,
          employeeId: operation.employeeId,
          subjectUserId: operation.subjectUserId,
          confirmedAt: operation.confirmedAt.toISOString(),
          items: items as ErasureItem[],
        });
        await tx.privacyOperation.update({
          where: { id: operation.id },
          data: { ledgerDigest: digest, status: "RUNNING" },
        });
        return {
          id: operation.id,
          files: [] as { id: string; storageKey: string | null }[],
        };
      }
      const ledger = await verifiedLedger();
      if (
        !ledger.records.some(
          (e) =>
            e.record.operationId === operation.id &&
            ledgerDigest(e) === operation.ledgerDigest,
        )
      )
        throw new ServiceError("PRIVACY_LEDGER_INVALID", 503);
      const pending = await tx.privacyOperationItem.findMany({
        where: { operationId: operation.id, doneAt: null },
        orderBy: [{ kind: "asc" }, { entityId: "asc" }],
        take: 100,
      });
      for (const item of pending) {
        await scrubErasureItem(tx, item as ErasureItem, now);
        await tx.privacyOperationItem.update({
          where: { id: item.id },
          data: { doneAt: now },
        });
      }
      if (pending.length)
        return {
          id: operation.id,
          files: [] as { id: string; storageKey: string | null }[],
        };
      await tx.privacyOperation.update({
        where: { id: operation.id },
        data: { status: "WAITING_STORAGE" },
      });
      return {
        id: operation.id,
        files: await tx.privacyOperationItem.findMany({
          where: { operationId: operation.id, kind: "Attachment" },
          select: { id: true, storageKey: true },
        }),
      };
    },
    { timeout: 30000 },
  );
  if (!outcome) return false;
  const current = await db.privacyOperation.findUniqueOrThrow({
    where: { id: outcome.id },
  });
  if (current.status !== "WAITING_STORAGE") return true;
  // S3 calls are outside the business transaction. Repeating DELETE/HEAD is safe for immutable keys.
  for (const file of outcome.files) {
    if (!file.storageKey) throw new ServiceError("PRIVACY_SCOPE_INVALID", 500);
    const client = storage ?? getStorage();
    await client.delete(file.storageKey);
    if (await client.exists(file.storageKey))
      throw new ServiceError("PRIVACY_STORAGE_PENDING", 503);
    await db.storageCleanup.deleteMany({
      where: { storageKey: file.storageKey },
    });
  }
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('harnois:scheduler',0))`;
    await lockStaff(tx);
    if (current.confirmedById !== "restore")
      await lockUsers(tx, [current.confirmedById]);
    await tx.$queryRaw`SELECT id FROM "Employee" WHERE id=${current.employeeId} FOR UPDATE`;
    const changed = await tx.privacyOperation.updateMany({
      where: { id: current.id, status: "WAITING_STORAGE" },
      data: { status: "COMPLETE", completedAt: now },
    });
    if (!changed.count) return;
    await tx.employee.update({
      where: { id: current.employeeId },
      data: { privacyState: "ERASED", erasedAt: now },
    });
    await writeAudit(tx, {
      userId:
        current.confirmedById === "restore" ? undefined : current.confirmedById,
      action: "PRIVACY_ERASURE_COMPLETED",
      entityType: "PrivacyOperation",
      entityId: current.id,
      changes: { count: outcome.files.length },
    });
  });
  return true;
}
