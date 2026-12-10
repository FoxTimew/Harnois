import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { authFixture } from "../fixtures/auth";
import { requireUser } from "@/server/auth/require-user";
import { databaseHealth, workerIsHealthy } from "@/server/operations/health";
const f = authFixture();
const workerIds: string[] = [];
afterEach(async () => {
  await f.db.workerHeartbeat.deleteMany({
    where: { id: { in: workerIds.splice(0) } },
  });
  await f.cleanup();
});
describe("operations on PostgreSQL", () => {
  it("checks its own worker, even when another worker is healthy", async () => {
    const good = randomUUID(),
      stale = randomUUID(),
      missing = randomUUID();
    workerIds.push(good, stale);
    await f.db.workerHeartbeat.createMany({
      data: [
        { id: good, lastSeenAt: new Date(), lastProgressAt: new Date() },
        {
          id: stale,
          lastSeenAt: new Date(),
          lastProgressAt: new Date(Date.now() - 300000),
        },
      ],
    });
    expect(await databaseHealth(good)).toEqual({
      database: "ok",
      worker: "ok",
    });
    expect(await databaseHealth(stale)).toEqual({
      database: "ok",
      worker: "stale",
    });
    expect(await databaseHealth(missing)).toEqual({
      database: "ok",
      worker: "stale",
    });
    const row = await f.db.workerHeartbeat.findUniqueOrThrow({
      where: { id: stale },
    });
    expect(workerIsHealthy(row, new Date(), 90)).toBe(false);
  });
  it.each(["ADMIN", "IT_MANAGER", "TECHNICIAN", "EMPLOYEE"] as const)(
    "uses the real central guard for %s",
    async (role) => {
      const user = await f.user(role, false);
      if (role !== "EMPLOYEE")
        await f.db.totpFactor.create({
          data: {
            userId: user.id,
            secretEncrypted: "fixture-not-read-by-guard",
            confirmedAt: new Date(),
          },
        });
      const session = await f.db.session.create({
        data: {
          userId: user.id,
          token: randomUUID(),
          expiresAt: new Date(Date.now() + 3600000),
          mfaVerifiedAt: new Date(Date.now() - 1000),
          mfaMethod: "TOTP",
        },
      });
      const result = requireUser({
        db: f.db,
        headers: new Headers(),
        permission: {
          action: "operations:read",
          resource: { type: "operations" },
        },
        readSession: async () => ({ user, session }),
      });
      if (role === "ADMIN") expect((await result).user.id).toBe(user.id);
      else await expect(result).rejects.toMatchObject({ status: 403 });
    },
  );
  it("refuses an anonymous readiness check before any probe", async () => {
    await expect(
      requireUser({
        db: f.db,
        headers: new Headers(),
        readSession: async () => null,
        permission: {
          action: "operations:read",
          resource: { type: "operations" },
        },
      }),
    ).rejects.toMatchObject({ status: 401 });
  });
});
