import { beforeEach, afterEach, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { authFixture, type AuthFixture } from "../fixtures/auth";
import { ticketEmployee, ticketIdentity } from "../fixtures/tickets";
import {
  privacyFixture,
  approvePrivacy,
  privacySecrets,
} from "../fixtures/privacy";
import {
  previewPrivacyExport,
  preparePrivacyDownload,
} from "@/server/services/privacy-export";
import {
  decideRetention,
  listRetention,
} from "@/server/services/privacy-retention";
import { purgeRetentionBatch, monthsBefore } from "@/server/privacy/retention";
import { renderPrivacyExport } from "@/server/pdf/privacy";
import { requireUser } from "@/server/auth/require-user";
import { runScheduledBatch } from "@/server/scheduler/runner";
let f: AuthFixture;
beforeEach(() => {
  f = authFixture();
});
afterEach(async () => {
  await f.cleanup();
});

it("exports every own domain, minimizes third parties and renders a PDF from the same projection", async () => {
  const s = await privacyFixture(f);
  const preview = await previewPrivacyExport(f.db, s.actor, {
    employeeId: s.employee.id,
  });
  const input = { ...approvePrivacy(preview), format: "json" };
  const { projection } = await preparePrivacyDownload(f.db, s.actor, input);
  for (const key of [
    "employee",
    "user",
    "authentication",
    "sessions",
    "factors",
    "invitations",
    "temporary",
    "retention",
    "assignments",
    "licenses",
    "accesses",
    "tickets",
    "comments",
    "ticketEvents",
    "checklists",
    "checklistItems",
    "checklistEvents",
    "notifications",
    "preferences",
    "files",
    "audit",
  ])
    expect(
      projection.sections.find((v) => v.key === key)?.records.length,
      key,
    ).toBeGreaterThan(0);
  const json = JSON.stringify(projection);
  for (const forbidden of [
    ...privacySecrets,
    "THIRD_PARTY_NAME",
    "OTHER_HOLDER_PRIVATE",
    "OTHER_ACCESS_PRIVATE",
    "OTHER_TICKET_PRIVATE",
    "PRIVATE_VAULT",
    "PRIVATE_PAYLOAD",
    s.other.email,
    s.other.id,
  ])
    expect(json).not.toContain(forbidden);
  expect(json).toContain("192.0.2.10");
  expect(json).toContain("Information concernant la personne uniquement.");
  const pdf = await renderPrivacyExport(projection);
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  const audits = await f.db.auditLog.findMany({
    where: { entityId: s.employee.id, action: { startsWith: "PRIVACY_" } },
  });
  expect(audits).toHaveLength(2);
  expect(
    audits.find((a) => a.action === "PRIVACY_EXPORTED")?.changes,
  ).toMatchObject({ format: "json", exclusionCount: 3 });
  expect(JSON.stringify(audits)).not.toContain(s.employee.email);
  expect(JSON.stringify(audits)).not.toContain("Information concernant");
});
it("never truncates the second database page", async () => {
  const employee = await ticketEmployee(f),
    actor = await ticketIdentity(f);
  const ticket = await f.db.ticket.create({
    data: {
      requesterId: employee.id,
      title: "Pagination",
      description: "Fixture",
      searchText: "pagination",
      cycleStartedAt: new Date(),
    },
  });
  for (let i = 0; i < 205; i++)
    await f.db.ticketComment.create({
      data: { ticketId: ticket.id, body: `Commentaire ${i}` },
    });
  const preview = await previewPrivacyExport(f.db, actor, {
    employeeId: employee.id,
  });
  expect(
    preview.sections.find((v) => v.key === "comments")?.records,
  ).toHaveLength(205);
});
it.each(["IT_MANAGER", "TECHNICIAN", "EMPLOYEE"] as const)(
  "refuses export and retention services to %s",
  async (role) => {
    const employee = await ticketEmployee(f),
      actor = await ticketIdentity(f, role, employee.id);
    await expect(
      previewPrivacyExport(f.db, actor, { employeeId: employee.id }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(listRetention(f.db, actor)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      decideRetention(f.db, actor, {
        scope: "AUDIT",
        decision: "RETAIN",
        reason: "Conservation justifiée pour contrôle",
        reviewDate: new Date(Date.now() + 86400000 * 30)
          .toISOString()
          .slice(0, 10),
        confirmed: true,
      }),
    ).rejects.toMatchObject({ status: 403 });
  },
);
it.each(["expired", "incomplete", "inactive", "revoked"])(
  "rechecks the authoritative guard on preview and download: %s",
  async (state) => {
    const employee = await ticketEmployee(f),
      actor = await ticketIdentity(f);
    const preview = await previewPrivacyExport(f.db, actor, {
      employeeId: employee.id,
    });
    if (state === "expired")
      await f.db.session.update({
        where: { id: actor.sessionId },
        data: { mfaVerifiedAt: new Date(Date.now() - 600000) },
      });
    if (state === "incomplete")
      await f.db.session.update({
        where: { id: actor.sessionId },
        data: { mfaVerifiedAt: null },
      });
    if (state === "inactive")
      await f.db.user.update({
        where: { id: actor.userId },
        data: { isActive: false },
      });
    if (state === "revoked")
      await f.db.session.delete({ where: { id: actor.sessionId } });
    await expect(
      previewPrivacyExport(f.db, actor, { employeeId: employee.id }),
    ).rejects.toThrow();
    await expect(
      preparePrivacyDownload(f.db, actor, {
        ...approvePrivacy(preview),
        format: "json",
      }),
    ).rejects.toThrow();
    await expect(
      decideRetention(f.db, actor, {
        scope: "AUDIT",
        decision: "RETAIN",
        reason: "Conservation justifiée pour contrôle",
        reviewDate: new Date(Date.now() + 86400000 * 30)
          .toISOString()
          .slice(0, 10),
        confirmed: true,
      }),
    ).rejects.toThrow();
  },
);
it("rejects anonymous access with the real central guard", async () => {
  await expect(
    requireUser({
      db: f.db,
      headers: new Headers(),
      permission: { action: "privacy:export", resource: { type: "privacy" } },
      fresh: true,
      readSession: async () => null,
    }),
  ).rejects.toMatchObject({ status: 401 });
});
it("refuses an oversized source before collecting all pages instead of returning a partial export", async () => {
  const employee = await ticketEmployee(f),
    actor = await ticketIdentity(f);
  const ticket = await f.db.ticket.create({
    data: {
      requesterId: employee.id,
      title: "Export volumineux fictif",
      description: "Fixture",
      searchText: "fixture",
      cycleStartedAt: new Date(),
    },
  });
  for (let i = 0; i < 125; i++)
    await f.db.ticketComment.create({
      data: {
        ticketId: ticket.id,
        body: "x".repeat(100000),
      },
    });
  await expect(
    previewPrivacyExport(f.db, actor, { employeeId: employee.id }),
  ).rejects.toMatchObject({ code: "PRIVACY_EXPORT_TOO_LARGE", status: 413 });
});

it("keeps scheduler purges outside a concurrent retention decision gate", async () => {
  let release!: () => void, ready!: () => void;
  const opened = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const transaction = f.db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('harnois:scheduler',0))`;
    ready();
    await held;
  });
  await opened;
  try {
    expect(await runScheduledBatch(f.db, "purge-audit")).toBe(false);
    expect(await runScheduledBatch(f.db, "purge-notifications")).toBe(false);
  } finally {
    release();
    await transaction;
  }
});
it("rejects changed content, incomplete review and an unrelated or excluded file", async () => {
  const s = await privacyFixture(f),
    p = await previewPrivacyExport(f.db, s.actor, {
      employeeId: s.employee.id,
    });
  const input = approvePrivacy(p);
  await expect(
    preparePrivacyDownload(f.db, s.actor, {
      ...input,
      reviews: [],
      format: "json",
    }),
  ).rejects.toMatchObject({ code: "PRIVACY_REVIEW_REQUIRED" });
  await expect(
    preparePrivacyDownload(f.db, s.actor, {
      ...input,
      format: "attachment",
      attachmentId: randomUUID(),
    }),
  ).rejects.toMatchObject({ status: 403 });
  input.reviews.find((r) => r.key === `files/${s.file.id}/copy`)!.decision =
    "exclude";
  input.reviews.find((r) => r.key === `files/${s.file.id}/copy`)!.reason =
    "third-party";
  await expect(
    preparePrivacyDownload(f.db, s.actor, {
      ...input,
      format: "attachment",
      attachmentId: s.file.id,
    }),
  ).rejects.toMatchObject({ status: 403 });
  await f.db.ticketComment.update({
    where: { id: s.internal.id },
    data: { body: "Modification concurrente" },
  });
  await expect(
    preparePrivacyDownload(f.db, s.actor, { ...input, format: "json" }),
  ).rejects.toMatchObject({ code: "PRIVACY_STALE" });
});
it("records explicit annual archive review without erasing histories", async () => {
  const employee = await ticketEmployee(f),
    actor = await ticketIdentity(f);
  await f.db.employee.update({
    where: { id: employee.id },
    data: { status: "LEFT", endDate: new Date("2023-01-01") },
  });
  const now = new Date("2026-12-10T12:00:00Z");
  const data = {
    employeeId: employee.id,
    scope: "BUSINESS_ARCHIVE",
    decision: "RETAIN",
    reason: "Obligation documentée de conservation du dossier",
    reviewDate: "2027-12-10",
    confirmed: true,
  };
  await decideRetention(f.db, actor, data, now);
  const row = (await listRetention(f.db, actor, 1, now)).employees.find(
    (e) => e.id === employee.id,
  )!;
  expect(row.reviewRequired).toBe(false);
  expect(
    (
      await listRetention(f.db, actor, 1, new Date("2027-12-10T12:00:00Z"))
    ).employees.find((e) => e.id === employee.id)!.reviewRequired,
  ).toBe(true);
  await decideRetention(
    f.db,
    actor,
    { ...data, decision: "REFER_FOR_ERASURE" },
    now,
  );
  expect(
    await f.db.retentionHold.count({ where: { employeeId: employee.id } }),
  ).toBe(2);
  expect(
    (await f.db.employee.findUniqueOrThrow({ where: { id: employee.id } }))
      .email,
  ).toBe(employee.email);
  await expect(
    decideRetention(f.db, actor, { ...data, reviewDate: "2030-01-01" }, now),
  ).rejects.toThrow("INVALID_REVIEW_DATE");
});
it("purges expired audit in bounded batches but respects a global retention hold", async () => {
  const actor = await ticketIdentity(f),
    now = new Date();
  const old = await f.db.auditLog.create({
    data: {
      entityType: "Employee",
      entityId: randomUUID(),
      action: "TEST",
      createdAt: new Date(+monthsBefore(now, 12) - 1),
    },
  });
  const edge = await f.db.auditLog.create({
    data: {
      entityType: "Employee",
      entityId: randomUUID(),
      action: "TEST",
      createdAt: monthsBefore(now, 12),
    },
  });
  const date = new Date(+now + 30 * 86400000).toISOString().slice(0, 10);
  const input = {
    scope: "AUDIT",
    decision: "RETAIN",
    reason: "Conservation justifiée pour contrôle en cours",
    reviewDate: date,
    confirmed: true,
  };
  await decideRetention(f.db, actor, input);
  await f.db.$transaction((tx) => purgeRetentionBatch(tx, "audit", now));
  expect(await f.db.auditLog.count({ where: { id: old.id } })).toBe(1);
  await decideRetention(f.db, actor, { ...input, decision: "RELEASE" });
  await f.db.$transaction((tx) => purgeRetentionBatch(tx, "audit", now));
  expect(await f.db.auditLog.count({ where: { id: old.id } })).toBe(0);
  expect(await f.db.auditLog.count({ where: { id: edge.id } })).toBe(1);
});
it("purges terminal and old unread notifications, never failures or uncertain sends; preserves dedupe", async () => {
  const now = new Date(),
    old = new Date(+monthsBefore(now, 12) - 86400000);
  const sent = new Date(+now - 100 * 86400000),
    kept: string[] = [],
    removed: string[] = [];
  for (const status of [
    "SENT",
    "CANCELLED",
    "FAILED",
    "UNCERTAIN",
    "PROCESSING",
    "PENDING",
  ] as const) {
    const r = await f.db.notification.create({
      data: {
        channel: "IN_APP",
        status,
        body: "Fixture",
        createdAt: old,
        completedAt: sent,
        dedupeKey: randomUUID(),
      },
    });
    (status === "SENT" || status === "CANCELLED" ? removed : kept).push(r.id);
    await f.db.notificationDedupe.createMany({ data: [{ key: r.dedupeKey }] });
  }
  await f.db.$transaction((tx) =>
    purgeRetentionBatch(tx, "notifications", now),
  );
  expect(
    await f.db.notification.count({ where: { id: { in: removed } } }),
  ).toBe(0);
  expect(await f.db.notification.count({ where: { id: { in: kept } } })).toBe(
    4,
  );
  expect(await f.db.notificationDedupe.count()).toBeGreaterThanOrEqual(6);
});
