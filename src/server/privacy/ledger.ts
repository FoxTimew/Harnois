import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { readFile, readdir, open, rename, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { getServerEnv } from "@/server/env";
import { ServiceError } from "@/server/services/errors";

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
export const erasureItemSchema = z
  .object({
    kind: z.enum([
      "Employee",
      "User",
      "Account",
      "Session",
      "TotpFactor",
      "WebAuthnCredential",
      "RecoveryCode",
      "Invitation",
      "Verification",
      "RateLimit",
      "EquipmentAssignment",
      "License",
      "AccountAccess",
      "SoftwareAccount",
      "Ticket",
      "TicketComment",
      "TicketEvent",
      "Checklist",
      "ChecklistItem",
      "ChecklistEvent",
      "Notification",
      "Attachment",
      "AuditLog",
      "RetentionHold",
    ]),
    entityId: id,
    storageKey: z.string().max(512).nullable(),
  })
  .strict();
export type ErasureItem = z.infer<typeof erasureItemSchema>;
const recordSchema = z
  .object({
    version: z.literal(1),
    sequence: z.number().int().positive(),
    previous: z.string().regex(/^[a-f0-9]{64}$/),
    operationId: id,
    employeeId: id,
    subjectUserId: id.nullable(),
    confirmedAt: z.iso.datetime(),
    items: z.array(erasureItemSchema).max(100000),
  })
  .strict();
export type LedgerRecord = z.infer<typeof recordSchema>;
type SignedRecord = { record: LedgerRecord; mac: string };
const zero = "0".repeat(64);
export const ledgerDigest = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
const mac = (record: unknown, key: Buffer) =>
  createHmac("sha256", key)
    .update("harnois:erasure-ledger:v1:" + JSON.stringify(record))
    .digest("hex");

export async function ledgerConfiguration() {
  const env = getServerEnv();
  if (
    !env.PRIVACY_LEDGER_DIR ||
    !env.PRIVACY_LEDGER_MIRROR_DIR ||
    !env.PRIVACY_LEDGER_KEY_PATH
  )
    throw new ServiceError("PRIVACY_LEDGER_UNCONFIGURED", 503);
  const dirs = [env.PRIVACY_LEDGER_DIR, env.PRIVACY_LEDGER_MIRROR_DIR].map(
    (d) => resolve(d),
  );
  if (dirs[0] === dirs[1])
    throw new ServiceError("PRIVACY_LEDGER_UNCONFIGURED", 503);
  const keyFile = await stat(env.PRIVACY_LEDGER_KEY_PATH);
  if (process.platform !== "win32" && keyFile.mode & 0o077)
    throw new ServiceError("PRIVACY_LEDGER_PERMISSIONS", 503);
  const hex = (await readFile(env.PRIVACY_LEDGER_KEY_PATH, "utf8")).trim();
  if (!/^[a-fA-F0-9]{64}$/.test(hex))
    throw new ServiceError("PRIVACY_LEDGER_KEY", 503);
  // Directories must already be mounted/configured: never silently create a missing remote mount.
  for (const dir of dirs) {
    const info = await stat(dir);
    if (!info.isDirectory())
      throw new ServiceError("PRIVACY_LEDGER_UNCONFIGURED", 503);
    if (process.platform !== "win32" && info.mode & 0o077)
      throw new ServiceError("PRIVACY_LEDGER_PERMISSIONS", 503);
  }
  return { dirs, key: Buffer.from(hex, "hex") };
}
async function durableWrite(path: string, value: unknown) {
  const temp = path + ".pending";
  const f = await open(temp, "w", 0o600);
  try {
    await f.writeFile(JSON.stringify(value) + "\n");
    await f.sync();
  } finally {
    await f.close();
  }
  await rename(temp, path);
  const parent = await open(resolve(path, ".."), "r");
  try {
    await parent.sync();
  } finally {
    await parent.close();
  }
}
async function readLedger(dir: string, key: Buffer) {
  const names = (await readdir(dir))
    .filter((n) => n.endsWith(".json") && n !== "head.json")
    .sort();
  const records: SignedRecord[] = [];
  let previous = zero;
  for (const name of names) {
    const raw = JSON.parse(await readFile(join(dir, name), "utf8"));
    const record = recordSchema.parse(raw.record);
    const expected = mac(record, key),
      given = String(raw.mac ?? "");
    if (
      !/^[a-f0-9]{64}$/.test(given) ||
      !timingSafeEqual(
        Buffer.from(given, "hex"),
        Buffer.from(expected, "hex"),
      ) ||
      record.sequence !== records.length + 1 ||
      record.previous !== previous ||
      name !== `${String(record.sequence).padStart(10, "0")}.json`
    )
      throw new ServiceError("PRIVACY_LEDGER_INVALID", 503);
    records.push({ record, mac: given });
    previous = ledgerDigest(records.at(-1));
  }
  return {
    records,
    head: { version: 1, count: records.length, digest: previous },
  };
}
/** Global database scheduler lock serializes append/recovery across worker instances. */
export async function verifiedLedger(repair = false) {
  const { dirs, key } = await ledgerConfiguration();
  const ledgers = await Promise.all(dirs.map((d) => readLedger(d, key)));
  const longest =
    ledgers[0].records.length >= ledgers[1].records.length
      ? ledgers[0]
      : ledgers[1];
  for (let i = 0; i < dirs.length; i++) {
    const shorter = ledgers[i];
    for (let j = 0; j < shorter.records.length; j++)
      if (ledgerDigest(shorter.records[j]) !== ledgerDigest(longest.records[j]))
        throw new ServiceError("PRIVACY_LEDGER_DIVERGED", 503);
    if (!repair && shorter.records.length !== longest.records.length)
      throw new ServiceError("PRIVACY_LEDGER_DIVERGED", 503);
    if (repair)
      for (const entry of longest.records.slice(shorter.records.length))
        await durableWrite(
          join(
            dirs[i],
            `${String(entry.record.sequence).padStart(10, "0")}.json`,
          ),
          entry,
        );
    let head: unknown;
    try {
      head = JSON.parse(await readFile(join(dirs[i], "head.json"), "utf8"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    const signedHead = { ...longest.head, mac: mac(longest.head, key) };
    if (head !== undefined) {
      const saved = z
        .object({
          version: z.literal(1),
          count: z.number().int().nonnegative(),
          digest: z.string().regex(/^[a-f0-9]{64}$/),
          mac: z.string().regex(/^[a-f0-9]{64}$/),
        })
        .strict()
        .parse(head);
      const { mac: savedMac, ...checkpoint } = saved;
      const expectedDigest =
        saved.count === 0
          ? zero
          : shorter.records[saved.count - 1]
            ? ledgerDigest(shorter.records[saved.count - 1])
            : null;
      if (
        saved.digest !== expectedDigest ||
        !timingSafeEqual(
          Buffer.from(savedMac, "hex"),
          Buffer.from(mac(checkpoint, key), "hex"),
        )
      )
        throw new ServiceError("PRIVACY_LEDGER_HEAD", 503);
    }
    if (JSON.stringify(head) !== JSON.stringify(signedHead)) {
      if (!repair && (head !== undefined || longest.records.length))
        throw new ServiceError("PRIVACY_LEDGER_HEAD", 503);
      if (repair) await durableWrite(join(dirs[i], "head.json"), signedHead);
    }
  }
  return { ...longest, dirs, key };
}
export async function appendErasureRecord(
  input: Omit<LedgerRecord, "version" | "sequence" | "previous">,
) {
  const ledger = await verifiedLedger(true);
  const found = ledger.records.find(
    (e) => e.record.operationId === input.operationId,
  );
  if (found) {
    const old = {
      operationId: found.record.operationId,
      employeeId: found.record.employeeId,
      subjectUserId: found.record.subjectUserId,
      confirmedAt: found.record.confirmedAt,
      items: found.record.items,
    };
    if (ledgerDigest(old) !== ledgerDigest(input))
      throw new ServiceError("PRIVACY_LEDGER_CONFLICT", 503);
    return ledgerDigest(found);
  }
  const record = recordSchema.parse({
    version: 1,
    sequence: ledger.head.count + 1,
    previous: ledger.head.digest,
    ...input,
  });
  const entry = { record, mac: mac(record, ledger.key) };
  for (const dir of ledger.dirs)
    await durableWrite(
      join(dir, `${String(record.sequence).padStart(10, "0")}.json`),
      entry,
    );
  await verifiedLedger(true);
  return ledgerDigest(entry);
}
