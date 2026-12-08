import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { randomUUID, randomInt } from "node:crypto";
import { authFixture, type AuthFixture } from "../fixtures/auth";
import { checklistIdentity, checklistFixture } from "../fixtures/checklists";
import { enqueue } from "@/server/notifications/enqueue";
import {
  claimNotification,
  dispatchNotification,
  recoverAbandoned,
} from "@/server/notifications/dispatch";
import {
  DeliveryError,
  type Transports,
} from "@/server/notifications/transports";
import {
  retryNotifications,
  notificationPreferences,
  saveNotificationPreferences,
  notificationList,
} from "@/server/services/notifications";
import { runScheduledBatch } from "@/server/scheduler/runner";
import { runTaskBatch } from "@/server/scheduler/tasks";
import { cleanupStorageRow } from "@/server/storage/cleanup";
import { createInvitation } from "@/server/services/invitations";
import { executeChecklistAction } from "@/server/checklists/actions";
import { createTicket, changeTicketPriority } from "@/server/services/tickets";
import { ticketEmployee, ticketFields } from "../fixtures/tickets";
import type { Storage } from "@/server/storage";
import { effectiveSubscriptionStatus } from "@/lib/subscription-status";
import { getServerEnv } from "@/server/env";
let f: AuthFixture;
const tasks = new Set<string>();
beforeEach(() => {
  f = authFixture();
});
afterEach(async () => {
  for (const key of tasks)
    await f.db.scheduledTask.deleteMany({ where: { key } });
  tasks.clear();
  await f.cleanup();
});
const env = () => ({
  ...getServerEnv(),
  SMTP_HOST: "localhost",
  SMTP_PORT: 1025,
  SMTP_FROM: "fixture@example.invalid",
});
const transport = (): Transports => ({
  email: vi.fn(async () => undefined),
  sms: vi.fn(async () => undefined),
});
async function message(userId: string, key = randomUUID()) {
  return (await f.db.$transaction((tx) =>
    enqueue(
      tx,
      {
        key,
        userId,
        channel: "EMAIL",
        payload: { event: "FACTOR_ADDED", at: new Date().toISOString() },
      },
      env(),
    ),
  ))!;
}
async function claim(now = new Date()) {
  return (await claimNotification(f.db, randomUUID(), false, now))!;
}
it("two concurrent workers claim distinct messages and send each exactly once", async () => {
  const u = await f.user();
  await message(u.id);
  await message(u.id);
  const t = transport();
  const claimed = await Promise.all([claim(), claim()]);
  expect(new Set(claimed.map((r) => r.id)).size).toBe(2);
  await Promise.all(
    claimed.map((n) =>
      dispatchNotification(f.db, n, { env: env(), transport: t }),
    ),
  );
  expect(t.email).toHaveBeenCalledTimes(2);
  expect(await claimNotification(f.db, "third")).toBeNull();
});
it("commits no outbox or dedupe record on business rollback", async () => {
  const u = await f.user(),
    key = randomUUID();
  await expect(
    f.db.$transaction(async (tx) => {
      await enqueue(
        tx,
        {
          key,
          userId: u.id,
          channel: "IN_APP",
          payload: { event: "FACTOR_ADDED", at: new Date().toISOString() },
        },
        env(),
      );
      throw new Error("rollback");
    }),
  ).rejects.toThrow("rollback");
  expect(await f.db.notification.count({ where: { userId: u.id } })).toBe(0);
  expect(
    await f.db.$transaction((tx) =>
      enqueue(
        tx,
        {
          key,
          userId: u.id,
          channel: "IN_APP",
          payload: { event: "FACTOR_ADDED", at: new Date().toISOString() },
        },
        env(),
      ),
    ),
  ).not.toBeNull();
});
it("retries confirmed SMTP failures at 1 and 5 minutes, fails after three, then supports fresh ADMIN retry", async () => {
  const { user, actor } = await checklistIdentity(f);
  const row = await message(user.id);
  let now = new Date();
  const t = transport();
  t.email = vi.fn(async () => {
    throw new DeliveryError("SMTP_REJECTED");
  });
  for (let i = 1; i <= 3; i++) {
    await dispatchNotification(f.db, await claim(now), {
      env: env(),
      transport: t,
      now: () => now,
    });
    const n = await f.db.notification.findUniqueOrThrow({
      where: { id: row.id },
    });
    expect(n.attempts).toBe(i);
    if (i < 3) {
      expect(+n.scheduledAt - +now).toBe(i === 1 ? 60000 : 300000);
      now = n.scheduledAt;
    }
  }
  const failed = await f.db.notification.findUniqueOrThrow({
    where: { id: row.id },
  });
  expect(failed.status).toBe("FAILED");
  await retryNotifications(f.db, actor, {
    id: row.id,
    version: failed.updatedAt.toISOString(),
    confirm: true,
  });
  await dispatchNotification(f.db, await claim(new Date(+now + 1)), {
    env: env(),
    transport: transport(),
    now: () => new Date(+now + 1),
  });
  expect(
    (await f.db.notification.findUniqueOrThrow({ where: { id: row.id } }))
      .status,
  ).toBe("SENT");
});
it("ambiguous sends and abandoned reservations become UNCERTAIN without automatic retries", async () => {
  const user = await f.user();
  const first = await message(user.id);
  const t = transport();
  t.email = async () => {
    throw new DeliveryError("SMTP_UNCERTAIN", true);
  };
  await dispatchNotification(f.db, await claim(), { env: env(), transport: t });
  expect(
    (await f.db.notification.findUniqueOrThrow({ where: { id: first.id } }))
      .status,
  ).toBe("UNCERTAIN");
  const second = await message(user.id);
  await claim();
  await recoverAbandoned(f.db, new Date(Date.now() + 120001));
  expect(
    (await f.db.notification.findUniqueOrThrow({ where: { id: second.id } }))
      .status,
  ).toBe("UNCERTAIN");
  expect(
    await claimNotification(
      f.db,
      "again",
      false,
      new Date(Date.now() + 999999),
    ),
  ).toBeNull();
});
it("fails immediately without SMTP and consumes zero attempts", async () => {
  const user = await f.user();
  const n = await f.db.$transaction((tx) =>
    enqueue(
      tx,
      {
        key: randomUUID(),
        userId: user.id,
        channel: "EMAIL",
        payload: { event: "FACTOR_ADDED", at: new Date().toISOString() },
      },
      f.env,
    ),
  );
  expect(n).toMatchObject({
    status: "FAILED",
    error: "SMTP_NOT_CONFIGURED",
    attempts: 0,
  });
});
it("ticket created email defaults to HIGH/URGENT and preferences allow all or none", async () => {
  const user = await f.user("TECHNICIAN", false);
  const emit = (priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT") =>
    f.db.$transaction((tx) =>
      enqueue(
        tx,
        {
          key: randomUUID(),
          userId: user.id,
          channel: "EMAIL",
          payload: {
            event: "TICKET_CREATED",
            entityId: "ticket-fixture",
            priority,
            at: new Date().toISOString(),
          },
        },
        env(),
      ),
    );
  expect(await emit("LOW")).toBeNull();
  expect(await emit("MEDIUM")).toBeNull();
  expect(await emit("HIGH")).not.toBeNull();
  expect(await emit("URGENT")).not.toBeNull();
  await f.db.notificationSettings.create({
    data: { userId: user.id, ticketCreatedEmail: "ALL" },
  });
  expect(await emit("LOW")).not.toBeNull();
  await f.db.notificationSettings.update({
    where: { userId: user.id },
    data: { ticketCreatedEmail: "NONE" },
  });
  expect(await emit("URGENT")).toBeNull();
});
it("security is mandatory, self business messages are suppressed, SMS is absent without provider", async () => {
  const { actor, user } = await checklistIdentity(f, "EMPLOYEE"),
    prefs = await notificationPreferences(f.db, actor);
  expect(prefs.smsEnabled).toBe(false);
  expect(prefs.preferences.some((p) => p.channel === "SMS")).toBe(false);
  await expect(
    saveNotificationPreferences(f.db, actor, {
      ...prefs.settings,
      preferences: [{ event: "MFA_RESET", channel: "EMAIL", enabled: false }],
    }),
  ).rejects.toThrow();
  expect(
    await f.db.$transaction((tx) =>
      enqueue(
        tx,
        {
          key: randomUUID(),
          actorId: user.id,
          userId: user.id,
          channel: "IN_APP",
          payload: { event: "TICKET_COMMENTED", at: new Date().toISOString() },
        },
        env(),
      ),
    ),
  ).toBeNull();
  expect(
    await f.db.$transaction((tx) =>
      enqueue(
        tx,
        {
          key: randomUUID(),
          actorId: user.id,
          userId: user.id,
          channel: "IN_APP",
          payload: { event: "FACTOR_REMOVED", at: new Date().toISOString() },
        },
        env(),
      ),
    ),
  ).not.toBeNull();
});
it("a single scheduler claims a due slot and catches it up exactly once", async () => {
  tasks.add("expire-subscriptions");
  const now = new Date("2026-12-08T16:00:00Z");
  const results = await Promise.all([
    runScheduledBatch(f.db, "expire-subscriptions", now),
    runScheduledBatch(f.db, "expire-subscriptions", now),
  ]);
  expect(results.filter(Boolean)).toHaveLength(1);
  expect(await runScheduledBatch(f.db, "expire-subscriptions", now)).toBe(
    false,
  );
  expect(
    await f.db.scheduledTask.findUnique({
      where: { key: "expire-subscriptions" },
    }),
  ).toMatchObject({ status: "SUCCEEDED", slotKey: "2026-12-08" });
});
it("daily digest does not catch yesterday before 08:00, catches today at 17:00, and dedupes persistent alerts per day", async () => {
  tasks.add("daily-digest");
  const { user } = await checklistIdentity(f);
  const employee = await ticketEmployee(f);
  const category = await f.db.category.create({ data: { name: randomUUID() } });
  const equipment = await f.db.equipment.create({
    data: {
      name: "Fictif",
      assetTag: randomUUID(),
      inventoryNumber: randomInt(100000000, 2000000000),
      categoryId: category.id,
      searchText: "fictif",
    },
  });
  await f.db.equipmentAssignment.create({
    data: {
      equipmentId: equipment.id,
      employeeId: employee.id,
      conditionOut: "GOOD",
      kind: "LOAN",
      expectedReturnDate: new Date("2026-01-01"),
    },
  });
  expect(
    await runScheduledBatch(
      f.db,
      "daily-digest",
      new Date("2026-12-08T06:30:00Z"),
    ),
  ).toBe(false);
  await runScheduledBatch(
    f.db,
    "daily-digest",
    new Date("2026-12-08T16:00:00Z"),
  );
  expect(
    await f.db.notification.count({
      where: { userId: user.id, event: "DAILY_DIGEST" },
    }),
  ).toBe(2);
  expect(
    await runScheduledBatch(
      f.db,
      "daily-digest",
      new Date("2026-12-08T17:00:00Z"),
    ),
  ).toBe(false);
  expect(
    await runScheduledBatch(
      f.db,
      "daily-digest",
      new Date("2026-12-09T06:30:00Z"),
    ),
  ).toBe(false);
  await runScheduledBatch(
    f.db,
    "daily-digest",
    new Date("2026-12-09T07:01:00Z"),
  );
  expect(
    await f.db.notification.count({
      where: { userId: user.id, event: "DAILY_DIGEST" },
    }),
  ).toBe(4);
});
it("ticket persistence follows the same exact 168h boundary and emits an audited system event", async () => {
  const { actor } = await checklistIdentity(f),
    employee = await ticketEmployee(f);
  const ticket = await createTicket(f.db, actor, {
    ...ticketFields,
    requesterId: employee.id,
  });
  const now = new Date("2026-12-08T12:00:00Z");
  await f.db.ticket.update({
    where: { id: ticket.id },
    data: { status: "RESOLVED", resolvedAt: new Date(+now - 168 * 3600000) },
  });
  await f.db.$transaction((tx) => runTaskBatch(tx, "close-tickets", null, now));
  expect(
    await f.db.ticket.findUnique({ where: { id: ticket.id } }),
  ).toMatchObject({ status: "CLOSED", closedAt: now });
  expect(
    await f.db.ticketEvent.findFirst({
      where: { ticketId: ticket.id, type: "STATUS_CHANGED" },
    }),
  ).toMatchObject({ actorId: null, metadata: { reason: "AUTO_CLOSED" } });
});
it("revoked invitations are cancelled, secrets erased and no email sent", async () => {
  const { actor } = await checklistIdentity(f);
  const result = await createInvitation(
    f.db,
    actor.userId,
    { email: f.email(), role: "EMPLOYEE" },
    actor.sessionId,
  );
  await f.db.notification.updateMany({
    where: { entityId: result.invitation.id },
    data: { status: "PENDING" },
  });
  await f.db.invitation.update({
    where: { id: result.invitation.id },
    data: { revokedAt: new Date() },
  });
  const t = transport();
  const n = await claim();
  await dispatchNotification(f.db, n, { env: env(), transport: t });
  expect(t.email).not.toHaveBeenCalled();
  expect(
    await f.db.notificationSecret.count({ where: { notificationId: n.id } }),
  ).toBe(0);
});
it("checklist invitations remain pending until accepted by the worker", async () => {
  const s = await checklistFixture(f, {
    actions: ["INVITE_EMPLOYEE"],
    type: "ONBOARDING",
  });
  const item = await f.db.checklistItem.findFirstOrThrow({
    where: { checklistId: s.checklist.id },
  });
  await executeChecklistAction(f.db, s.actor, {
    id: item.id,
    version: 1,
    confirmed: true,
  });
  expect(
    (await f.db.checklistItem.findUniqueOrThrow({ where: { id: item.id } }))
      .isDone,
  ).toBe(false);
  await f.db.notification.updateMany({
    where: { event: "INVITATION", recipient: s.employee.email },
    data: { status: "PENDING" },
  });
  await dispatchNotification(f.db, await claim(), {
    env: env(),
    transport: transport(),
  });
  expect(
    (await f.db.checklistItem.findUniqueOrThrow({ where: { id: item.id } }))
      .isDone,
  ).toBe(true);
});
it("rejects an invitation when the worker encryption key differs from the application key", async () => {
  const { actor } = await checklistIdentity(f);
  const { invitation } = await createInvitation(
    f.db,
    actor.userId,
    { email: f.email(), role: "EMPLOYEE" },
    actor.sessionId,
  );
  await f.db.notification.updateMany({
    where: { entityId: invitation.id },
    data: { status: "PENDING" },
  });
  const workerEnv = env(),
    t = transport(),
    n = await claim();
  await dispatchNotification(f.db, n, {
    env: {
      ...workerEnv,
      ENCRYPTION_KEY: workerEnv.ENCRYPTION_KEY.replace(/^./, (c) =>
        c === "0" ? "1" : "0",
      ),
    },
    transport: t,
  });
  expect(t.email).not.toHaveBeenCalled();
  expect(
    await f.db.notification.findUniqueOrThrow({ where: { id: n.id } }),
  ).toMatchObject({ status: "FAILED", error: "INVALID_TEMPLATE", attempts: 0 });
});
it("denies history and retry to non ADMIN and never returns another recipient's notification", async () => {
  const a = await checklistIdentity(f, "EMPLOYEE"),
    b = await checklistIdentity(f, "EMPLOYEE");
  await f.db.$transaction((tx) =>
    enqueue(
      tx,
      {
        key: randomUUID(),
        userId: b.user.id,
        channel: "IN_APP",
        payload: { event: "FACTOR_ADDED", at: new Date().toISOString() },
      },
      env(),
    ),
  );
  expect((await notificationList(f.db, a.actor)).rows).toHaveLength(0);
  await expect(notificationList(f.db, a.actor, {}, true)).rejects.toMatchObject(
    { code: "FORBIDDEN" },
  );
  await expect(
    retryNotifications(f.db, a.actor, {
      smtpMissingBatch: true,
      confirm: true,
    }),
  ).rejects.toThrow();
});
it("storage cleanup skips live reservations and never deletes referenced objects", async () => {
  const category = await f.db.category.create({ data: { name: randomUUID() } }),
    equipment = await f.db.equipment.create({
      data: {
        categoryId: category.id,
        name: "Fictif",
        assetTag: randomUUID(),
        inventoryNumber: randomInt(100000000, 2000000000),
        searchText: "fictif",
      },
    });
  const key = randomUUID();
  await f.db.attachment.create({
    data: {
      equipmentId: equipment.id,
      fileName: "fixture.png",
      mimeType: "image/png",
      sizeBytes: 12,
      storageKey: key,
      sha256: "a".repeat(64),
    },
  });
  const row = await f.db.storageCleanup.create({
      data: { storageKey: key, notBefore: new Date(0) },
    }),
    live = await f.db.storageCleanup.create({
      data: {
        storageKey: randomUUID(),
        notBefore: new Date(Date.now() + 60000),
      },
    });
  const storage = {
    delete: vi.fn(async () => undefined),
  } as unknown as Storage;
  await f.db.$transaction((tx) => cleanupStorageRow(tx, row.id, storage));
  await f.db.$transaction((tx) => cleanupStorageRow(tx, live.id, storage));
  expect(storage.delete).not.toHaveBeenCalled();
});
it("persists only effective subscription expirations with a durable event", async () => {
  const software = await f.db.software.create({
    data: { name: "Logiciel fictif", searchText: "logiciel fictif" },
  });
  const plan = await f.db.softwarePlan.create({
    data: { softwareId: software.id, name: "Offre fictive" },
  });
  const now = new Date("2026-12-08T12:00:00Z");
  for (const [status, end] of [
    ["ACTIVE", "2026-12-07"],
    ["TRIAL", "2026-12-08"],
    ["CANCELLED", "2026-12-01"],
  ] as const) {
    const row = await f.db.subscription.create({
      data: {
        planId: plan.id,
        status,
        unitPrice: "10.00",
        startDate: new Date("2026-01-01"),
        endDate: new Date(end),
      },
    });
    await f.db.$transaction((tx) =>
      runTaskBatch(tx, "expire-subscriptions", null, now),
    );
    expect(
      (await f.db.subscription.findUniqueOrThrow({ where: { id: row.id } }))
        .status,
    ).toBe(effectiveSubscriptionStatus(row, "2026-12-08"));
    expect(
      await f.db.subscriptionEvent.count({ where: { subscriptionId: row.id } }),
    ).toBe(status === "ACTIVE" ? 1 : 0);
  }
});
it("purge keeps the compact dedupe ledger, unread rows, failed and uncertain messages", async () => {
  const user = await f.user(),
    key = randomUUID(),
    payload = { event: "FACTOR_ADDED" as const, at: new Date().toISOString() };
  const old = await f.db.$transaction((tx) =>
    enqueue(tx, { key, userId: user.id, channel: "IN_APP", payload }, env()),
  );
  await f.db.notification.update({
    where: { id: old!.id },
    data: { readAt: new Date("2020-01-01") },
  });
  const unread = await f.db.$transaction((tx) =>
    enqueue(
      tx,
      { key: randomUUID(), userId: user.id, channel: "IN_APP", payload },
      env(),
    ),
  );
  const failed = await message(user.id);
  await f.db.notification.update({
    where: { id: failed.id },
    data: { status: "UNCERTAIN", sentAt: new Date("2020-01-01") },
  });
  await f.db.$transaction((tx) =>
    runTaskBatch(tx, "purge-notifications", null, new Date()),
  );
  expect(
    await f.db.notification.findUnique({ where: { id: old!.id } }),
  ).toBeNull();
  expect(
    await f.db.notification.findUnique({ where: { id: unread!.id } }),
  ).not.toBeNull();
  expect(
    await f.db.notification.findUnique({ where: { id: failed.id } }),
  ).not.toBeNull();
  expect(
    await f.db.$transaction((tx) =>
      enqueue(tx, { key, userId: user.id, channel: "IN_APP", payload }, env()),
    ),
  ).toBeNull();
});
it("fresh ADMIN retries the missing-SMTP batch after configuration and expired invitations stay cancelled", async () => {
  const { actor } = await checklistIdentity(f);
  const first = await createInvitation(
    f.db,
    actor.userId,
    { email: f.email(), role: "EMPLOYEE" },
    actor.sessionId,
  );
  const second = await createInvitation(
    f.db,
    actor.userId,
    { email: f.email(), role: "EMPLOYEE" },
    actor.sessionId,
  );
  await f.db.invitation.update({
    where: { id: second.invitation.id },
    data: { expiresAt: new Date(0) },
  });
  await expect(
    retryNotifications(
      f.db,
      actor,
      { smtpMissingBatch: true, confirm: true },
      f.env,
    ),
  ).rejects.toMatchObject({ code: "SMTP_NOT_CONFIGURED" });
  expect(
    await retryNotifications(
      f.db,
      actor,
      { smtpMissingBatch: true, confirm: true },
      env(),
    ),
  ).toEqual({ count: 2 });
  const t = transport();
  for (let i = 0; i < 2; i++)
    await dispatchNotification(f.db, await claim(), {
      env: env(),
      transport: t,
    });
  expect(t.email).toHaveBeenCalledTimes(1);
  expect(
    await f.db.notification.findFirst({
      where: { entityId: first.invitation.id },
    }),
  ).toMatchObject({ status: "SENT", attempts: 1 });
  expect(
    await f.db.notification.findFirst({
      where: { entityId: second.invitation.id },
    }),
  ).toMatchObject({ status: "CANCELLED", attempts: 0 });
});
it("a stale MFA proof cannot retry an uncertain notification", async () => {
  const { actor, user } = await checklistIdentity(f),
    row = await message(user.id);
  await f.db.notification.update({
    where: { id: row.id },
    data: { status: "UNCERTAIN" },
  });
  await f.db.session.update({
    where: { id: actor.sessionId },
    data: { mfaVerifiedAt: new Date(Date.now() - 601000) },
  });
  const version = (
    await f.db.notification.findUniqueOrThrow({ where: { id: row.id } })
  ).updatedAt.toISOString();
  await expect(
    retryNotifications(f.db, actor, { id: row.id, version, confirm: true }),
  ).rejects.toThrow();
  expect(
    (await f.db.notification.findUniqueOrThrow({ where: { id: row.id } }))
      .status,
  ).toBe("UNCERTAIN");
});
it("normal work can claim ahead of a security backlog without starving", async () => {
  const user = await f.user("ADMIN", false);
  await message(user.id);
  const normal = await f.db.$transaction((tx) =>
    enqueue(
      tx,
      {
        key: randomUUID(),
        userId: user.id,
        channel: "EMAIL",
        payload: {
          event: "DAILY_DIGEST",
          at: new Date().toISOString(),
          counts: { full: 1 },
        },
      },
      env(),
    ),
  );
  expect((await claimNotification(f.db, "normal-turn", true))!.id).toBe(
    normal!.id,
  );
});
it("deferred messages recheck ticket-created email preferences", async () => {
  const { user } = await checklistIdentity(f, "TECHNICIAN");
  const e = await ticketEmployee(f);
  const ticket = await f.db.ticket.create({
    data: {
      requesterId: e.id,
      title: "Fictif",
      description: "Privé",
      searchText: "fictif",
      priority: "HIGH",
      cycleStartedAt: new Date(),
    },
  });
  await f.db.$transaction((tx) =>
    enqueue(
      tx,
      {
        key: randomUUID(),
        userId: user.id,
        channel: "EMAIL",
        payload: {
          event: "TICKET_CREATED",
          entityId: ticket.id,
          priority: "HIGH",
          at: new Date().toISOString(),
        },
      },
      env(),
    ),
  );
  await f.db.notificationSettings.create({
    data: { userId: user.id, ticketCreatedEmail: "NONE" },
  });
  const n = await claim(),
    t = transport();
  await dispatchNotification(f.db, n, { env: env(), transport: t });
  expect(t.email).not.toHaveBeenCalled();
  expect(
    await f.db.notification.findUnique({ where: { id: n.id } }),
  ).toMatchObject({ status: "CANCELLED", attempts: 0 });
});
it("an obsolete urgent SMS is cancelled after quiet hours", async () => {
  const { user } = await checklistIdentity(f, "TECHNICIAN");
  const employee = await ticketEmployee(f);
  await f.db.employee.update({
    where: { id: employee.id },
    data: { phone: "+33612345678" },
  });
  await f.db.user.update({
    where: { id: user.id },
    data: { employeeId: employee.id },
  });
  const ticket = await f.db.ticket.create({
    data: {
      requesterId: employee.id,
      assigneeId: user.id,
      title: "Fictif",
      description: "Privé",
      searchText: "fictif",
      priority: "URGENT",
      cycleStartedAt: new Date(),
    },
  });
  const settings = {
      ...env(),
      SMS_PROVIDER: "brevo" as const,
      BREVO_API_KEY: "fictitious",
      BREVO_SMS_SENDER: "Harnois",
    },
    night = new Date("2026-12-08T21:00:00Z"),
    morning = new Date("2026-12-09T07:00:00Z");
  const n = await f.db.$transaction((tx) =>
    enqueue(
      tx,
      {
        key: randomUUID(),
        userId: user.id,
        channel: "SMS",
        payload: {
          event: "TICKET_URGENT",
          entityId: ticket.id,
          priority: "URGENT",
          at: night.toISOString(),
        },
      },
      settings,
    ),
  );
  expect(n!.scheduledAt).toEqual(morning);
  expect(await claimNotification(f.db, "night", false, night)).toBeNull();
  await f.db.ticket.update({
    where: { id: ticket.id },
    data: { priority: "MEDIUM" },
  });
  const t = transport();
  await dispatchNotification(
    f.db,
    (await claimNotification(f.db, "morning", false, morning))!,
    { env: settings, transport: t, now: () => morning },
  );
  expect(t.sms).not.toHaveBeenCalled();
  expect(
    await f.db.notification.findUnique({ where: { id: n!.id } }),
  ).toMatchObject({ status: "CANCELLED" });
});
it("legacy provider errors and body text never leak into admin responses", async () => {
  const { actor, user } = await checklistIdentity(f),
    n = await message(user.id);
  await f.db.notification.update({
    where: { id: n.id },
    data: {
      error: "personal@example.invalid bearer-secret",
      body: "private message",
    },
  });
  const result = await notificationList(f.db, actor, {}, true);
  expect(JSON.stringify(result)).not.toContain("personal@example.invalid");
  expect(JSON.stringify(result)).not.toContain("bearer-secret");
  expect(JSON.stringify(result)).not.toContain("private message");
});

it("raising priority never emits a retrospective ticket-created email", async () => {
  const { actor } = await checklistIdentity(f),
    recipient = await f.user("TECHNICIAN", false),
    employee = await ticketEmployee(f);
  const ticket = await createTicket(f.db, actor, {
    ...ticketFields,
    requesterId: employee.id,
  });
  expect(
    await f.db.notification.count({
      where: {
        userId: recipient.id,
        entityId: ticket.id,
        event: "TICKET_CREATED",
        channel: "IN_APP",
      },
    }),
  ).toBe(1);
  expect(
    await f.db.notification.count({
      where: { entityId: ticket.id, event: "TICKET_CREATED", channel: "EMAIL" },
    }),
  ).toBe(0);
  const current = await f.db.ticket.findUniqueOrThrow({
    where: { id: ticket.id },
  });
  await changeTicketPriority(f.db, actor, ticket.id, {
    priority: "URGENT",
    updatedAt: current.updatedAt.toISOString(),
  });
  expect(
    await f.db.notification.count({
      where: { entityId: ticket.id, event: "TICKET_CREATED", channel: "EMAIL" },
    }),
  ).toBe(0);
});
