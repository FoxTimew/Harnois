import "server-only";
import { createHash } from "node:crypto";
import { Client } from "pg";
import {
  S3Client,
  ListObjectsV2Command,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { getServerEnv } from "@/server/env";
import { decryptSecret } from "@/server/crypto";

const quote = (identifier: string) =>
  '"' + identifier.replaceAll('"', '""') + '"';
/** Offline maintenance only. Cursor batches keep table comparison memory bounded. */
export async function databaseInventory() {
  const env = getServerEnv();
  const client = new Client({
    connectionString: env.DATABASE_URL,
    connectionTimeoutMillis: 5000,
  });
  await client.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const tableNames = (
      await client.query<{ name: string }>(
        "SELECT tablename AS name FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
      )
    ).rows;
    const tables = [];
    for (const { name } of tableNames) {
      const digest = createHash("sha256");
      let count = 0;
      await client.query(
        `DECLARE inventory_cursor NO SCROLL CURSOR FOR SELECT row_to_json(t)::text AS row FROM public.${quote(name)} t ORDER BY row_to_json(t)::text COLLATE "C"`,
      );
      for (;;) {
        const batch = await client.query<{ row: string }>(
          "FETCH FORWARD 500 FROM inventory_cursor",
        );
        for (const row of batch.rows) {
          digest.update(row.row).update("\n");
          count++;
        }
        if (batch.rows.length < 500) break;
      }
      await client.query("CLOSE inventory_cursor");
      tables.push({ name, count, sha256: digest.digest("hex") });
    }
    const sequences = [];
    for (const { name } of (
      await client.query<{ name: string }>(
        "SELECT sequencename AS name FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename",
      )
    ).rows) {
      const values = (
        await client.query(
          `SELECT last_value::text AS value, is_called AS called FROM public.${quote(name)}`,
        )
      ).rows[0];
      sequences.push({ name, ...values });
    }
    const amounts = [];
    const numericColumns = (
      await client.query<{ table_name: string; column_name: string }>(
        "SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='public' AND data_type='numeric' ORDER BY table_name,column_name",
      )
    ).rows;
    for (const column of numericColumns) {
      const values = (
        await client.query(
          `SELECT sum(${quote(column.column_name)})::text AS total, count(${quote(column.column_name)})::text AS count FROM public.${quote(column.table_name)}`,
        )
      ).rows[0];
      amounts.push({
        table: column.table_name,
        column: column.column_name,
        ...values,
      });
    }
    const migrations = (
      await client.query(
        'SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations" ORDER BY migration_name',
      )
    ).rows;
    const partialIndexes = (
      await client.query(
        "SELECT c.relname AS name,i.indisvalid AS valid,i.indisunique AS unique,pg_get_indexdef(i.indexrelid) AS definition FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND i.indpred IS NOT NULL ORDER BY c.relname",
      )
    ).rows;
    const checkConstraints = (
      await client.query(
        "SELECT c.conname AS name,c.convalidated AS validated,pg_get_constraintdef(c.oid) AS definition FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='public' AND c.contype='c' ORDER BY c.conname",
      )
    ).rows;
    const secrets = [];
    for (const [category, table, column, owner, purpose] of [
      ["TOTP", "TotpFactor", "secretEncrypted", "userId", "totp"],
      ["LICENSE", "License", "licenseKey", "id", "license"],
      [
        "NOTIFICATION",
        "NotificationSecret",
        "ciphertext",
        "notificationId",
        "notification",
      ],
    ]) {
      const digest = createHash("sha256");
      let count = 0;
      await client.query(
        `DECLARE secret_cursor NO SCROLL CURSOR FOR SELECT ${quote(column)} AS cipher,${quote(owner)} AS owner FROM ${quote(table)} WHERE ${quote(column)} IS NOT NULL ORDER BY ${quote(owner)}`,
      );
      for (;;) {
        const batch = await client.query<{ cipher: string; owner: string }>(
          "FETCH FORWARD 100 FROM secret_cursor",
        );
        for (const row of batch.rows) {
          decryptSecret(row.cipher, env, `${purpose}:${row.owner}`);
          digest.update(row.cipher).update("\n");
          count++;
        }
        if (batch.rows.length < 100) break;
      }
      await client.query("CLOSE secret_cursor");
      secrets.push({
        category,
        count,
        ciphertextSha256: digest.digest("hex"),
        readable: true,
      });
    }
    await client.query("COMMIT");
    return {
      tables,
      amounts,
      sequences,
      migrations,
      partialIndexes,
      checkConstraints,
      secrets,
    };
  } finally {
    await client.end();
  }
}

/** Includes every object, not just Attachment references. No object content leaves this function. */
export async function storageInventory() {
  const env = getServerEnv();
  if (
    !env.S3_BUCKET ||
    !env.S3_ENDPOINT ||
    !env.S3_REGION ||
    !env.S3_ACCESS_KEY ||
    !env.S3_SECRET_KEY
  )
    throw new Error("STORAGE_UNAVAILABLE");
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
  try {
    const objects = [];
    let continuation: string | undefined;
    do {
      const result = await client.send(
        new ListObjectsV2Command({
          Bucket: env.S3_BUCKET,
          ContinuationToken: continuation,
        }),
        { abortSignal: AbortSignal.timeout(30000) },
      );
      for (const entry of result.Contents ?? []) {
        if (!entry.Key) throw new Error("INVALID_OBJECT");
        const response = await client.send(
          new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: entry.Key }),
          { abortSignal: AbortSignal.timeout(120000) },
        );
        const digest = createHash("sha256");
        let size = 0;
        if (!response.Body) throw new Error("MISSING_OBJECT");
        for await (const chunk of response.Body as AsyncIterable<Uint8Array>) {
          digest.update(chunk);
          size += chunk.length;
        }
        if (size !== entry.Size) throw new Error("OBJECT_CHANGED");
        objects.push({ key: entry.Key, size, sha256: digest.digest("hex") });
      }
      continuation = result.IsTruncated
        ? result.NextContinuationToken
        : undefined;
      if (result.IsTruncated && !continuation) throw new Error("INVALID_PAGE");
    } while (continuation);
    return objects.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  } finally {
    client.destroy();
  }
}
