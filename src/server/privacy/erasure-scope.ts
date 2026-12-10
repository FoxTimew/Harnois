import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { getServerEnv } from "@/server/env";
import { mfaNamespace } from "@/server/auth/mfa-policy";
import { passwordRateKey, privateRateKey } from "@/server/auth/rate-limit";
import { ServiceError } from "@/server/services/errors";
import { effectiveTicketStatus } from "@/server/tickets/policy";
import { monthsBefore } from "./retention";
import type { ErasureItem } from "./ledger";

/** Values are hashed only, never persisted or returned. The durable scope contains IDs only. */
export async function collectErasureScope(
  tx: Prisma.TransactionClient,
  employeeId: string,
  now = new Date(),
) {
  const employee = await tx.employee.findUnique({
    where: { id: employeeId },
    include: { user: true },
  });
  if (!employee) throw new ServiceError("NOT_FOUND", 404);
  const uid = employee.user?.id,
    emails = [employee.email, ...(employee.user ? [employee.user.email] : [])];
  const items: ErasureItem[] = [],
    hash = createHash("sha256");
  let bytes = 0;
  const options = { orderBy: { id: "asc" as const }, take: 50001 };
  async function add<T extends { id: string; storageKey?: string }>(
    kind: ErasureItem["kind"],
    promise: PromiseLike<T[]>,
  ) {
    const rows = await promise;
    const content = JSON.stringify(rows, (_k, v) =>
      typeof v === "bigint" ? v.toString() : v,
    );
    bytes += Buffer.byteLength(content);
    if (items.length + rows.length > 50000 || bytes > 12000000)
      throw new ServiceError("PRIVACY_EXPORT_TOO_LARGE", 413);
    hash.update(kind).update(content);
    items.push(
      ...rows.map((r) => ({
        kind,
        entityId: r.id,
        storageKey: kind === "Attachment" ? r.storageKey! : null,
      })),
    );
    return rows;
  }
  await add("Employee", Promise.resolve([employee]));
  if (employee.user) {
    await add("User", Promise.resolve([employee.user]));
    await add(
      "Account",
      tx.account.findMany({ ...options, where: { userId: uid } }),
    );
    await add(
      "Session",
      tx.session.findMany({ ...options, where: { userId: uid } }),
    );
    await add(
      "TotpFactor",
      tx.totpFactor.findMany({ ...options, where: { userId: uid } }),
    );
    await add(
      "WebAuthnCredential",
      tx.webAuthnCredential.findMany({ ...options, where: { userId: uid } }),
    );
    await add(
      "RecoveryCode",
      tx.recoveryCode.findMany({ ...options, where: { userId: uid } }),
    );
  }
  await add(
    "Invitation",
    tx.invitation.findMany({
      ...options,
      where: { OR: [{ employeeId }, { email: { in: emails } }] },
    }),
  );
  // Official Better Auth reset tokens have value=userId. MFA records use a private namespace.
  await add(
    "Verification",
    tx.verification.findMany({
      ...options,
      where: {
        OR: [
          { identifier: { in: emails } },
          ...(uid
            ? [
                { identifier: { startsWith: mfaNamespace(uid) } },
                { value: uid },
              ]
            : []),
        ],
      },
    }),
  );
  await add(
    "RateLimit",
    tx.rateLimit.findMany({
      ...options,
      where: {
        key: {
          in: emails.flatMap((email) => [
            passwordRateKey(email),
            privateRateKey("/request-password-reset", email),
            privateRateKey("/send-verification-email", email),
          ]),
        },
      },
    }),
  );
  const assignments = await add(
    "EquipmentAssignment",
    tx.equipmentAssignment.findMany({ ...options, where: { employeeId } }),
  );
  const licenses = await add(
    "License",
    tx.license.findMany({ ...options, where: { employeeId } }),
  );
  const accesses = await add(
    "AccountAccess",
    tx.accountAccess.findMany({ ...options, where: { employeeId } }),
  );
  const accounts = await tx.softwareAccount.findMany({
    ...options,
    where: { accesses: { some: { employeeId } } },
    include: { accesses: { select: { employeeId: true, revokedAt: true } } },
  });
  const individual = accounts.filter(
    (a) => !a.isShared && a.accesses.every((x) => x.employeeId === employeeId),
  );
  await add("SoftwareAccount", Promise.resolve(individual));
  const sharedAccounts = accounts
    .filter((a) => !individual.includes(a))
    .map((a) => ({ id: a.id, identifier: a.identifier, notes: a.notes }));
  hash.update(JSON.stringify(sharedAccounts));
  const tickets = await add(
    "Ticket",
    tx.ticket.findMany({ ...options, where: { requesterId: employeeId } }),
  );
  const comments = await add(
    "TicketComment",
    tx.ticketComment.findMany({
      ...options,
      where: {
        OR: [
          { ticket: { requesterId: employeeId } },
          ...(uid ? [{ authorId: uid }] : []),
        ],
      },
    }),
  );
  await add(
    "TicketEvent",
    tx.ticketEvent.findMany({
      ...options,
      where: {
        OR: [
          { ticket: { requesterId: employeeId } },
          ...(uid ? [{ actorId: uid }] : []),
        ],
      },
    }),
  );
  const checklists = await add(
    "Checklist",
    tx.checklist.findMany({ ...options, where: { employeeId } }),
  );
  const checklistItems = await add(
    "ChecklistItem",
    tx.checklistItem.findMany({
      ...options,
      where: {
        OR: [
          { checklist: { employeeId } },
          ...(uid ? [{ doneById: uid }] : []),
        ],
      },
    }),
  );
  await add(
    "ChecklistEvent",
    tx.checklistEvent.findMany({
      ...options,
      where: {
        OR: [{ checklist: { employeeId } }, ...(uid ? [{ actorId: uid }] : [])],
      },
    }),
  );
  const notifications = await add(
    "Notification",
    tx.notification.findMany({
      ...options,
      where: {
        OR: [
          { employeeId },
          {
            recipient: {
              in: [...emails, ...(employee.phone ? [employee.phone] : [])],
            },
          },
          ...(uid ? [{ userId: uid }] : []),
          { entityType: "Ticket", entityId: { in: tickets.map((t) => t.id) } },
          {
            entityType: "Checklist",
            entityId: { in: checklists.map((t) => t.id) },
          },
        ],
      },
    }),
  );
  const files = await add(
    "Attachment",
    tx.attachment.findMany({
      ...options,
      where: {
        OR: [
          { ticketId: { in: tickets.map((t) => t.id) } },
          { ticketCommentId: { in: comments.map((c) => c.id) } },
          { equipment: { assignments: { some: { employeeId } } } },
          ...(uid ? [{ uploadedById: uid }] : []),
        ],
      },
    }),
  );
  const holds = await add(
    "RetentionHold",
    tx.retentionHold.findMany({ ...options, where: { employeeId } }),
  );
  await add(
    "AuditLog",
    tx.auditLog.findMany({
      ...options,
      where: {
        NOT: { action: { startsWith: "PRIVACY_ERASURE_" } },
        OR: [
          ...(uid ? [{ userId: uid }] : []),
          ...[...new Set(items.map((i) => i.kind))].map((kind) => ({
            entityType: kind,
            entityId: {
              in: items.filter((i) => i.kind === kind).map((i) => i.entityId),
            },
          })),
        ],
      },
    }),
  );
  const blockers: string[] = [];
  if (employee.privacyState !== "NORMAL")
    blockers.push("Ce dossier est déjà en cours d’effacement ou effacé.");
  if (
    employee.status !== "LEFT" ||
    !employee.endDate ||
    employee.endDate.toISOString().slice(0, 10) >
      monthsBefore(
        now,
        getServerEnv().PRIVACY_ERASURE_AFTER_MONTHS,
      ).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" })
  )
    blockers.push(
      "Le départ doit dater d’au moins la durée de conservation configurée.",
    );
  if (assignments.some((a) => !a.returnedAt))
    blockers.push("Du matériel reste attribué.");
  if (licenses.some((a) => !a.revokedAt))
    blockers.push("Des licences restent attribuées.");
  if (accesses.some((a) => !a.revokedAt))
    blockers.push("Des accès restent attribués.");
  if (tickets.some((t) => effectiveTicketStatus(t, now) !== "CLOSED"))
    blockers.push("Des tickets restent ouverts.");
  if (checklists.some((c) => ["PENDING", "IN_PROGRESS"].includes(c.status)))
    blockers.push("Des checklists restent ouvertes.");
  if (
    await tx.employee.count({
      where: { managerId: employeeId, status: { not: "LEFT" } },
    })
  )
    blockers.push("Des collaborateurs doivent être réaffectés.");
  if (
    uid &&
    ((await tx.ticket.count({
      where: { assigneeId: uid, status: { not: "CLOSED" } },
    })) ||
      (await tx.checklistItem.count({
        where: {
          assigneeId: uid,
          isDone: false,
          checklist: { status: { in: ["PENDING", "IN_PROGRESS"] } },
        },
      })))
  )
    blockers.push(
      "Des traitements attribués à cet utilisateur restent ouverts.",
    );
  if (holds.some((h) => h.decision === "RETAIN" && !h.releasedAt))
    blockers.push("Une conservation justifiée est encore active.");
  if (
    notifications.some((n) =>
      ["PROCESSING", "FAILED", "UNCERTAIN"].includes(n.status),
    )
  )
    blockers.push(
      "Des envois en cours, échoués ou incertains doivent être résolus par ADMIN.",
    );
  return {
    employee,
    items,
    digest: hash.digest("hex"),
    blockers,
    sharedAccounts,
    files: files.map((f) => ({
      id: f.id,
      name: f.fileName,
      bytes: f.sizeBytes,
    })),
    authoredElsewhere: comments
      .filter((c) => !tickets.some((t) => t.id === c.ticketId))
      .map((c) => ({ id: c.id, ticketId: c.ticketId, body: c.body })),
    tasksElsewhere: checklistItems
      .filter((i) => !checklists.some((c) => c.id === i.checklistId))
      .map((i) => ({
        id: i.id,
        label: i.label,
        description: i.description,
        comment: i.comment,
      })),
  };
}
