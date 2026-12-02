import { it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import {
  calculateInvoiceVat,
  invoiceAmountsMatch,
} from "@/lib/invoice-amounts";
import { invoiceFieldsSchema } from "@/lib/invoice-validation";
import { validateFile } from "@/server/files/images";
import { UploadSlots } from "@/server/files/slots";
import { can } from "@/server/auth/permissions";
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "harnois-file-test-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});
const signal = () => AbortSignal.timeout(30000);
it.each([
  ["20", "20.00", "120.00"],
  ["10", "10.00", "110.00"],
  ["5.5", "5.50", "105.50"],
  ["2.1", "2.10", "102.10"],
  ["0", "0.00", "100.00"],
])("calculates VAT %s with Decimal", (rate, tax, total) => {
  expect(calculateInvoiceVat("100", rate)).toEqual({
    taxAmount: tax,
    amountInclTax: total,
  });
});
it("rounds tax half up at a cent without floating point error", () => {
  expect(calculateInvoiceVat("0.05", "10")).toEqual({
    taxAmount: "0.01",
    amountInclTax: "0.06",
  });
  expect(
    invoiceAmountsMatch({
      amountExclTax: "0.10",
      taxAmount: "0.20",
      amountInclTax: "0.30",
    }),
  ).toBe(true);
});
it.each(["USD", "GBP"])("rejects currency %s", (currency) => {
  expect(
    invoiceFieldsSchema.safeParse({
      number: "A",
      supplierId: "supplier",
      issueDate: "2026-01-01",
      amountExclTax: "1",
      taxAmount: "0",
      amountInclTax: "1",
      currency,
    }).success,
  ).toBe(false);
});
it.each(["ADMIN", "IT_MANAGER", "TECHNICIAN", "EMPLOYEE"] as const)(
  "restricts invoice export for %s",
  (role) => {
    expect(
      can(
        { id: "user", isActive: true, employeeId: null, role },
        "invoices:export",
        "invoices",
      ),
    ).toBe(["ADMIN", "IT_MANAGER"].includes(role));
  },
);
it("bounds simultaneous uploads and their waiting queue", async () => {
  const slots = new UploadSlots(2, 2),
    a = await slots.acquire(signal()),
    b = await slots.acquire(signal());
  let started = false;
  const c = slots.acquire(signal()).then((release) => {
    started = true;
    return release;
  });
  const d = slots.acquire(signal());
  await expect(slots.acquire(signal())).rejects.toMatchObject({
    code: "UPLOAD_BUSY",
  });
  expect(started).toBe(false);
  a();
  const releaseC = await c;
  expect(started).toBe(true);
  b();
  const releaseD = await d;
  releaseC();
  releaseD();
  const next = await slots.acquire(signal());
  next();
});
it("removes aborted waiting requests without leaking capacity", async () => {
  const slots = new UploadSlots(1, 1),
    release = await slots.acquire(signal()),
    controller = new AbortController();
  const queued = slots.acquire(controller.signal);
  controller.abort();
  await expect(queued).rejects.toMatchObject({ code: "UPLOAD_TIMEOUT" });
  release();
  const next = await slots.acquire(signal());
  next();
});
it("rejects HEIC with a distinct actionable error", async () => {
  const header = Buffer.concat([
    Buffer.from([0, 0, 0, 24]),
    Buffer.from("ftypheic"),
    Buffer.from([0, 0, 0, 0]),
    Buffer.from("mif1heic"),
  ]);
  await writeFile(join(dir, "input"), header);
  await expect(
    validateFile(
      join(dir, "input"),
      join(dir, "out"),
      true,
      10000000,
      signal(),
    ),
  ).rejects.toMatchObject({ code: "FILE_HEIC" });
});
it("refuses oversized decoded image dimensions without resizing", async () => {
  const bytes = await sharp({
    create: { width: 10000, height: 4001, channels: 3, background: "#578976" },
  })
    .jpeg()
    .toBuffer();
  await writeFile(join(dir, "input"), bytes);
  await expect(
    validateFile(
      join(dir, "input"),
      join(dir, "out"),
      true,
      10000000,
      signal(),
    ),
  ).rejects.toMatchObject({ code: "IMAGE_INVALID" });
});
it("refuses animated WebP instead of silently flattening it", async () => {
  const bytes = await sharp(Buffer.from([255, 0, 0, 0, 255, 0]), {
    raw: { width: 1, height: 2, channels: 3, pageHeight: 1 },
  })
    .webp({ loop: 0, delay: [100, 100] })
    .toBuffer();
  expect((await sharp(bytes, { animated: true }).metadata()).pages).toBe(2);
  await writeFile(join(dir, "input"), bytes);
  await expect(
    validateFile(
      join(dir, "input"),
      join(dir, "out"),
      true,
      10000000,
      signal(),
    ),
  ).rejects.toMatchObject({ code: "IMAGE_INVALID" });
});
it("preserves PNG pixels and dimensions losslessly", async () => {
  const bytes = await sharp({
    create: { width: 123, height: 89, channels: 3, background: "#578976" },
  })
    .png()
    .toBuffer();
  await writeFile(join(dir, "input"), bytes);
  const file = await validateFile(
    join(dir, "input"),
    join(dir, "out"),
    true,
    10000000,
    signal(),
  );
  expect([file.width, file.height]).toEqual([123, 89]);
  expect(await sharp(file.path).raw().toBuffer()).toEqual(
    await sharp(bytes).raw().toBuffer(),
  );
});
it("rejects a PDF used as an equipment photo", async () => {
  await writeFile(join(dir, "input"), "%PDF-1.4\n%%EOF");
  await expect(
    validateFile(
      join(dir, "input"),
      join(dir, "out"),
      true,
      10000000,
      signal(),
    ),
  ).rejects.toMatchObject({ code: "FILE_TYPE" });
});
it("rejects a truncated image with a valid signature", async () => {
  await writeFile(
    join(dir, "input"),
    Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0,
    ]),
  );
  await expect(
    validateFile(
      join(dir, "input"),
      join(dir, "out"),
      true,
      10000000,
      signal(),
    ),
  ).rejects.toMatchObject({ code: "IMAGE_INVALID" });
});
it.each(["compose.prod.yml", "docker-compose.yml"])(
  "keeps S3 private and temp memory bounded in %s",
  (name) => {
    const text = readFileSync(name, "utf8").replace(/\r\n/g, "\n"),
      section = text.split("  seaweedfs:")[1].split("\n  s3-bucket:")[0];
    expect(section).not.toMatch(/^ {4}ports:/m);
    expect(section).toContain("networks: [storage]");
    expect(text).toContain("internal: true");
    expect(section).toContain("-s3.allowedOrigins=");
    expect(section).toContain("-filer.allowedOrigins=");
    expect(text).toContain("size=100663296");
    const app = text.split("  app:")[1].split(/\n {2}[a-z][a-z-]+:\n/)[0];
    expect(app).not.toContain("S3_BOOTSTRAP");
  },
);
