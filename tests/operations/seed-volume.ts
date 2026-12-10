/** Large disposable fixture, never a demo seed. Valid PDFs with incompressible embedded data. */
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { Readable } from "node:stream";
import { getDb } from "../../src/server/db";
import { getStorage } from "../../src/server/storage";
import { getServerEnv } from "../../src/server/env";
const db = getDb(),
  storage = getStorage();
assert.equal(new URL(getServerEnv().DATABASE_URL).pathname, "/harnois_test");
assert.ok(
  await db.user.findUnique({ where: { id: "operations-fixture-user-ADMIN" } }),
);
const offset = Number(process.argv[2] ?? 0),
  count = Number(process.argv[3] ?? 500);
assert.ok(
  Number.isInteger(offset) &&
    offset >= 0 &&
    Number.isInteger(count) &&
    count > 0 &&
    count <= 2000,
);
function pdf() {
  const parts: Buffer[] = [
      Buffer.from("%PDF-1.7\n%\xE2\xE3\xCF\xD3\n", "latin1"),
    ],
    offsets = [0];
  let length = parts[0].length;
  const add = (value: string | Buffer) => {
    const part = typeof value === "string" ? Buffer.from(value) : value;
    parts.push(part);
    length += part.length;
  };
  const object = (number: number, body: string) => {
    offsets[number] = length;
    add(`${number} 0 obj\n${body}\nendobj\n`);
  };
  object(
    1,
    "<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(fixture.bin) 5 0 R] >> >> >>",
  );
  object(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  object(
    3,
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>",
  );
  object(4, "<< /Length 0 >>\nstream\n\nendstream");
  object(5, "<< /Type /Filespec /F (fixture.bin) /EF << /F 6 0 R >> >>");
  offsets[6] = length;
  const payload = randomBytes(9_998_000);
  add(`6 0 obj\n<< /Type /EmbeddedFile /Length ${payload.length} >>\nstream\n`);
  add(payload);
  add("\nendstream\nendobj\n");
  const xref = length;
  add("xref\n0 7\n0000000000 65535 f \n");
  for (const position of offsets.slice(1))
    add(`${String(position).padStart(10, "0")} 00000 n \n`);
  add(`trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  assert.ok(length < 10_000_000);
  add(Buffer.alloc(10_000_000 - length, 32));
  return Buffer.concat(parts);
}
try {
  const supplier = await db.supplier.findFirstOrThrow();
  let bytes = 0;
  for (let index = offset; index < offset + count; index++) {
    const invoiceId = `operations-volume-invoice-${Math.floor(index / 10)}`;
    await db.invoice.upsert({
      where: { id: invoiceId },
      update: {},
      create: {
        id: invoiceId,
        number: `VOLUME-${Math.floor(index / 10)}`,
        supplierId: supplier.id,
        searchText: "facture fictive test volume",
        issueDate: new Date("2026-12-01"),
        amountExclTax: "0.01",
        taxAmount: "0",
        amountInclTax: "0.01",
      },
    });
    const key = `operations-volume/${String(index).padStart(5, "0")}.pdf`;
    assert.equal(await db.attachment.count({ where: { storageKey: key } }), 0);
    const body = pdf(),
      sha256 = createHash("sha256").update(body).digest("hex");
    await storage.put(key, Readable.from(body), body.length, "application/pdf");
    await db.attachment.create({
      data: {
        storageKey: key,
        fileName: `facture-fictive-${index}.pdf`,
        mimeType: "application/pdf",
        sizeBytes: body.length,
        sha256,
        invoiceId,
      },
    });
    bytes += body.length;
    if ((index + 1) % 50 === 0)
      process.stdout.write(
        JSON.stringify({ created: index + 1 - offset, bytes }) + "\n",
      );
  }
  process.stdout.write(JSON.stringify({ count, bytes, offset }) + "\n");
} finally {
  await db.$disconnect();
}
