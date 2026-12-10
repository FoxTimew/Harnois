import { beforeEach, afterEach, it, expect, vi } from "vitest";
import {
  mkdtemp,
  mkdir,
  writeFile,
  rm,
  readFile,
  readdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { authFixture, type AuthFixture } from "../fixtures/auth";
import { privacyFixture } from "../fixtures/privacy";
import { ticketIdentity } from "../fixtures/tickets";
import { getServerEnv } from "@/server/env";
import {
  previewErasure,
  confirmErasure,
} from "@/server/services/privacy-erasure";
import { runErasureBatch } from "@/server/privacy/erasure-runner";
import { verifiedLedger } from "@/server/privacy/ledger";
import { replayErasures } from "@/server/privacy/replay";
import { runScheduledBatch } from "@/server/scheduler/runner";
import { can } from "@/server/auth/permissions";
import { collectErasureScope } from "@/server/privacy/erasure-scope";
import { globalSearch } from "@/server/services/global-search";
import { mutateUser, userDetail } from "@/server/services/users";
import { ticketDetail } from "@/server/services/tickets";
import { employeeDetail, listEmployees } from "@/server/services/employees";
import { createInvitation } from "@/server/services/invitations";
import { requireUser } from "@/server/auth/require-user";
import type { Storage } from "@/server/storage";
let f: AuthFixture,
  folder: string,
  previous: Partial<ReturnType<typeof getServerEnv>>;
beforeEach(async () => {
  f = authFixture();
  folder = await mkdtemp(join(tmpdir(), "harnois-erasure-"));
  await mkdir(join(folder, "primary"), { mode: 0o700 });
  await mkdir(join(folder, "mirror"), { mode: 0o700 });
  await writeFile(join(folder, "key"), "ab".repeat(32), { mode: 0o600 });
  const env = getServerEnv();
  previous = {
    PRIVACY_LEDGER_DIR: env.PRIVACY_LEDGER_DIR,
    PRIVACY_LEDGER_MIRROR_DIR: env.PRIVACY_LEDGER_MIRROR_DIR,
    PRIVACY_LEDGER_KEY_PATH: env.PRIVACY_LEDGER_KEY_PATH,
  };
  Object.assign(env, {
    PRIVACY_LEDGER_DIR: join(folder, "primary"),
    PRIVACY_LEDGER_MIRROR_DIR: join(folder, "mirror"),
    PRIVACY_LEDGER_KEY_PATH: join(folder, "key"),
  });
});
afterEach(async () => {
  Object.assign(getServerEnv(), previous);
  await f.cleanup();
  await rm(folder, { recursive: true, force: true });
});
async function subject() {
  const s = await privacyFixture(f);
  await f.db.employee.update({
    where: { id: s.employee.id },
    data: {
      status: "LEFT",
      endDate: new Date("2023-01-01"),
      firstName: "Camille",
      lastName: "Effacement",
    },
  });
  await f.db.license.updateMany({
    where: { employeeId: s.employee.id },
    data: { revokedAt: new Date() },
  });
  await f.db.accountAccess.updateMany({
    where: { employeeId: s.employee.id },
    data: { revokedAt: new Date() },
  });
  await f.db.ticket.updateMany({
    where: { requesterId: s.employee.id },
    data: { status: "CLOSED", closedAt: new Date() },
  });
  await f.db.retentionHold.updateMany({
    where: { employeeId: s.employee.id },
    data: { releasedAt: new Date() },
  });
  return s;
}
function storage() {
  return {
    put: vi.fn(),
    get: vi.fn(),
    delete: vi.fn().mockResolvedValue(undefined),
    exists: vi.fn().mockResolvedValue(false),
  } as Storage;
}
async function confirmed(s: Awaited<ReturnType<typeof subject>>) {
  const p = await previewErasure(f.db, s.actor, { employeeId: s.employee.id });
  expect(p.blockers).toEqual([]);
  return confirmErasure(f.db, s.actor, {
    employeeId: s.employee.id,
    proof: p.proof,
    confirmation: "EFFACER",
    reviewedElsewhere: true,
    reviewedSharedAccounts: true,
  });
}
async function finish(client = storage()) {
  for (let i = 0; i < 30; i++)
    if (!(await runErasureBatch(f.db, client))) return;
  throw Error("Erasure did not finish");
}
it("erases every identifying domain, keeps business facts and restricts the archive", async () => {
  const s = await subject(),
    invoice = await f.db.invoice.findMany(),
    assignment = await f.db.equipmentAssignment.findUniqueOrThrow({
      where: { id: s.assignment.id },
    });
  const op = await confirmed(s);
  expect(
    (await globalSearch(f.db, s.actor, { q: "effacement" })).results.some(
      (r) => r.id === s.employee.id,
    ),
  ).toBe(false);
  await expect(
    userDetail(f.db, s.actor, s.subject.userId),
  ).rejects.toMatchObject({ code: "PRIVACY_ARCHIVED" });
  await expect(
    mutateUser(f.db, s.actor, {
      operation: "active",
      userId: s.subject.userId,
      isActive: true,
    }),
  ).rejects.toMatchObject({ code: "PRIVACY_ARCHIVED" });
  await expect(
    employeeDetail(f.db, s.actor, s.employee.id),
  ).rejects.toMatchObject({ code: "PRIVACY_ARCHIVED" });
  await expect(ticketDetail(f.db, s.actor, s.ticket.id)).rejects.toMatchObject({
    code: "PRIVACY_ARCHIVED",
  });
  await expect(
    requireUser({
      db: f.db,
      headers: new Headers(),
      readSession: async () => ({
        user: { id: s.subject.userId },
        session: {
          id: s.subject.sessionId,
          createdAt: new Date(),
          expiresAt: new Date(Date.now() + 60000),
        },
      }),
    }),
  ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  const client = storage();
  await finish(client);
  expect(
    (await f.db.privacyOperation.findUniqueOrThrow({ where: { id: op.id } }))
      .status,
  ).toBe("COMPLETE");
  const employee = await f.db.employee.findUniqueOrThrow({
    where: { id: s.employee.id },
  });
  expect(employee).toMatchObject({
    privacyState: "ERASED",
    firstName: "Dossier",
    phone: null,
    searchText: "",
  });
  expect(employee.email).not.toBe(s.employee.email);
  expect(
    await f.db.account.count({ where: { userId: s.subject.userId } }),
  ).toBe(0);
  expect(
    await f.db.totpFactor.count({ where: { userId: s.subject.userId } }),
  ).toBe(0);
  expect(
    await f.db.verification.count({
      where: { value: "PRIVATE_VERIFICATION_VALUE" },
    }),
  ).toBe(0);
  expect(
    await f.db.attachment.findUnique({ where: { id: s.file.id } }),
  ).toBeNull();
  expect(client.delete).toHaveBeenCalled();
  expect(client.exists).toHaveBeenCalled();
  expect(await f.db.invoice.findMany()).toEqual(invoice);
  const after = await f.db.equipmentAssignment.findUniqueOrThrow({
    where: { id: assignment.id },
  });
  expect(after).toEqual({ ...assignment, notes: null, returnNotes: null });
  expect(
    (await listEmployees(f.db, s.actor, {})).rows.some(
      (e) => e.id === s.employee.id,
    ),
  ).toBe(false);
  await expect(
    createInvitation(
      f.db,
      s.actor.userId,
      {
        email: "new@example.invalid",
        role: "EMPLOYEE",
        employeeId: s.employee.id,
      },
      s.actor.sessionId,
    ),
  ).rejects.toMatchObject({ code: "PRIVACY_ARCHIVED" });
  const ledger = await verifiedLedger();
  expect(ledger.records).toHaveLength(1);
  const body = JSON.stringify(ledger.records);
  for (const text of [
    s.employee.email,
    "Camille",
    "PRIVATE_PASSWORD_HASH",
    "PRIVATE_TOTP",
  ])
    expect(body).not.toContain(text);
});
it.each(["IT_MANAGER", "TECHNICIAN", "EMPLOYEE"] as const)(
  "refuses %s even with recent proof",
  async (role) => {
    const s = await subject(),
      actor = await ticketIdentity(f, role);
    await expect(
      previewErasure(f.db, actor, { employeeId: s.employee.id }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  },
);
it("refuses stale previews and an expired recent proof", async () => {
  const s = await subject(),
    p = await previewErasure(f.db, s.actor, { employeeId: s.employee.id });
  const input = {
    employeeId: s.employee.id,
    proof: p.proof,
    confirmation: "EFFACER",
    reviewedElsewhere: true,
    reviewedSharedAccounts: true,
  };
  await f.db.employee.update({
    where: { id: s.employee.id },
    data: { phone: "+33600000000" },
  });
  await expect(confirmErasure(f.db, s.actor, input)).rejects.toMatchObject({
    code: "PRIVACY_STALE",
  });
  await f.db.session.update({
    where: { id: s.actor.sessionId },
    data: { mfaVerifiedAt: new Date(0) },
  });
  await expect(
    previewErasure(f.db, s.actor, { employeeId: s.employee.id }),
  ).rejects.toMatchObject({ code: "REAUTHENTICATION_REQUIRED" });
});
it("reports all resource and delivery blockers without erasing", async () => {
  const s = await subject();
  await f.db.employee.update({
    where: { id: s.employee.id },
    data: { endDate: new Date() },
  });
  await f.db.equipmentAssignment.updateMany({
    where: { equipmentId: s.equipment.id },
    data: { returnedAt: new Date() },
  });
  await f.db.equipmentAssignment.update({
    where: { id: s.assignment.id },
    data: { returnedAt: null },
  });
  await f.db.license.updateMany({
    where: { employeeId: s.employee.id },
    data: { revokedAt: null },
  });
  await f.db.accountAccess.updateMany({
    where: { employeeId: s.employee.id },
    data: { revokedAt: null },
  });
  await f.db.ticket.update({
    where: { id: s.ticket.id },
    data: { status: "OPEN" },
  });
  await f.db.checklist.update({
    where: { id: s.checklist.id },
    data: { status: "IN_PROGRESS" },
  });
  await f.db.notification.update({
    where: { id: s.notification.id },
    data: { status: "UNCERTAIN" },
  });
  const p = await previewErasure(f.db, s.actor, { employeeId: s.employee.id });
  expect(p.blockers.length).toBeGreaterThanOrEqual(7);
  await expect(
    confirmErasure(f.db, s.actor, {
      employeeId: s.employee.id,
      proof: p.proof,
      confirmation: "EFFACER",
      reviewedElsewhere: true,
      reviewedSharedAccounts: true,
    }),
  ).rejects.toMatchObject({ code: "PRIVACY_ERASURE_BLOCKED" });
});
it("waits for verified S3 deletion, survives interruption and resumes idempotently", async () => {
  const s = await subject(),
    op = await confirmed(s),
    client = storage();
  await runErasureBatch(f.db, client); // durable ledger, no identifying values removed yet
  expect(
    (await f.db.employee.findUniqueOrThrow({ where: { id: s.employee.id } }))
      .firstName,
  ).toBe("Camille");
  vi.mocked(client.exists).mockResolvedValue(true);
  await expect(finish(client)).rejects.toMatchObject({
    code: "PRIVACY_STORAGE_PENDING",
  });
  expect(
    (await f.db.privacyOperation.findUniqueOrThrow({ where: { id: op.id } }))
      .status,
  ).toBe("WAITING_STORAGE");
  vi.mocked(client.exists).mockResolvedValue(false);
  await finish(client);
  await finish(client);
  expect(
    await f.db.auditLog.count({
      where: { action: "PRIVACY_ERASURE_COMPLETED", entityId: op.id },
    }),
  ).toBe(1);
});
it("does not scrub anything when the independent ledger mirror is unavailable", async () => {
  const s = await subject();
  await confirmed(s);
  await rm(join(folder, "mirror"), { recursive: true });
  await expect(runErasureBatch(f.db, storage())).rejects.toThrow();
  expect(
    (await f.db.employee.findUniqueOrThrow({ where: { id: s.employee.id } }))
      .firstName,
  ).toBe("Camille");
});
it("rejects an altered ledger, unknown key and a missing record", async () => {
  const s = await subject();
  await confirmed(s);
  await runErasureBatch(f.db, storage());
  const file = join(
    folder,
    "primary",
    (await readdir(join(folder, "primary"))).find((n) => /^0.*json$/.test(n))!,
  );
  const original = await readFile(file, "utf8");
  await writeFile(file, original.replace('"version":1', '"version":2'));
  await expect(verifiedLedger()).rejects.toThrow();
  await writeFile(file, original);
  await writeFile(join(folder, "key"), "cd".repeat(32));
  await expect(verifiedLedger()).rejects.toThrow();
  await writeFile(join(folder, "key"), "ab".repeat(32));
  await rm(file);
  await expect(verifiedLedger()).rejects.toThrow();
});

it("serializes two confirmations and two workers without duplicate ledger entries", async () => {
  const s = await subject(),
    p = await previewErasure(f.db, s.actor, { employeeId: s.employee.id });
  const input = {
    employeeId: s.employee.id,
    proof: p.proof,
    confirmation: "EFFACER",
    reviewedElsewhere: true,
    reviewedSharedAccounts: true,
  };
  const outcomes = await Promise.allSettled([
    confirmErasure(f.db, s.actor, input),
    confirmErasure(f.db, s.actor, input),
  ]);
  expect(outcomes.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  await Promise.all([
    runErasureBatch(f.db, storage()),
    runErasureBatch(f.db, storage()),
  ]);
  await finish();
  expect((await verifiedLedger()).records).toHaveLength(1);
});
it("preserves shared accounts and removes authored comments in other dossiers", async () => {
  const s = await subject();
  const account = await f.db.softwareAccount.findFirstOrThrow({
    where: { accesses: { some: { employeeId: s.employee.id } } },
  });
  await f.db.softwareAccount.update({
    where: { id: account.id },
    data: { isShared: true, identifier: "generic-team-account" },
  });
  const c = await f.db.ticketComment.create({
    data: {
      ticketId: s.unrelated.id,
      authorId: s.subject.userId,
      body: "Camille authored personally identifiable content",
    },
  });
  await confirmed(s);
  await finish();
  expect(
    (
      await f.db.softwareAccount.findUniqueOrThrow({
        where: { id: account.id },
      })
    ).identifier,
  ).toBe("generic-team-account");
  expect(
    (await f.db.ticketComment.findUniqueOrThrow({ where: { id: c.id } })).body,
  ).not.toContain("Camille");
  expect(
    (await f.db.ticket.findUniqueOrThrow({ where: { id: s.unrelated.id } }))
      .title,
  ).not.toBe("Dossier effacé");
});
it("replays a later erasure on an older database view, including rows missing from the original ledger", async () => {
  const s = await subject(),
    before = await f.db.employee.findUniqueOrThrow({
      where: { id: s.employee.id },
    });
  await confirmed(s);
  await finish();
  const ledger = await verifiedLedger();
  await f.db.privacyOperationItem.deleteMany({
    where: { operation: { employeeId: s.employee.id } },
  });
  await f.db.privacyOperation.deleteMany({
    where: { employeeId: s.employee.id },
  });
  await f.db.employee.update({
    where: { id: s.employee.id },
    data: {
      firstName: before.firstName,
      lastName: before.lastName,
      email: before.email,
      privacyState: "NORMAL",
      erasedAt: null,
    },
  });
  await f.db.user.update({
    where: { id: s.subject.userId },
    data: {
      name: "Camille restored",
      email: before.email,
      isActive: true,
      erasedAt: null,
    },
  });
  const resurrected = await f.db.ticketComment.create({
    data: {
      ticketId: s.ticket.id,
      authorId: s.subject.userId,
      body: "Older row purged before the erasure confirmation",
    },
  });
  const empty = { version: 1, count: 0, digest: "0".repeat(64) };
  expect(
    (await replayErasures(f.db, ledger.head, empty, storage())).replayed,
  ).toBe(1);
  expect(
    (await f.db.employee.findUniqueOrThrow({ where: { id: s.employee.id } }))
      .privacyState,
  ).toBe("ERASED");
  expect(
    (
      await f.db.ticketComment.findUniqueOrThrow({
        where: { id: resurrected.id },
      })
    ).body,
  ).not.toContain("Older row");
  expect(
    (await replayErasures(f.db, ledger.head, empty, storage())).replayed,
  ).toBe(0);
  await expect(
    replayErasures(f.db, empty, empty, storage()),
  ).rejects.toMatchObject({ code: "PRIVACY_LEDGER_STALE" });
});
it("requires a fresh ADMIN proof and explicit confirmations for erasure and archive capabilities", async () => {
  for (const role of ["ADMIN", "IT_MANAGER", "TECHNICIAN", "EMPLOYEE"] as const)
    for (const action of ["privacy:erase", "privacy:archive"])
      expect(
        can({ id: "test", role, isActive: true, employeeId: null }, action, {
          type: "privacy",
        }),
      ).toBe(role === "ADMIN");
  const s = await subject(),
    p = await previewErasure(f.db, s.actor, { employeeId: s.employee.id });
  await expect(
    confirmErasure(f.db, s.actor, {
      employeeId: s.employee.id,
      proof: p.proof,
      confirmation: "EFFACER",
      reviewedElsewhere: false,
      reviewedSharedAccounts: true,
    }),
  ).rejects.toThrow();
});
it("uses inclusive civil-month eligibility around the Paris daylight-saving change", async () => {
  const s = await subject();
  const now = new Date("2026-10-25T01:30:00Z");
  await f.db.employee.update({
    where: { id: s.employee.id },
    data: { endDate: new Date("2024-10-25") },
  });
  const scope = () =>
    f.db.$transaction((tx) => collectErasureScope(tx, s.employee.id, now));
  expect((await scope()).blockers).toEqual([]);
  await f.db.employee.update({
    where: { id: s.employee.id },
    data: { endDate: new Date("2024-10-26") },
  });
  expect((await scope()).blockers).toContain(
    "Le départ doit dater d’au moins la durée de conservation configurée.",
  );
});
it("processes at most 100 records per durable batch and preserves chronology", async () => {
  const s = await subject();
  for (let i = 0; i < 205; i++)
    await f.db.ticketComment.create({
      data: { ticketId: s.ticket.id, body: `Personal fixture ${i}` },
    });
  const before = await f.db.ticketComment.findMany({
    where: { ticketId: s.ticket.id },
    select: { id: true, createdAt: true },
    orderBy: { id: "asc" },
  });
  const op = await confirmed(s);
  await runErasureBatch(f.db, storage());
  await runErasureBatch(f.db, storage());
  expect(
    await f.db.privacyOperationItem.count({
      where: { operationId: op.id, doneAt: { not: null } },
    }),
  ).toBe(100);
  await finish();
  expect(
    await f.db.ticketComment.findMany({
      where: { ticketId: s.ticket.id },
      select: { id: true, createdAt: true },
      orderBy: { id: "asc" },
    }),
  ).toEqual(before);
});
it("proposes age-eligible dossiers once per daily slot to ADMIN only", async () => {
  const s = await subject();
  const now = new Date("2030-06-05T08:00:00Z");
  const saved = await f.db.scheduledTask.findUnique({
    where: { key: "privacy-candidates" },
  });
  await f.db.scheduledTask.deleteMany({ where: { key: "privacy-candidates" } });
  try {
    await runScheduledBatch(f.db, "privacy-candidates", now);
    await runScheduledBatch(f.db, "privacy-candidates", now);
    const proposals = await f.db.notification.findMany({
      where: { userId: s.actor.userId, event: "PRIVACY_REVIEW" },
    });
    expect(proposals).toHaveLength(1);
    expect(proposals[0].body).not.toContain(s.employee.email);
    expect(
      await f.db.notification.count({
        where: { userId: s.subject.userId, event: "PRIVACY_REVIEW" },
      }),
    ).toBe(0);
  } finally {
    await f.db.scheduledTask.deleteMany({
      where: { key: "privacy-candidates" },
    });
    if (saved) await f.db.scheduledTask.create({ data: saved });
  }
});
