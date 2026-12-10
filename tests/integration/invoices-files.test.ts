import { randomUUID, createHash } from "node:crypto";
import { it, expect, beforeEach, afterEach } from "vitest";
import sharp from "sharp";
import { authFixture, type AuthFixture } from "../fixtures/auth";
import { MemoryStorage } from "../fixtures/storage";
import type { UserRole } from "@/generated/prisma/client";
import {
  mutateInvoice,
  invoiceDetail,
  listInvoices,
  exportInvoices,
  changeInvoiceLink,
} from "@/server/services/invoices";
import {
  uploadAttachment,
  readAttachment,
  deleteAttachment,
  listAttachments,
} from "@/server/services/attachments";
import { fileHeaders } from "@/server/files/headers";
import { employeeEquipment } from "@/server/services/equipment";
let f: AuthFixture;
let storage: MemoryStorage;
beforeEach(() => {
  f = authFixture();
  storage = new MemoryStorage();
});
afterEach(async () => {
  await f.cleanup();
});
async function identity(role: UserRole = "ADMIN", employeeId?: string) {
  const user = await f.user(role, false);
  if (employeeId)
    await f.db.user.update({ where: { id: user.id }, data: { employeeId } });
  if (role !== "EMPLOYEE")
    await f.db.totpFactor.create({
      data: {
        userId: user.id,
        secretEncrypted: "fixture",
        confirmedAt: new Date(),
      },
    });
  const session = await f.db.session.create({
    data: {
      userId: user.id,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 3600000),
      mfaVerifiedAt: role !== "EMPLOYEE" ? new Date() : null,
    },
  });
  return { userId: user.id, sessionId: session.id };
}
async function setup() {
  const actor = await identity(),
    supplier = await f.db.supplier.create({
      data: { name: randomUUID(), searchText: "fixture supplier" },
    });
  const fields = {
    number: "FACT-" + randomUUID(),
    supplierId: supplier.id,
    issueDate: "2026-01-01",
    dueDate: "2026-02-01",
    amountExclTax: "100.00",
    taxAmount: "20.00",
    amountInclTax: "120.00",
    currency: "EUR" as const,
    externalUrl: null,
    notes: null,
    equipmentIds: [] as string[],
    subscriptionIds: [] as string[],
  };
  const invoice = await mutateInvoice(f.db, actor, { fields });
  return {
    actor,
    supplier,
    fields,
    invoice,
    target: { kind: "invoice" as const, parentId: invoice.id },
  };
}
async function equipment() {
  const category = await f.db.category.create({ data: { name: randomUUID() } });
  return f.db.equipment.create({
    data: {
      name: "Équipement fictif",
      assetTag: randomUUID(),
      searchText: "equipement fictif",
      categoryId: category.id,
    },
  });
}
async function employee() {
  return f.db.employee.create({
    data: {
      email: f.email(),
      firstName: "Camille",
      lastName: "Fictive",
      searchText: "camille fictive",
      status: "ACTIVE",
    },
  });
}
const pdf = Buffer.from(
  "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF",
);
function request(bytes: Uint8Array, length = bytes.length) {
  return new Request("http://localhost/upload", {
    method: "POST",
    body: new Uint8Array(bytes),
    headers: { "Content-Length": String(length) },
  });
}
const image = () =>
  sharp({
    create: { width: 80, height: 60, channels: 3, background: "#48715b" },
  })
    .jpeg()
    .toBuffer();
