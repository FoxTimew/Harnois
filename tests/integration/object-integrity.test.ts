import { randomUUID, createHash } from "node:crypto";
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { getDb } from "@/server/db";
import {
  verifyObjectBatch,
  type ObjectReader,
} from "@/server/operations/object-integrity";
const db = getDb();
const scope = "a".repeat(64),
  hash = createHash("sha256").update("abc").digest("hex");
let prefix: string, invoiceId: string, supplierId: string;
const now = new Date("2026-12-01T10:00:00Z");
beforeEach(async () => {
  prefix = `integrity-${randomUUID()}`;
  supplierId = (
    await db.supplier.create({ data: { name: prefix, searchText: prefix } })
  ).id;
  invoiceId = (
    await db.invoice.create({
      data: {
        supplierId,
        number: prefix,
        searchText: prefix,
        issueDate: now,
        amountExclTax: "1",
        taxAmount: "0",
        amountInclTax: "1",
      },
    })
  ).id;
});
afterEach(async () => {
  await db.attachment.deleteMany({ where: { invoiceId } });
  await db.invoice.delete({ where: { id: invoiceId } });
  await db.supplier.delete({ where: { id: supplierId } });
});
async function add(
  number: number,
  sizeBytes = 3,
  createdAt = new Date("2026-01-01"),
) {
  return db.attachment.create({
    data: {
      id: `${prefix}-${String(number).padStart(3, "0")}`,
      storageKey: `${prefix}/${number}`,
      fileName: "fixture.pdf",
      mimeType: "application/pdf",
      sizeBytes,
      sha256: hash,
      invoiceId,
      createdAt,
    },
  });
}
function storage(): ObjectReader {
  return {
    async *list() {},
    digest: vi.fn(async () => ({ size: 3, sha256: hash })),
    close() {},
  };
}
// Dedicated test database; every created row is removed by this file's cleanup.
describe("online immutable-object verification on PostgreSQL", () => {
  it("reports wrong content, wrong sizes and unavailable objects", async () => {
    for (let i = 0; i < 3; i++) await add(i);
    const reader = storage();
    vi.mocked(reader.digest).mockImplementation(async (key) => {
      if (key.endsWith("/2")) throw new Error("private provider error");
      return key.endsWith("/0")
        ? { size: 3, sha256: "b".repeat(64) }
        : { size: 4, sha256: hash };
    });
    const result = await verifyObjectBatch(db, reader, scope, undefined, now);
    expect(result.issues.map((i) => i.reason)).toEqual([
      "HASH_MISMATCH",
      "SIZE_MISMATCH",
      "READ_FAILED",
    ]);
    expect(result.state).toMatchObject({ done: true, checked: 3, errors: 3 });
    expect(JSON.stringify(result)).not.toContain("private provider");
  });
  it("does not report a concurrent legitimate deletion as corruption", async () => {
    const row = await add(0),
      reader = storage();
    vi.mocked(reader.digest).mockImplementation(async () => {
      await db.attachment.delete({ where: { id: row.id } });
      throw new Error("missing");
    });
    const result = await verifyObjectBatch(db, reader, scope, undefined, now);
    expect(result.state).toMatchObject({ removed: 1, errors: 0, done: true });
  });
  it("resumes after the object limit and excludes objects created after the cutoff", async () => {
    for (let i = 0; i < 102; i++) await add(i);
    await add(200, 3, new Date("2026-12-02"));
    const reader = storage(),
      first = await verifyObjectBatch(db, reader, scope, undefined, now);
    expect(first.state).toMatchObject({ checked: 100, done: false });
    const second = await verifyObjectBatch(db, reader, scope, first.state, now);
    expect(second.state).toMatchObject({ checked: 102, done: true, errors: 0 });
    expect(reader.digest).toHaveBeenCalledTimes(102);
    await expect(
      verifyObjectBatch(db, reader, "b".repeat(64), second.state, now),
    ).rejects.toThrow("INVALID_VERIFICATION_STATE");
  });
  it("bounds bytes per batch independently of the object count", async () => {
    for (let i = 0; i < 27; i++) await add(i, 10_000_000);
    const reader = storage();
    vi.mocked(reader.digest).mockResolvedValue({
      size: 10_000_000,
      sha256: hash,
    });
    const first = await verifyObjectBatch(db, reader, scope, undefined, now);
    expect(first.state).toMatchObject({
      checked: 25,
      bytes: 250_000_000,
      done: false,
    });
    const last = await verifyObjectBatch(db, reader, scope, first.state, now);
    expect(last.state).toMatchObject({ checked: 27, done: true, errors: 0 });
  });
});
