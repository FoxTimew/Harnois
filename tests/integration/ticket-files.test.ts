import { randomUUID } from "node:crypto";
import { beforeEach, afterEach, it, expect } from "vitest";
import sharp from "sharp";
import { authFixture, type AuthFixture } from "../fixtures/auth";
import { MemoryStorage } from "../fixtures/storage";
import {
  ticketIdentity,
  ticketEmployee,
  ticketFields,
} from "../fixtures/tickets";
import {
  createTicket,
  addTicketComment,
  ticketDetail,
  transitionTicket,
} from "@/server/services/tickets";
import {
  uploadAttachment,
  readAttachment,
  listAttachments,
  deleteAttachment,
} from "@/server/services/attachments";
import { fileHeaders } from "@/server/files/headers";
let f: AuthFixture, storage: MemoryStorage;
beforeEach(() => {
  f = authFixture();
  storage = new MemoryStorage();
});
afterEach(async () => {
  await f.cleanup();
});
const pdf = Buffer.from(
  "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF",
);
const request = (data: Uint8Array = pdf) =>
  new Request("http://localhost/upload", {
    method: "POST",
    body: new Uint8Array(data),
    headers: { "Content-Length": String(data.length) },
  });
async function setup() {
  const employee = await ticketEmployee(f),
    owner = await ticketIdentity(f, "EMPLOYEE", employee.id),
    it = await ticketIdentity(f, "TECHNICIAN"),
    ticket = await createTicket(f.db, owner, ticketFields);
  return { owner, it, ticket };
}
it("keeps internal note files inaccessible by ID and out of every requester response", async () => {
  const s = await setup(),
    comment = await addTicketComment(f.db, s.it, s.ticket.id, {
      body: "Note interne",
      isInternal: true,
    }),
    target = { kind: "ticketComment", parentId: comment.id };
  const file = await uploadAttachment(
    f.db,
    s.it,
    target,
    "interne.pdf",
    request(),
    storage,
  );
  expect((await readAttachment(f.db, s.it, file.id)).ticketCommentId).toBe(
    comment.id,
  );
  await expect(readAttachment(f.db, s.owner, file.id)).rejects.toMatchObject({
    code: "NOT_FOUND",
    status: 404,
  });
  await expect(listAttachments(f.db, s.owner, target)).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  const dto = JSON.stringify(await ticketDetail(f.db, s.owner, s.ticket.id));
  for (const hidden of [file.id, "interne.pdf", comment.id, "Note interne"])
    expect(dto).not.toContain(hidden);
  await expect(
    uploadAttachment(f.db, s.owner, target, "essai.pdf", request(), storage),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
});
it("allows public PDFs and protects them from strangers and history deletion", async () => {
  const s = await setup(),
    file = await uploadAttachment(
      f.db,
      s.owner,
      { kind: "ticket", parentId: s.ticket.id },
      "public.pdf",
      request(),
      storage,
    );
  const row = await readAttachment(f.db, s.it, file.id);
  const headers = fileHeaders(row);
  expect(headers.get("Content-Type")).toBe("application/pdf");
  expect(headers.get("Cache-Control")).toContain("no-store");
  const stranger = await ticketIdentity(
    f,
    "EMPLOYEE",
    (await ticketEmployee(f)).id,
  );
  await expect(readAttachment(f.db, stranger, file.id)).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  await expect(
    deleteAttachment(f.db, s.it, file.id, storage),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
});
it("does not allow adding files to someone else's comment", async () => {
  const s = await setup(),
    comment = await addTicketComment(f.db, s.owner, s.ticket.id, {
      body: "Commentaire public",
    });
  await expect(
    uploadAttachment(
      f.db,
      s.it,
      { kind: "ticketComment", parentId: comment.id },
      "file.pdf",
      request(),
      storage,
    ),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
});
it("rechecks closure after S3 put and cleans up the unpublished object", async () => {
  const s = await setup();
  storage.beforePut = async () => {
    const row = await ticketDetail(f.db, s.it, s.ticket.id);
    await transitionTicket(f.db, s.it, s.ticket.id, {
      action: "resolve",
      updatedAt: row.updatedAt,
      body: "Solution",
    });
    const resolved = await ticketDetail(f.db, s.owner, s.ticket.id);
    await transitionTicket(f.db, s.owner, s.ticket.id, {
      action: "confirm",
      updatedAt: resolved.updatedAt,
    });
  };
  await expect(
    uploadAttachment(
      f.db,
      s.owner,
      { kind: "ticket", parentId: s.ticket.id },
      "late.pdf",
      request(),
      storage,
    ),
  ).rejects.toMatchObject({ code: "TICKET_CLOSED" });
  expect(storage.objects.size).toBe(0);
  expect(
    await f.db.attachment.count({ where: { ticketId: s.ticket.id } }),
  ).toBe(0);
});
it("shares the file-count quota between ticket and comments under concurrent uploads", async () => {
  const s = await setup(),
    comment = await addTicketComment(f.db, s.it, s.ticket.id, {
      body: "Note",
      isInternal: true,
    });
  for (let i = 0; i < 19; i++)
    await f.db.attachment.create({
      data: {
        ticketId: s.ticket.id,
        fileName: "fixture.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1,
        sha256: "a".repeat(64),
        storageKey: randomUUID(),
      },
    });
  const results = await Promise.allSettled([
    uploadAttachment(
      f.db,
      s.owner,
      { kind: "ticket", parentId: s.ticket.id },
      "one.pdf",
      request(),
      storage,
    ),
    uploadAttachment(
      f.db,
      s.it,
      { kind: "ticketComment", parentId: comment.id },
      "two.pdf",
      request(),
      storage,
    ),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(
    results.filter((r) => r.status === "rejected").map((r) => r.reason.code),
  ).toEqual(["TICKET_ATTACHMENT_LIMIT"]);
  expect(storage.objects.size).toBe(1);
});
it("enforces the aggregate byte quota, including internal files", async () => {
  const s = await setup(),
    comment = await addTicketComment(f.db, s.it, s.ticket.id, {
      body: "Note",
      isInternal: true,
    });
  for (let i = 0; i < 10; i++)
    await f.db.attachment.create({
      data: {
        ticketCommentId: comment.id,
        fileName: "fixture.pdf",
        mimeType: "application/pdf",
        sizeBytes: 10_000_000,
        sha256: "a".repeat(64),
        storageKey: randomUUID(),
      },
    });
  await expect(
    uploadAttachment(
      f.db,
      s.owner,
      { kind: "ticket", parentId: s.ticket.id },
      "one.pdf",
      request(),
      storage,
    ),
  ).rejects.toMatchObject({ code: "TICKET_ATTACHMENT_LIMIT" });
  expect(storage.objects.size).toBe(0);
});
it("strips location metadata from comment images through the existing pipeline", async () => {
  const s = await setup(),
    comment = await addTicketComment(f.db, s.owner, s.ticket.id, {
      body: "Photo",
    });
  const source = await sharp({
    create: { width: 80, height: 60, channels: 3, background: "#456789" },
  })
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
    s.owner,
    { kind: "ticketComment", parentId: comment.id },
    "photo.jpg",
    request(source),
    storage,
  );
  const row = await readAttachment(f.db, s.owner, file.id);
  expect(
    (await sharp(storage.objects.get(row.storageKey)!).metadata()).exif,
  ).toBeUndefined();
  expect(row.ticketId).toBeNull();
});