it.each(["ADMIN", "IT_MANAGER", "TECHNICIAN", "EMPLOYEE"] as const)(
  "enforces invoice permissions for %s",
  async (role) => {
    const s = await setup(),
      actor = await identity(role);
    if (["ADMIN", "IT_MANAGER"].includes(role))
      expect((await invoiceDetail(f.db, actor, s.invoice.id)).number).toBe(
        s.fields.number,
      );
    else {
      await expect(
        invoiceDetail(f.db, actor, s.invoice.id),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        mutateInvoice(f.db, actor, { fields: s.fields }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        exportInvoices(f.db, actor, { from: "2026-01-01", to: "2026-12-31" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  },
);
it("rejects inconsistent totals and duplicate vendor numbers but allows another vendor", async () => {
  const s = await setup();
  await expect(
    mutateInvoice(f.db, s.actor, {
      fields: { ...s.fields, number: randomUUID(), amountInclTax: "120.01" },
    }),
  ).rejects.toMatchObject({ code: "INVOICE_TOTAL_MISMATCH" });
  await expect(
    mutateInvoice(f.db, s.actor, { fields: s.fields }),
  ).rejects.toMatchObject({ code: "DUPLICATE_INVOICE" });
  const supplier = await f.db.supplier.create({
    data: { name: randomUUID(), searchText: "fixture supplier" },
  });
  await expect(
    mutateInvoice(f.db, s.actor, {
      fields: { ...s.fields, supplierId: supplier.id },
    }),
  ).resolves.toHaveProperty("id");
});
it("serializes concurrent duplicate creation", async () => {
  const s = await setup(),
    fields = { ...s.fields, number: randomUUID() };
  const results = await Promise.allSettled([
    mutateInvoice(f.db, s.actor, { fields }),
    mutateInvoice(f.db, s.actor, { fields }),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
});
it("requires payment date, freezes financial fields and permits explicit correction then cancellation", async () => {
  const s = await setup();
  let row = await invoiceDetail(f.db, s.actor, s.invoice.id);
  await expect(
    mutateInvoice(f.db, s.actor, {
      id: row.id,
      updatedAt: row.updatedAt,
      operation: "pay",
    }),
  ).rejects.toMatchObject({ code: "PAYMENT_DATE_REQUIRED" });
  await mutateInvoice(f.db, s.actor, {
    id: row.id,
    updatedAt: row.updatedAt,
    operation: "pay",
    paidAt: "2026-02-01",
  });
  row = await invoiceDetail(f.db, s.actor, row.id);
  expect(row.status).toBe("PAID");
  expect(row.overdue).toBe(false);
  await expect(
    mutateInvoice(f.db, s.actor, {
      id: row.id,
      updatedAt: row.updatedAt,
      fields: { ...s.fields, number: "changed" },
    }),
  ).rejects.toMatchObject({ code: "INVOICE_FINANCIALS_LOCKED" });
  await expect(
    mutateInvoice(f.db, s.actor, {
      id: row.id,
      updatedAt: row.updatedAt,
      operation: "cancel",
    }),
  ).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  await mutateInvoice(f.db, s.actor, {
    id: row.id,
    updatedAt: row.updatedAt,
    fields: { ...s.fields, notes: "Note corrigée" },
  });
  row = await invoiceDetail(f.db, s.actor, row.id);
  await mutateInvoice(f.db, s.actor, {
    id: row.id,
    updatedAt: row.updatedAt,
    operation: "reopen",
  });
  row = await invoiceDetail(f.db, s.actor, row.id);
  expect(row.paidAt).toBeNull();
  expect(row.overdue).toBe(true);
  await mutateInvoice(f.db, s.actor, {
    id: row.id,
    updatedAt: row.updatedAt,
    operation: "cancel",
  });
  row = await invoiceDetail(f.db, s.actor, row.id);
  expect(row.status).toBe("CANCELLED");
  expect(row.overdue).toBe(false);
  await expect(
    mutateInvoice(f.db, s.actor, {
      id: row.id,
      updatedAt: row.updatedAt,
      operation: "reopen",
    }),
  ).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
});
it("rejects stale versions and future payment dates", async () => {
  const s = await setup(),
    row = await invoiceDetail(f.db, s.actor, s.invoice.id);
  await expect(
    mutateInvoice(f.db, s.actor, {
      id: row.id,
      updatedAt: "2020-01-01T00:00:00.000Z",
      fields: s.fields,
    }),
  ).rejects.toMatchObject({ code: "STALE_RECORD" });
  await expect(
    mutateInvoice(f.db, s.actor, {
      id: row.id,
      updatedAt: row.updatedAt,
      operation: "pay",
      paidAt: "2099-01-01",
    }),
  ).rejects.toMatchObject({ code: "PAYMENT_DATE_REQUIRED" });
});
it("sums the complete filtered selection in PostgreSQL without multiplying linked equipment", async () => {
  const s = await setup(),
    a = await equipment(),
    b = await equipment();
  const row = await invoiceDetail(f.db, s.actor, s.invoice.id);
  await mutateInvoice(f.db, s.actor, {
    id: row.id,
    updatedAt: row.updatedAt,
    fields: { ...s.fields, equipmentIds: [a.id, b.id] },
  });
  for (let i = 0; i < 11; i++)
    await mutateInvoice(f.db, s.actor, {
      fields: { ...s.fields, number: randomUUID() },
    });
  const result = await listInvoices(f.db, s.actor, {
    supplierId: s.supplier.id,
    pageSize: 10,
    from: "2026-01-01",
    to: "2026-01-01",
  });
  expect(result.total).toBe(12);
  expect(result.rows).toHaveLength(10);
  expect(result.totals).toEqual({ ht: "1200.00", ttc: "1440.00" });
  const empty = await listInvoices(f.db, s.actor, {
    supplierId: s.supplier.id,
    status: "PAID",
  });
  expect(empty.totals).toEqual({ ht: "0.00", ttc: "0.00" });
});
it("links from equipment and exports one audited row per invoice with no content in audit", async () => {
  const s = await setup(),
    e = await equipment(),
    row = await invoiceDetail(f.db, s.actor, s.invoice.id);
  await changeInvoiceLink(f.db, s.actor, {
    invoiceId: row.id,
    updatedAt: row.updatedAt,
    kind: "equipment",
    parentId: e.id,
    link: true,
  });
  expect((await invoiceDetail(f.db, s.actor, row.id)).equipments).toHaveLength(
    1,
  );
  await expect(exportInvoices(f.db, s.actor, {})).rejects.toMatchObject({
    code: "EXPORT_PERIOD_REQUIRED",
  });
  const csv = await exportInvoices(f.db, s.actor, {
    supplierId: s.supplier.id,
    from: "2026-01-01",
    to: "2026-12-31",
  });
  expect(csv).toContain("montant_ht_eur");
  expect(csv.split(s.fields.number)).toHaveLength(2);
  const audit = await f.db.auditLog.findFirstOrThrow({
    where: { userId: s.actor.userId, action: "INVOICES_EXPORTED" },
  });
  expect(JSON.stringify(audit.changes)).not.toContain(s.fields.number);
});
it.each([
  Buffer.from("MZfake executable"),
  Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
  Buffer.from("<html><script>alert(1)</script></html>"),
])(
  "rejects disguised binary types before writing storage %#",
  async (bytes) => {
    const s = await setup();
    await expect(
      uploadAttachment(
        f.db,
        s.actor,
        s.target,
        "invoice.pdf",
        request(bytes),
        storage,
      ),
    ).rejects.toMatchObject({ code: "FILE_TYPE" });
    expect(storage.objects.size).toBe(0);
  },
);
it("counts streamed bytes even when Content-Length lies", async () => {
  const s = await setup();
  await expect(
    uploadAttachment(
      f.db,
      s.actor,
      s.target,
      "big.pdf",
      request(Buffer.alloc(10_000_001), 1),
      storage,
    ),
  ).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
  expect(storage.objects.size).toBe(0);
});
it("strips GPS and orientation metadata while keeping oriented dimensions and hashing stored bytes", async () => {
  const s = await setup();
  const source = await sharp({
    create: { width: 80, height: 60, channels: 3, background: "#48715b" },
  })
    .withMetadata({ orientation: 6 })
    .withExif({
      IFD3: {
        GPSLatitudeRef: "N",
        GPSLatitude: "48/1 51/1 24/1",
        GPSLongitudeRef: "E",
        GPSLongitude: "2/1 21/1 8/1",
      },
    })
    .jpeg()
    .toBuffer();
  expect((await sharp(source).metadata()).exif).toBeDefined();
  const file = await uploadAttachment(
    f.db,
    s.actor,
    s.target,
    "photo.jpg",
    request(source),
    storage,
  );
  const row = await readAttachment(f.db, s.actor, file.id),
    bytes = storage.objects.get(row.storageKey)!;
  const metadata = await sharp(bytes).metadata();
  expect(metadata.exif).toBeUndefined();
  expect(metadata.xmp).toBeUndefined();
  expect(metadata.orientation).toBeUndefined();
  expect([metadata.width, metadata.height]).toEqual([60, 80]);
  expect(row.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
});
it("refuses invoice file access by TECHNICIAN even with its identifier", async () => {
  const s = await setup(),
    file = await uploadAttachment(
      f.db,
      s.actor,
      s.target,
      "invoice.pdf",
      request(pdf),
      storage,
    ),
    tech = await identity("TECHNICIAN");
  await expect(readAttachment(f.db, tech, file.id)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await expect(
    deleteAttachment(f.db, tech, file.id, storage),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(
    uploadAttachment(
      f.db,
      tech,
      s.target,
      "invoice.pdf",
      request(pdf),
      storage,
    ),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
});
it("allows only current owner photos and never puts current photos in returned history", async () => {
  const actor = await identity(),
    e = await equipment(),
    a = await employee(),
    b = await employee();
  const assignment = await f.db.equipmentAssignment.create({
    data: { equipmentId: e.id, employeeId: a.id },
  });
  const owner = await identity("EMPLOYEE", a.id),
    other = await identity("EMPLOYEE", b.id);
  const file = await uploadAttachment(
    f.db,
    actor,
    { kind: "equipment", parentId: e.id },
    "photo.jpg",
    request(await image()),
    storage,
  );
  expect((await readAttachment(f.db, owner, file.id)).id).toBe(file.id);
  await expect(readAttachment(f.db, other, file.id)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await expect(
    deleteAttachment(f.db, owner, file.id, storage),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  await f.db.equipmentAssignment.update({
    where: { id: assignment.id },
    data: { returnedAt: new Date() },
  });
  await expect(readAttachment(f.db, owner, file.id)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  expect((await employeeEquipment(f.db, owner, a.id))[0].photos).toEqual([]);
});
it("emits all private PDF and image headers with safe filenames", async () => {
  const s = await setup();
  for (const [bytes, name] of [
    [pdf, '../../facture\r\n".pdf'],
    [await image(), "photo.jpg"],
  ] as const) {
    const file = await uploadAttachment(
        f.db,
        s.actor,
        s.target,
        name,
        request(bytes),
        storage,
      ),
      h = fileHeaders(file);
    expect(h.get("X-Content-Type-Options")).toBe("nosniff");
    expect(h.get("Content-Security-Policy")).toBe(
      "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox",
    );
    expect(h.get("Cache-Control")).toBe("private, no-store");
    expect(h.get("Content-Length")).toBe(String(file.sizeBytes));
    expect(h.get("Content-Disposition")).toMatch(
      file.mimeType === "application/pdf" ? /^attachment;/ : /^inline;/,
    );
    expect(h.get("Content-Disposition")).not.toMatch(/[\r\n]/);
  }
});
it("deletes storage strictly after database commit and leaves a durable audit", async () => {
  const s = await setup(),
    file = await uploadAttachment(
      f.db,
      s.actor,
      s.target,
      "invoice.pdf",
      request(pdf),
      storage,
    ),
    row = await readAttachment(f.db, s.actor, file.id);
  storage.beforeDelete = async () => {
    expect(
      await f.db.attachment.findUnique({ where: { id: file.id } }),
    ).toBeNull();
    expect(
      await f.db.auditLog.count({
        where: { entityId: file.id, action: "ATTACHMENT_DELETED" },
      }),
    ).toBe(1);
    expect(
      await f.db.storageCleanup.count({
        where: { storageKey: row.storageKey },
      }),
    ).toBe(1);
  };
  await deleteAttachment(f.db, s.actor, file.id, storage);
  expect(storage.objects.has(row.storageKey)).toBe(false);
  expect(
    await f.db.storageCleanup.count({ where: { storageKey: row.storageKey } }),
  ).toBe(0);
});
it("retains durable cleanup after S3 delete failure", async () => {
  const s = await setup(),
    file = await uploadAttachment(
      f.db,
      s.actor,
      s.target,
      "invoice.pdf",
      request(pdf),
      storage,
    ),
    row = await readAttachment(f.db, s.actor, file.id);
  storage.failDelete = true;
  await deleteAttachment(f.db, s.actor, file.id, storage);
  expect(
    await f.db.attachment.findUnique({ where: { id: file.id } }),
  ).toBeNull();
  expect(storage.objects.has(row.storageKey)).toBe(true);
  expect(
    await f.db.storageCleanup.findUnique({
      where: { storageKey: row.storageKey },
    }),
  ).toMatchObject({ attempts: 1, lastErrorCode: "STORAGE_DELETE_FAILED" });
});
it("rechecks authorization after upload and cleans an unreferenced object", async () => {
  const s = await setup();
  storage.beforePut = async () => {
    await f.db.user.update({
      where: { id: s.actor.userId },
      data: { role: "TECHNICIAN" },
    });
  };
  await expect(
    uploadAttachment(
      f.db,
      s.actor,
      s.target,
      "invoice.pdf",
      request(pdf),
      storage,
    ),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(storage.objects.size).toBe(0);
  expect(
    await f.db.attachment.count({ where: { invoiceId: s.invoice.id } }),
  ).toBe(0);
});
it.each(["invoice", "equipment"] as const)(
  "serializes concurrent %s quota checks",
  async (kind) => {
    const s = await setup(),
      e = await equipment(),
      target = { kind, parentId: kind === "invoice" ? s.invoice.id : e.id },
      bytes = kind === "invoice" ? pdf : await image(),
      limit = kind === "invoice" ? 10 : 5;
    for (let i = 0; i < limit - 1; i++)
      await uploadAttachment(
        f.db,
        s.actor,
        target,
        "file",
        request(bytes),
        storage,
      );
    const results = await Promise.allSettled([
      uploadAttachment(f.db, s.actor, target, "a", request(bytes), storage),
      uploadAttachment(f.db, s.actor, target, "b", request(bytes), storage),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await listAttachments(f.db, s.actor, target)).length).toBe(limit);
    expect(storage.objects.size).toBe(limit);
  },
);
it("keeps the previous logo when upload fails then atomically replaces it", async () => {
  const actor = await identity(),
    software = await f.db.software.create({
      data: { name: randomUUID(), searchText: "fixture software" },
    }),
    target = { kind: "software", parentId: software.id };
  const file = await uploadAttachment(
    f.db,
    actor,
    target,
    "logo.jpg",
    request(await image()),
    storage,
  );
  storage.failPut = true;
  await expect(
    uploadAttachment(
      f.db,
      actor,
      target,
      "new.jpg",
      request(await image()),
      storage,
    ),
  ).rejects.toThrow();
  expect((await listAttachments(f.db, actor, target))[0].id).toBe(file.id);
  storage.failPut = false;
  const replacement = await uploadAttachment(
    f.db,
    actor,
    target,
    "new.jpg",
    request(await image()),
    storage,
  );
  expect((await listAttachments(f.db, actor, target)).map((f) => f.id)).toEqual(
    [replacement.id],
  );
  expect(storage.objects.size).toBe(1);
});
it("enforces exactly one parent even for direct SQL inserts", async () => {
  const s = await setup(),
    e = await equipment();
  for (const parents of [{}, { invoiceId: s.invoice.id, equipmentId: e.id }])
    await expect(
      f.db.attachment.create({
        data: {
          ...parents,
          fileName: "x.pdf",
          mimeType: "application/pdf",
          sizeBytes: 1,
          sha256: "a".repeat(64),
          storageKey: randomUUID(),
        },
      }),
    ).rejects.toThrow();
  const check = await f.db.$queryRaw<
    { conname: string }[]
  >`SELECT conname FROM pg_constraint WHERE conname = 'Attachment_exactly_one_parent_check'`;
  expect(check).toHaveLength(1);
});
