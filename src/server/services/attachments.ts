import "server-only";
import { assertItemVisible } from "@/server/privacy/access";
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  Prisma,
  type PrismaClient,
  type Attachment,
} from "@/generated/prisma/client";
import {
  attachmentTargetSchema,
  fileNameSchema,
  maxFileBytes,
  maxLogoBytes,
  type AttachmentTarget,
} from "@/lib/attachment-validation";
import { recordId } from "@/lib/admin-validation";
import {
  serviceAccess,
  lockUsers,
  type Actor,
} from "@/server/auth/service-access";
import { assertPermission } from "@/server/auth/permissions";
import { lockInventory } from "@/server/locks";
import type { Storage } from "@/server/storage";
import { uploadSlots } from "@/server/files/slots";
import { receiveFile } from "@/server/files/streams";
import { validateFile } from "@/server/files/images";
import { safeFileName } from "@/server/files/headers";
import { writeAudit } from "./audit";
import { ServiceError } from "./errors";
import { ticketAccess } from "./tickets";
import { effectiveTicketStatus } from "@/server/tickets/policy";

type Database = PrismaClient | Prisma.TransactionClient;
const whereParent = (
  target: AttachmentTarget,
): Prisma.AttachmentWhereInput => ({ [`${target.kind}Id`]: target.parentId });
const dto = ({
  id,
  fileName,
  mimeType,
  sizeBytes,
  width,
  height,
  createdAt,
}: Attachment) => ({
  id,
  fileName,
  mimeType,
  sizeBytes,
  width,
  height,
  createdAt: createdAt.toISOString(),
});
export type AttachmentDto = ReturnType<typeof dto>;
export function attachmentParent(row: Attachment): AttachmentTarget {
  if (
    [
      row.invoiceId,
      row.equipmentId,
      row.softwareId,
      row.ticketId,
      row.ticketCommentId,
    ].filter(Boolean).length !== 1
  )
    throw new ServiceError("NOT_FOUND", 404);
  if (row.invoiceId) return { kind: "invoice", parentId: row.invoiceId };
  if (row.equipmentId) return { kind: "equipment", parentId: row.equipmentId };
  if (row.softwareId) return { kind: "software", parentId: row.softwareId };
  if (row.ticketId) return { kind: "ticket", parentId: row.ticketId };
  if (row.ticketCommentId)
    return { kind: "ticketComment", parentId: row.ticketCommentId };
  throw new ServiceError("NOT_FOUND", 404);
}
export async function attachmentAccess(
  db: Database,
  actor: Actor,
  input: unknown,
  mutate = false,
) {
  const target = attachmentTargetSchema.parse(input);
  const { user } = await serviceAccess(db, actor);
  if (target.kind === "invoice") {
    assertPermission(user, mutate ? "update" : "read", "invoices");
    if (
      !(await db.invoice.findUnique({
        where: { id: target.parentId },
        select: { id: true },
      }))
    )
      throw new ServiceError("NOT_FOUND", 404);
  } else if (target.kind === "equipment") {
    const equipment = await db.equipment.findUnique({
      where: { id: target.parentId },
      select: {
        id: true,
        assignments: {
          where: { returnedAt: null },
          select: { employeeId: true },
        },
      },
    });
    if (!equipment) throw new ServiceError("NOT_FOUND", 404);
    assertPermission(user, mutate ? "update" : "read", {
      type: "equipment",
      ownerEmployeeId: equipment.assignments[0]?.employeeId,
    });
  } else if (target.kind === "ticket" || target.kind === "ticketComment") {
    const comment =
      target.kind === "ticketComment"
        ? await db.ticketComment.findUnique({
            where: { id: target.parentId },
            select: { ticketId: true, isInternal: true, authorId: true },
          })
        : null;
    if (target.kind === "ticketComment" && !comment)
      throw new ServiceError("NOT_FOUND", 404);
    if (comment?.isInternal && user.role === "EMPLOYEE")
      throw new ServiceError("NOT_FOUND", 404);
    const { ticket } = await ticketAccess(
      db,
      actor,
      comment?.ticketId ?? target.parentId,
    );
    if (mutate) {
      assertPermission(user, "tickets:comment", {
        type: "tickets",
        ownerEmployeeId: ticket.requesterId,
      });
      if (comment && comment.authorId !== user.id)
        throw new ServiceError("FORBIDDEN", 403);
      const status = effectiveTicketStatus(ticket, new Date());
      if (
        !comment?.isInternal &&
        (status === "CLOSED" ||
          (status === "RESOLVED" && user.role === "EMPLOYEE"))
      )
        throw new ServiceError("TICKET_CLOSED", 409);
    }
  } else {
    const software = await db.software.findUnique({
      where: { id: target.parentId },
      select: { id: true },
    });
    if (!software) throw new ServiceError("NOT_FOUND", 404);
    if (user.role === "EMPLOYEE" && !mutate) {
      const visible =
        user.employeeId &&
        (await db.software.count({
          where: {
            id: target.parentId,
            OR: [
              {
                plans: {
                  some: {
                    subscriptions: {
                      some: {
                        licenses: { some: { employeeId: user.employeeId } },
                      },
                    },
                  },
                },
              },
              {
                accounts: {
                  some: { accesses: { some: { employeeId: user.employeeId } } },
                },
              },
            ],
          },
        }));
      if (!visible) throw new ServiceError("FORBIDDEN", 403);
    } else assertPermission(user, mutate ? "update" : "read", "software");
  }
  return target;
}
async function lockParent(
  tx: Prisma.TransactionClient,
  actor: Actor,
  target: AttachmentTarget,
) {
  await lockInventory(tx);
  await lockUsers(tx, [actor.userId]);
  const table = {
    invoice: "Invoice",
    equipment: "Equipment",
    software: "Software",
    ticket: "Ticket",
    ticketComment: "Ticket",
  }[target.kind];
  const parentId =
    target.kind === "ticketComment"
      ? (
          await tx.ticketComment.findUnique({
            where: { id: target.parentId },
            select: { ticketId: true },
          })
        )?.ticketId
      : target.parentId;
  if (!parentId) throw new ServiceError("NOT_FOUND", 404);
  await tx.$queryRaw(
    Prisma.sql`SELECT "id" FROM ${Prisma.raw(`"${table}"`)} WHERE "id" = ${parentId} FOR UPDATE`,
  );
  await attachmentAccess(tx, actor, target, true);
}
export async function listAttachments(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const target = await attachmentAccess(db, actor, input);
  const rows = await db.attachment.findMany({
    where: whereParent(target),
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const hidden = await db.privacyOperationItem.findMany({
    where: { kind: "Attachment", entityId: { in: rows.map((r) => r.id) } },
    select: { entityId: true },
  });
  return rows.filter((r) => !hidden.some((i) => i.entityId === r.id)).map(dto);
}
export async function readAttachment(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const id = recordId.parse(input);
  await serviceAccess(db, actor);
  const row = await db.attachment.findUnique({ where: { id } });
  if (!row) throw new ServiceError("NOT_FOUND", 404);
  await assertItemVisible(db, "Attachment", id);
  await attachmentAccess(db, actor, attachmentParent(row));
  return row; // Server only; storageKey and digest never enter a client DTO.
}
async function enqueue(tx: Prisma.TransactionClient, storageKey: string) {
  await tx.storageCleanup.upsert({
    where: { storageKey },
    create: { storageKey, notBefore: new Date() },
    update: { notBefore: new Date() },
  });
}
export async function attemptStorageCleanup(
  db: PrismaClient,
  storage: Storage,
  storageKey: string,
) {
  // Only called after a committed deletion or a definitively failed finalization.
  // Phase 11's worker must lock the reservation, check expiry and references first.
  if (
    await db.attachment.findUnique({
      where: { storageKey },
      select: { id: true },
    })
  )
    return;
  try {
    await storage.delete(storageKey);
    await db.storageCleanup.deleteMany({ where: { storageKey } });
  } catch {
    await db.storageCleanup
      .updateMany({
        where: { storageKey },
        data: {
          attempts: { increment: 1 },
          lastAttemptAt: new Date(),
          lastErrorCode: "STORAGE_DELETE_FAILED",
          notBefore: new Date(),
        },
      })
      .catch(() => undefined);
  }
}
export async function uploadAttachment(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
  name: unknown,
  request: Request,
  storage: Storage,
) {
  const target = await attachmentAccess(db, actor, input, true);
  const fileName = fileNameSchema.parse(name);
  const limit = target.kind === "software" ? maxLogoBytes : maxFileBytes;
  if (Number(request.headers.get("content-length")) > limit)
    throw new ServiceError("FILE_TOO_LARGE", 413);
  if (!request.body) throw new ServiceError("FILE_TYPE", 415);
  const signal = AbortSignal.any([
    request.signal,
    AbortSignal.timeout(120_000),
  ]);
  const release = await uploadSlots.acquire(signal);
  let directory: string | undefined, key: string | undefined;
  let committed = false;
  try {
    const root =
      process.env.UPLOAD_TMP_DIR || join(tmpdir(), "harnois-uploads");
    await mkdir(root, { recursive: true, mode: 0o700 });
    directory = await mkdtemp(join(root, "upload-"));
    await receiveFile(request.body, join(directory, "source"), limit, signal);
    const file = await validateFile(
      join(directory, "source"),
      join(directory, "clean"),
      target.kind === "equipment" || target.kind === "software",
      limit,
      signal,
    );
    key = `attachments/${randomUUID()}`;
    const lease = await db.storageCleanup.create({
      data: { storageKey: key, notBefore: new Date(Date.now() + 3600_000) },
    });
    const body = createReadStream(file.path);
    try {
      await storage.put(key, body, file.sizeBytes, file.mimeType, signal);
    } finally {
      body.destroy();
    }
    signal.throwIfAborted();
    const storageKey = key;
    const result = await db.$transaction(
      async (tx) => {
        await lockParent(tx, actor, target);
        // Future cleaner and finalizer serialize on this same reservation row.
        const active = await tx.$queryRaw<
          { id: string }[]
        >`SELECT "id" FROM "StorageCleanup" WHERE "id" = ${lease.id} AND "notBefore" > NOW() FOR UPDATE`;
        if (!active.length) throw new ServiceError("UPLOAD_EXPIRED", 409);
        const ticketId =
          target.kind === "ticket"
            ? target.parentId
            : target.kind === "ticketComment"
              ? (
                  await tx.ticketComment.findUniqueOrThrow({
                    where: { id: target.parentId },
                    select: { ticketId: true },
                  })
                ).ticketId
              : null;
        const existing = await tx.attachment.findMany({
          where: ticketId
            ? { OR: [{ ticketId }, { ticketComment: { ticketId } }] }
            : whereParent(target),
          select: { id: true, storageKey: true, sizeBytes: true },
        });
        if (
          ticketId &&
          (existing.length >= 20 ||
            existing.reduce((sum, item) => sum + item.sizeBytes, 0) +
              file.sizeBytes >
              100_000_000)
        )
          throw new ServiceError("TICKET_ATTACHMENT_LIMIT", 409);
        if (
          !ticketId &&
          target.kind !== "software" &&
          existing.length >= (target.kind === "invoice" ? 10 : 5)
        )
          throw new ServiceError("ATTACHMENT_LIMIT", 409);
        let oldKey: string | undefined;
        if (target.kind === "software" && existing[0]) {
          oldKey = existing[0].storageKey;
          await tx.attachment.delete({ where: { id: existing[0].id } });
          await enqueue(tx, oldKey);
        }
        const row = await tx.attachment.create({
          data: {
            [`${target.kind}Id`]: target.parentId,
            storageKey,
            fileName: safeFileName(fileName, file.mimeType),
            mimeType: file.mimeType,
            sizeBytes: file.sizeBytes,
            sha256: file.sha256,
            width: file.width,
            height: file.height,
            uploadedById: actor.userId,
          },
        });
        await writeAudit(tx, {
          userId: actor.userId,
          action: "ATTACHMENT_CREATED",
          entityType: "Attachment",
          entityId: row.id,
          changes: {
            parentId: target.parentId,
            kind: target.kind,
            sizeBytes: file.sizeBytes,
            replaced: Boolean(oldKey),
          },
        });
        await tx.storageCleanup.delete({ where: { id: lease.id } });
        return { file: dto(row), oldKey };
      },
      { timeout: 20000 },
    );
    committed = true;
    if (result.oldKey) await attemptStorageCleanup(db, storage, result.oldKey);
    return result.file;
  } catch (e) {
    if (key && !committed) await attemptStorageCleanup(db, storage, key);
    if (signal.aborted) throw new ServiceError("UPLOAD_TIMEOUT", 408);
    throw e;
  } finally {
    try {
      if (directory) await rm(directory, { recursive: true, force: true });
    } finally {
      release();
    }
  }
}
export async function deleteAttachment(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
  storage: Storage,
) {
  const id = recordId.parse(input);
  const original = await readAttachment(db, actor, id);
  const target = attachmentParent(original);
  if (target.kind === "ticket" || target.kind === "ticketComment")
    throw new ServiceError("FORBIDDEN", 403); // Published ticket history is immutable.
  await db.$transaction(
    async (tx) => {
      await lockParent(tx, actor, target);
      const row = await tx.attachment.findUnique({ where: { id } });
      if (!row) throw new ServiceError("NOT_FOUND", 404);
      await assertItemVisible(tx, "Attachment", id);
      await tx.attachment.delete({ where: { id } });
      await enqueue(tx, row.storageKey);
      await writeAudit(tx, {
        userId: actor.userId,
        action: "ATTACHMENT_DELETED",
        entityType: "Attachment",
        entityId: id,
        changes: { kind: target.kind, parentId: target.parentId },
      });
    },
    { timeout: 20000 },
  );
  await attemptStorageCleanup(db, storage, original.storageKey);
}
