import "server-only";
import { createHash, randomUUID } from "node:crypto";
import {
  S3Client,
  ListObjectsV2Command,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { z } from "zod";
import { getServerEnv } from "@/server/env";
import { getDb } from "@/server/db";
import type { PrismaClient } from "@/generated/prisma/client";

export type ObjectReference = { key: string; size: number; sha256: string };
export type ObjectReader = {
  list(): AsyncIterable<{ key: string; size: number }>;
  digest(key: string): Promise<{ size: number; sha256: string }>;
  close(): void;
};
export function objectReader(): ObjectReader {
  const env = getServerEnv();
  if (
    !env.S3_BUCKET ||
    !env.S3_ENDPOINT ||
    !env.S3_REGION ||
    !env.S3_ACCESS_KEY ||
    !env.S3_SECRET_KEY
  )
    throw new Error("STORAGE_UNAVAILABLE");
  const bucket = env.S3_BUCKET;
  const client = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY,
      secretAccessKey: env.S3_SECRET_KEY,
    },
    maxAttempts: 2,
  });
  return {
    async *list() {
      let continuation: string | undefined;
      do {
        const page = await client.send(
          new ListObjectsV2Command({
            Bucket: bucket,
            ContinuationToken: continuation,
          }),
          { abortSignal: AbortSignal.timeout(30000) },
        );
        for (const entry of page.Contents ?? []) {
          if (!entry.Key || entry.Size === undefined)
            throw new Error("INVALID_OBJECT");
          yield { key: entry.Key, size: entry.Size };
        }
        continuation = page.IsTruncated
          ? page.NextContinuationToken
          : undefined;
        if (page.IsTruncated && !continuation) throw new Error("INVALID_PAGE");
      } while (continuation);
    },
    async digest(key) {
      const response = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
        { abortSignal: AbortSignal.timeout(120000) },
      );
      if (!response.Body) throw new Error("MISSING_OBJECT");
      const hash = createHash("sha256");
      let size = 0;
      for await (const chunk of response.Body as AsyncIterable<Uint8Array>) {
        size += chunk.length;
        hash.update(chunk);
      }
      return { size, sha256: hash.digest("hex") };
    },
    close() {
      client.destroy();
    },
  };
}

/** Offline: strict key/size equality, DB hashes only. Restore explicitly opts into full reads. */
export async function collectObjectInventory(
  expected: ObjectReference[],
  reader: ObjectReader,
  verifyContent = false,
) {
  const remaining = new Map(expected.map((entry) => [entry.key, entry]));
  if (remaining.size !== expected.length)
    throw new Error("DUPLICATE_REFERENCE");
  const result: ObjectReference[] = [];
  for await (const object of reader.list()) {
    const reference = remaining.get(object.key);
    if (!reference || reference.size !== object.size)
      throw new Error("OBJECT_INVENTORY_MISMATCH");
    if (verifyContent) {
      const actual = await reader.digest(object.key);
      if (actual.size !== reference.size || actual.sha256 !== reference.sha256)
        throw new Error("OBJECT_CONTENT_MISMATCH");
    }
    result.push(reference);
    remaining.delete(object.key);
  }
  if (remaining.size) throw new Error("MISSING_OBJECT");
  return result.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
export async function storageInventory(verifyContent = false) {
  const rows = await getDb().attachment.findMany({
    select: { storageKey: true, sizeBytes: true, sha256: true },
  });
  const reader = objectReader();
  try {
    return await collectObjectInventory(
      rows.map((row) => ({
        key: row.storageKey,
        size: row.sizeBytes,
        sha256: row.sha256,
      })),
      reader,
      verifyContent,
    );
  } finally {
    reader.close();
  }
}

const count = z.number().int().nonnegative();
export const verificationStateSchema = z
  .object({
    version: z.literal(1),
    runId: z.uuid(),
    scope: z.string().regex(/^[a-f0-9]{64}$/),
    startedAt: z.iso.datetime(),
    cursor: z.string().max(200).nullable(),
    done: z.boolean(),
    checked: count,
    bytes: count,
    removed: count,
    errors: count,
  })
  .strict();
export type VerificationState = z.infer<typeof verificationStateSchema>;
export function verificationScope() {
  const env = getServerEnv();
  return createHash("sha256")
    .update(JSON.stringify([env.DATABASE_URL, env.S3_ENDPOINT, env.S3_BUCKET]))
    .digest("hex");
}
/** Online, immutable keys; no business locks. A concurrent legitimate deletion is not corruption. */
export async function verifyObjectBatch(
  db: PrismaClient,
  reader: ObjectReader,
  scope: string,
  previous?: VerificationState,
  now = new Date(),
) {
  const state: VerificationState = previous
    ? verificationStateSchema.parse(previous)
    : {
        version: 1,
        runId: randomUUID(),
        scope,
        startedAt: now.toISOString(),
        cursor: null,
        done: false,
        checked: 0,
        bytes: 0,
        removed: 0,
        errors: 0,
      };
  if (state.scope !== scope || new Date(state.startedAt) > now)
    throw new Error("INVALID_VERIFICATION_STATE");
  const issues: { id: string; key: string; reason: string }[] = [];
  if (state.done) return { state, issues };
  const rows = await db.attachment.findMany({
    where: {
      createdAt: { lte: new Date(state.startedAt) },
      ...(state.cursor ? { id: { gt: state.cursor } } : {}),
    },
    orderBy: { id: "asc" },
    take: 101,
    select: { id: true, storageKey: true, sizeBytes: true, sha256: true },
  });
  let processed = 0,
    bytes = 0;
  for (const row of rows.slice(0, 100)) {
    if (processed && bytes + row.sizeBytes > 256_000_000) break;
    let actual: { size: number; sha256: string } | undefined;
    try {
      actual = await reader.digest(row.storageKey);
    } catch {
      /* Report a closed reason, never provider text. */
    }
    const current = await db.attachment.findUnique({
      where: { id: row.id },
      select: { storageKey: true, sizeBytes: true, sha256: true },
    });
    if (!current) state.removed++;
    else {
      state.checked++;
      const reason =
        current.storageKey !== row.storageKey ||
        current.sha256 !== row.sha256 ||
        current.sizeBytes !== row.sizeBytes
          ? "REFERENCE_CHANGED"
          : !actual
            ? "READ_FAILED"
            : actual.size !== row.sizeBytes
              ? "SIZE_MISMATCH"
              : actual.sha256 !== row.sha256
                ? "HASH_MISMATCH"
                : null;
      if (reason) {
        state.errors++;
        issues.push({ id: row.id, key: row.storageKey, reason });
      }
    }
    bytes += row.sizeBytes;
    state.bytes += actual?.size ?? 0;
    state.cursor = row.id;
    processed++;
  }
  state.done = processed === rows.length;
  return { state, issues };
}
