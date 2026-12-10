import { describe, expect, it } from "vitest";
import { logRecord } from "@/server/operations/log";
import {
  readiness,
  workerIsHealthy,
  liveness,
} from "@/server/operations/health";
import { can } from "@/server/auth/permissions";
import { parseServerEnv } from "@/server/env";
import { spawnSync } from "node:child_process";

describe("operational privacy", () => {
  it("suppresses third-party console/stream output in the real production bootstrap", () => {
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        `
      import { installProductionLogging, log } from './src/server/operations/log.ts';
      installProductionLogging();
      console.error(new Error('alice@example.invalid telephone +33612345678 ticket-confidential'));
      process.stdout.write('https://example.invalid/reset?token=PRIVATE_TOKEN');
      log('info', 'AUDIT_WRITE', {email:'alice@example.invalid',count:1});
    `,
      ],
      {
        encoding: "utf8",
        env: { ...process.env, NODE_ENV: "production", LOG_LEVEL: "info" },
      },
    );
    expect(result.status).toBe(0);
    const output = result.stdout + result.stderr;
    for (const forbidden of [
      "alice",
      "+336",
      "ticket-confidential",
      "PRIVATE_TOKEN",
      "https://",
    ])
      expect(output).not.toContain(forbidden);
    const records = output
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(records).toHaveLength(3);
    expect(
      records.filter((row) => row.event === "FRAMEWORK_OUTPUT_SUPPRESSED"),
    ).toHaveLength(1);
    expect(
      records.find((row) => row.event === "FRAMEWORK_ERROR")?.error.name,
    ).toBe("Error");
    expect(
      records.some((row) => row.event === "AUDIT_WRITE" && row.count === 1),
    ).toBe(true);
  });
  it("only serializes the closed schema, including with hostile extra fields", () => {
    const secret = "alice@example.invalid private ticket password=secret";
    const input = {
      count: 2,
      durationMs: 1.6,
      email: secret,
      userId: secret,
      url: secret,
      error: new Error(secret),
      nested: { token: secret },
    };
    const record = logRecord("info", "AUDIT_WRITE", input)!;
    expect(record).toMatchObject({
      event: "AUDIT_WRITE",
      count: 2,
      durationMs: 2,
      level: "info",
    });
    expect(JSON.stringify(record)).not.toContain(secret);
    expect(Object.keys(record).sort()).toEqual([
      "component",
      "correlationId",
      "count",
      "durationMs",
      "event",
      "level",
      "timestamp",
    ]);
    expect(record.correlationId).toMatch(/^[a-f0-9-]{36}$/);
    expect(record.correlationId).not.toBe(
      logRecord("info", "AUDIT_WRITE")!.correlationId,
    );
  });
  it("rejects uncontrolled event names", () => {
    expect(logRecord("info", "alice@example.invalid" as never)).toBeNull();
    expect(
      logRecord("alice@example.invalid" as never, "AUDIT_WRITE"),
    ).toBeNull();
  });
  it.each([NaN, Infinity, -1, "alice@example.invalid"])(
    "does not serialize invalid numeric fields: %s",
    (value) => {
      expect(
        logRecord("error", "REQUEST_FAILED", { count: value as number }),
      ).not.toHaveProperty("count");
    },
  );
});

describe("health boundaries", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  const worker = { state: "RUNNING", lastSeenAt: now, lastProgressAt: now };
  it("reports minimal uncached liveness without probing any dependency", async () => {
    const response = liveness();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "ok" });
  });
  it("does not mistake a heartbeat for progress", () => {
    expect(
      workerIsHealthy(
        { ...worker, lastProgressAt: new Date(+now - 91000) },
        now,
        90,
      ),
    ).toBe(false);
    expect(
      workerIsHealthy(
        { ...worker, lastProgressAt: new Date(+now - 90000) },
        now,
        90,
      ),
    ).toBe(true);
  });
  it.each(["STOPPED", "DRAINING"])("rejects worker state %s", (state) => {
    expect(workerIsHealthy({ ...worker, state }, now, 90)).toBe(false);
  });
  it("rejects missing, stale and future heartbeats", () => {
    expect(workerIsHealthy(null, now, 90)).toBe(false);
    expect(
      workerIsHealthy(
        { ...worker, lastSeenAt: new Date(+now - 91000) },
        now,
        90,
      ),
    ).toBe(false);
    expect(
      workerIsHealthy({ ...worker, lastSeenAt: new Date(+now + 1) }, now, 90),
    ).toBe(false);
  });
  it.each(["ok", "unavailable", "not_configured"] as const)(
    "includes storage state %s without provider details",
    async (storage) => {
      const result = await readiness({
        database: async () => ({ database: "ok", worker: "ok" }),
        storage: async () => storage,
      });
      expect(result.status).toBe(storage === "ok" ? "ready" : "unavailable");
      expect(result.checks).toEqual({ database: "ok", worker: "ok", storage });
    },
  );
  it.each(["ADMIN", "IT_MANAGER", "TECHNICIAN", "EMPLOYEE"] as const)(
    "permits availability diagnostics only to active ADMIN: %s",
    (role) => {
      const user = { id: "fixture", role, isActive: true, employeeId: null };
      expect(can(user, "operations:read", { type: "operations" })).toBe(
        role === "ADMIN",
      );
      expect(
        can({ ...user, isActive: false }, "operations:read", {
          type: "operations",
        }),
      ).toBe(false);
    },
  );
  it("keeps the four-variable CI contract with explicit operational defaults", () => {
    const env = parseServerEnv({
      DATABASE_URL: "postgresql://test:test@localhost/harnois_test",
      BETTER_AUTH_URL: "http://localhost:3000",
      BETTER_AUTH_SECRET: "x".repeat(32),
      ENCRYPTION_KEY: "ab".repeat(32),
    });
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.WORKER_HEALTH_MAX_AGE_SECONDS).toBe(90);
  });
});
