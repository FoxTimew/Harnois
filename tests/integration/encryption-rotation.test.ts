import { beforeEach, afterEach, it, expect } from "vitest";
import { createCipheriv, randomUUID } from "node:crypto";
import { authFixture, type AuthFixture } from "../fixtures/auth";
import {
  beginEncryptionRotation,
  rotateEncryptionBatch,
} from "@/server/services/encryption-rotation";
import { decryptSecret, encryptSecret } from "@/server/crypto";
let f: AuthFixture;
const oldKey = "ab".repeat(32),
  newKey = "cd".repeat(32);
const keys = {
  ENCRYPTION_KEY: newKey,
  ENCRYPTION_KEY_ID: "rotation-test",
  ENCRYPTION_DECRYPTION_KEYS: { primary: oldKey },
};
const jobs: string[] = [];
beforeEach(() => {
  f = authFixture();
});
afterEach(async () => {
  await f.db.auditLog.deleteMany({
    where: { entityType: "EncryptionRotation", entityId: { in: jobs } },
  });
  await f.db.encryptionRotation.deleteMany({ where: { id: { in: jobs } } });
  jobs.length = 0;
  await f.cleanup();
});
function legacy(value: string, context: string) {
  const iv = Buffer.alloc(12, 3),
    c = createCipheriv("aes-256-gcm", Buffer.from(oldKey, "hex"), iv);
  c.setAAD(Buffer.from(`harnois:v1:${context}`));
  const data = Buffer.concat([c.update(value), c.final()]);
  return [
    "v1",
    iv.toString("base64url"),
    c.getAuthTag().toString("base64url"),
    data.toString("base64url"),
  ].join(":");
}
async function start() {
  const job = await beginEncryptionRotation(f.db, keys);
  jobs.push(job.id);
  return job;
}
async function finish(id: string) {
  for (let i = 0; i < 50; i++) {
    const row = await rotateEncryptionBatch(f.db, keys, { id, batchSize: 1 });
    if (row.phase === "COMPLETE") return row;
  }
  throw new Error("Rotation did not finish");
}
async function fixtures() {
  const user = await f.user();
  const totp = await f.db.totpFactor.create({
    data: {
      userId: user.id,
      secretEncrypted: legacy("totp-fixture", `totp:${user.id}`),
      confirmedAt: new Date(),
    },
  });
  const employee = await f.db.employee.create({
    data: {
      email: f.email(),
      firstName: "Fictive",
      lastName: "Rotation",
      searchText: "fictive rotation",
    },
  });
  const software = await f.db.software.create({
    data: { name: randomUUID(), searchText: "rotation" },
  });
  const plan = await f.db.softwarePlan.create({
    data: { softwareId: software.id, name: "Fixture" },
  });
  const subscription = await f.db.subscription.create({
    data: { planId: plan.id, unitPrice: "0", startDate: new Date() },
  });
  const licenseId = randomUUID();
  const license = await f.db.license.create({
    data: {
      id: licenseId,
      employeeId: employee.id,
      subscriptionId: subscription.id,
      licenseKey: encryptSecret(
        "license-fixture",
        oldKey,
        `license:${licenseId}`,
      ),
    },
  });
  const notification = await f.db.notification.create({
    data: {
      channel: "EMAIL",
      userId: user.id,
      body: "Fixture",
      dedupeKey: randomUUID(),
    },
  });
  await f.db.notificationSecret.create({
    data: {
      notificationId: notification.id,
      expiresAt: new Date(Date.now() + 3600000),
      ciphertext: legacy(
        "notification-fixture",
        `notification:${notification.id}`,
      ),
    },
  });
  return { user, totp, license, notification };
}
it("migrates all three categories, resumes after a committed batch and verifies every ciphertext", async () => {
  const data = await fixtures(),
    job = await start();
  const paused = await rotateEncryptionBatch(f.db, keys, {
    id: job.id,
    batchSize: 1,
  });
  expect(paused.totpCount).toBe(1);
  expect(paused.phase).toBe("ROTATE");
  const first = await f.db.totpFactor.findUniqueOrThrow({
    where: { id: data.totp.id },
  });
  const done = await finish(job.id);
  expect(done).toMatchObject({
    phase: "COMPLETE",
    totpCount: 1,
    licenseCount: 1,
    notificationCount: 1,
  });
  expect(
    (await f.db.totpFactor.findUniqueOrThrow({ where: { id: first.id } }))
      .secretEncrypted,
  ).toBe(first.secretEncrypted);
  const license = await f.db.license.findUniqueOrThrow({
    where: { id: data.license.id },
  });
  expect(license.updatedAt).toEqual(data.license.updatedAt);
  const n = await f.db.notificationSecret.findUniqueOrThrow({
    where: { notificationId: data.notification.id },
  });
  for (const [value, context, expected] of [
    [first.secretEncrypted, `totp:${data.user.id}`, "totp-fixture"],
    [license.licenseKey!, `license:${license.id}`, "license-fixture"],
    [n.ciphertext, `notification:${n.notificationId}`, "notification-fixture"],
  ])
    expect(
      decryptSecret(
        value,
        { ...keys, ENCRYPTION_DECRYPTION_KEYS: {} },
        context,
      ),
    ).toBe(expected);
  expect(await rotateEncryptionBatch(f.db, keys, { id: job.id })).toEqual(done);
  const audit = JSON.stringify(
    await f.db.auditLog.findMany({ where: { entityId: job.id } }),
  );
  expect(audit).not.toContain(oldKey);
  expect(audit).not.toContain(newKey);
  expect(audit).not.toContain("totp-fixture");
  expect(audit).not.toContain(first.secretEncrypted);
});
it.each(["unknown", "altered"])(
  "rolls back the batch and cursor for a %s ciphertext",
  async (kind) => {
    const data = await fixtures(),
      job = await start();
    const value =
      kind === "unknown"
        ? encryptSecret(
            "fixture",
            { ENCRYPTION_KEY: newKey, ENCRYPTION_KEY_ID: "unknown" },
            `totp:${data.user.id}`,
          )
        : data.totp.secretEncrypted.slice(0, -2) + "AA";
    await f.db.totpFactor.update({
      where: { id: data.totp.id },
      data: { secretEncrypted: value },
    });
    await expect(
      rotateEncryptionBatch(f.db, keys, { id: job.id }),
    ).rejects.toMatchObject({ code: "INVALID_CIPHERTEXT" });
    expect(
      await f.db.encryptionRotation.findUnique({ where: { id: job.id } }),
    ).toMatchObject({ cursor: null, totpCount: 0 });
    await f.db.totpFactor.update({
      where: { id: data.totp.id },
      data: { secretEncrypted: data.totp.secretEncrypted },
    });
    expect((await finish(job.id)).phase).toBe("COMPLETE");
  },
);
it("refuses an active target key changed under the same identifier", async () => {
  const job = await start();
  await expect(
    rotateEncryptionBatch(
      f.db,
      { ...keys, ENCRYPTION_KEY: oldKey },
      { id: job.id },
    ),
  ).rejects.toMatchObject({ code: "KEY_MISMATCH" });
});
it("pauses before an in-flight notification and resumes after delivery resolution", async () => {
  const data = await fixtures(),
    job = await start();
  await f.db.notification.update({
    where: { id: data.notification.id },
    data: { status: "PROCESSING" },
  });
  for (let i = 0; i < 4; i++)
    await rotateEncryptionBatch(f.db, keys, { id: job.id, batchSize: 1 });
  await expect(
    rotateEncryptionBatch(f.db, keys, { id: job.id }),
  ).rejects.toMatchObject({ code: "DELIVERY_IN_PROGRESS" });
  expect(
    await f.db.encryptionRotation.findUnique({ where: { id: job.id } }),
  ).toMatchObject({
    category: "NOTIFICATION",
    cursor: null,
    notificationCount: 0,
  });
  await f.db.notification.update({
    where: { id: data.notification.id },
    data: { status: "PENDING" },
  });
  expect((await finish(job.id)).notificationCount).toBe(1);
});
it("prevents two active jobs and does not double-count concurrent batch requests", async () => {
  await fixtures();
  const job = await start();
  await expect(beginEncryptionRotation(f.db, keys)).rejects.toMatchObject({
    code: "BUSY",
  });
  const results = await Promise.allSettled([
    rotateEncryptionBatch(f.db, keys, { id: job.id, batchSize: 1 }),
    rotateEncryptionBatch(f.db, keys, { id: job.id, batchSize: 1 }),
  ]);
  expect(results.some((r) => r.status === "fulfilled")).toBe(true);
  for (const r of results)
    if (r.status === "rejected")
      expect(r.reason).toMatchObject({ code: "BUSY" });
  expect(await finish(job.id)).toMatchObject({
    totpCount: 1,
    licenseCount: 1,
    notificationCount: 1,
  });
});
it("rescans an old-key insert behind its cursor instead of silently completing", async () => {
  const data = await fixtures(),
    job = await start();
  while (
    (await f.db.encryptionRotation.findUniqueOrThrow({ where: { id: job.id } }))
      .phase === "ROTATE"
  )
    await rotateEncryptionBatch(f.db, keys, { id: job.id });
  await f.db.totpFactor.update({
    where: { id: data.totp.id },
    data: { secretEncrypted: data.totp.secretEncrypted },
  });
  expect(await rotateEncryptionBatch(f.db, keys, { id: job.id })).toMatchObject(
    { phase: "ROTATE", category: "TOTP", cursor: null },
  );
  expect((await finish(job.id)).totpCount).toBe(2);
});
