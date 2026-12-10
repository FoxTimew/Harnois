import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  Prisma,
  type PrismaClient,
  type EncryptionRotationCategory,
} from "@/generated/prisma/client";
import {
  decryptSecret,
  encryptSecret,
  keyIdSchema,
  type EncryptionKeys,
} from "@/server/crypto";
import { writeAudit } from "./audit";

export class RotationError extends Error {
  constructor(
    public readonly code:
      | "BUSY"
      | "KEY_MISMATCH"
      | "INVALID_CIPHERTEXT"
      | "DELIVERY_IN_PROGRESS"
      | "NOT_FOUND",
  ) {
    super(code);
  }
}
const categories = ["TOTP", "LICENSE", "NOTIFICATION"] as const;
// Closed SQL identifiers, never derived from CLI or HTTP input.
const columns = {
  TOTP: {
    table: "TotpFactor",
    id: "id",
    cipher: "secretEncrypted",
    owner: "userId",
    purpose: "totp",
    count: "totpCount",
  },
  LICENSE: {
    table: "License",
    id: "id",
    cipher: "licenseKey",
    owner: "id",
    purpose: "license",
    count: "licenseCount",
  },
  NOTIFICATION: {
    table: "NotificationSecret",
    id: "notificationId",
    cipher: "ciphertext",
    owner: "notificationId",
    purpose: "notification",
    count: "notificationCount",
  },
} as const;
const fingerprint = (keys: EncryptionKeys) =>
  createHash("sha256")
    .update(Buffer.from(keys.ENCRYPTION_KEY, "hex"))
    .digest("hex");
async function lock(tx: Prisma.TransactionClient) {
  // Isolated maintenance transaction: no business ancestor lock is acquired after this lock.
  const [row] = await tx.$queryRaw<
    { acquired: boolean }[]
  >`SELECT pg_try_advisory_xact_lock(754928126) AS acquired`;
  if (!row.acquired) throw new RotationError("BUSY");
}
export async function beginEncryptionRotation(
  db: PrismaClient,
  keys: EncryptionKeys,
) {
  const targetKeyId = keyIdSchema.parse(keys.ENCRYPTION_KEY_ID ?? "primary");
  return db.$transaction(async (tx) => {
    await lock(tx);
    if (await tx.encryptionRotation.findFirst({ where: { completedAt: null } }))
      throw new RotationError("BUSY");
    const row = await tx.encryptionRotation.create({
      data: { targetKeyId, keyFingerprint: fingerprint(keys) },
    });
    await writeAudit(tx, {
      action: "ENCRYPTION_ROTATION_STARTED",
      entityType: "EncryptionRotation",
      entityId: row.id,
      changes: { targetKeyId },
    });
    return row;
  });
}
/** One bounded, atomic batch. Conditional writes preserve concurrent changes and business updatedAt. */
export async function rotateEncryptionBatch(
  db: PrismaClient,
  keys: EncryptionKeys,
  input: unknown,
) {
  const { id, batchSize } = z
    .object({
      id: z.string().min(1).max(64),
      batchSize: z.number().int().min(1).max(500).default(100),
    })
    .parse(input);
  return db.$transaction(
    async (tx) => {
      await lock(tx);
      const job = await tx.encryptionRotation.findUnique({ where: { id } });
      if (!job) throw new RotationError("NOT_FOUND");
      if (
        job.targetKeyId !== (keys.ENCRYPTION_KEY_ID ?? "primary") ||
        job.keyFingerprint !== fingerprint(keys)
      )
        throw new RotationError("KEY_MISMATCH");
      if (job.phase === "COMPLETE") return job;
      const c = columns[job.category];
      const table = Prisma.raw(`"${c.table}"`),
        pk = Prisma.raw(`"${c.id}"`),
        cipher = Prisma.raw(`"${c.cipher}"`),
        owner = Prisma.raw(`"${c.owner}"`);
      const rows = await tx.$queryRaw<
        { id: string; owner: string; value: string }[]
      >(Prisma.sql`
      SELECT ${pk} AS id, ${owner} AS owner, ${cipher} AS value FROM ${table}
      WHERE ${cipher} IS NOT NULL AND (${job.cursor}::text IS NULL OR ${pk} > ${job.cursor}) ORDER BY ${pk} LIMIT ${batchSize}`);
      let changed = 0;
      for (const row of rows) {
        if (job.category === "NOTIFICATION") {
          // Same order as delivery finalization: Notification, then its secret. No network here.
          const [notification] = await tx.$queryRaw<
            { status: string }[]
          >`SELECT status FROM "Notification" WHERE id = ${row.id} FOR UPDATE`;
          if (notification?.status === "PROCESSING")
            throw new RotationError("DELIVERY_IN_PROGRESS");
        }
        let plaintext: string;
        try {
          plaintext = decryptSecret(
            row.value,
            keys,
            `${c.purpose}:${row.owner}`,
          );
        } catch {
          throw new RotationError("INVALID_CIPHERTEXT");
        }
        if (!row.value.startsWith(`v2:${job.targetKeyId}:`)) {
          if (job.phase === "VERIFY") {
            // A previous writer inserted behind our cursor. Rescan instead of declaring completion.
            return tx.encryptionRotation.update({
              where: { id },
              data: { phase: "ROTATE", category: "TOTP", cursor: null },
            });
          }
          const value = encryptSecret(
            plaintext,
            keys,
            `${c.purpose}:${row.owner}`,
          );
          changed += await tx.$executeRaw(
            Prisma.sql`UPDATE ${table} SET ${cipher} = ${value} WHERE ${pk} = ${row.id} AND ${cipher} = ${row.value}`,
          );
        }
      }
      const last = rows.at(-1);
      const nextCategory = categories[categories.indexOf(job.category) + 1] as
        EncryptionRotationCategory | undefined;
      const finished = !last && !nextCategory && job.phase === "VERIFY";
      const result = await tx.encryptionRotation.update({
        where: { id },
        data: {
          ...(last
            ? { cursor: last.id }
            : {
                cursor: null,
                category: nextCategory ?? "TOTP",
                phase: nextCategory
                  ? job.phase
                  : finished
                    ? "COMPLETE"
                    : "VERIFY",
              }),
          [c.count]: { increment: changed },
          ...(finished ? { completedAt: new Date() } : {}),
        },
      });
      if (changed || finished)
        await writeAudit(tx, {
          action: finished
            ? "ENCRYPTION_ROTATION_COMPLETED"
            : "ENCRYPTION_ROTATION_BATCH",
          entityType: "EncryptionRotation",
          entityId: id,
          changes: {
            targetKeyId: job.targetKeyId,
            category: job.category,
            count: changed,
            totpCount: result.totpCount,
            licenseCount: result.licenseCount,
            notificationCount: result.notificationCount,
          },
        });
      return result;
    },
    { timeout: 30_000 },
  );
}
