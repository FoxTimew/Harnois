import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { Client } from "pg";
import { loadTestEnvironment } from "./test-environment.mjs";
import {
  createDashboardVolume,
  removeDashboardVolume,
} from "./dashboard-volume";
import { dashboardFixture } from "../tests/fixtures/dashboard";
import { getDashboard } from "../src/server/services/dashboard";
import { listAssignments } from "../src/server/services/assignments";
import { globalSearch } from "../src/server/services/global-search";
import { getDb } from "../src/server/db";
import type { PrismaClient } from "../src/generated/prisma/client";
import { hashPassword } from "better-auth/crypto";
import { cpus, totalmem, platform, arch } from "node:os";

loadTestEnvironment();
if (
  new URL(process.env.DATABASE_URL!).pathname !== "/harnois_test" ||
  !process.argv.includes("--confirm-test-data")
)
  throw Error("Explicit confirmation and harnois_test are required.");
const prefix = "p08bench" + randomUUID().replaceAll("-", ""),
  schema = "p08migration" + randomUUID().replaceAll("-", "");
const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const f = dashboardFixture();
const report: { [key: string]: unknown } = {
  generatedAt: new Date().toISOString(),
  database: "harnois_test",
  measurementHost: {
    node: process.version,
    platform: platform(),
    arch: arch(),
    processor: cpus()[0]?.model,
    logicalProcessors: cpus().length,
    memoryBytes: totalmem(),
  },
  volume: {
    employees: 500,
    equipment: 3000,
    subscriptions: 100,
    licenses: 2000,
    accounts: 1500,
    accountAccesses: 3000,
    invoices: 5000,
  },
  protocol:
    "Three warmups, then 20 trials; milliseconds. HTTP includes full response body, no browser assets/hydration.",
  pool: 10,
  dashboardParallelism: 2,
};
const measurements: Record<
  string,
  { medianMs: number; maxMs: number; samples: number[] }
> = {};
function save(name: string, samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  measurements[name] = {
    medianMs: Number(((sorted[9] + sorted[10]) / 2).toFixed(2)),
    maxMs: Number(sorted.at(-1)!.toFixed(2)),
    samples: samples.map((n) => Number(n.toFixed(2))),
  };
}
async function measure(name: string, action: () => Promise<unknown>) {
  for (let i = 0; i < 3; i++) await action();
  const samples = [];
  for (let i = 0; i < 20; i++) {
    const start = performance.now();
    await action();
    samples.push(performance.now() - start);
  }
  save(name, samples);
}
type Recorded = { sql: string; values: unknown[]; duration: number };
const queries: Recorded[] = [];
let capture = false,
  allOperations = 0;
const db = f.db.$extends({
  query: {
    $allOperations: async ({ operation, args, query }) => {
      const start = performance.now();
      const result = await query(args);
      if (capture) {
        allOperations++;
        if (operation === "$queryRaw") {
          const raw = args as unknown as {
            sql?: string;
            text?: string;
            values?: unknown[];
          };
          if (raw.text && raw.values)
            queries.push({
              sql: raw.text,
              values: raw.values,
              duration: performance.now() - start,
            });
        }
      }
      return result;
    },
  },
}) as unknown as PrismaClient;
try {
  await client.query(`CREATE SCHEMA "${schema}"`);
  await client.query(`SET search_path TO "${schema}",public`);
  const migrations = readdirSync("prisma/migrations")
    .filter((n) => /^\d/.test(n))
    .sort();
  const latest = migrations.at(-1)!;
  if (!latest.endsWith("dashboard_global_search"))
    throw Error("Unexpected migration order.");
  for (const migration of migrations.slice(0, -1))
    await client.query(
      readFileSync(`prisma/migrations/${migration}/migration.sql`, "utf8"),
    );
  await createDashboardVolume(client, prefix, false);
  const migrationStart = performance.now();
  await client.query(
    readFileSync(`prisma/migrations/${latest}/migration.sql`, "utf8"),
  );
  report.migration = {
    name: latest,
    durationMs: Number((performance.now() - migrationStart).toFixed(2)),
    ...(
      await client.query(
        `SELECT (SELECT count(*)::int FROM pg_indexes WHERE schemaname=$1 AND indexdef LIKE 'CREATE UNIQUE INDEX%' AND indexdef LIKE '% WHERE %') AS "partialIndexes", (SELECT count(*)::int FROM "Invoice" WHERE "searchText" IS NOT NULL) AS "invoicesBackfilled", (SELECT count(*)::int FROM pg_constraint WHERE connamespace=$1::regnamespace AND conname='Attachment_exactly_one_parent_check' AND convalidated) AS "parentCheck"`,
        [schema],
      )
    ).rows[0],
  };
  await client.query("SET search_path TO public");
  await client.query(`DROP SCHEMA "${schema}" CASCADE`);
  await createDashboardVolume(client, prefix);
  const identities: Awaited<ReturnType<typeof f.identity>>[] = [];
  for (let i = 0; i < 5; i++) identities.push(await f.identity());
  const actor = identities[0].actor;
  capture = true;
  await getDashboard(db, actor);
  capture = false;
  report.serviceQueryCount = allOperations;
  report.dashboardRawQueries = queries.length;
  report.dashboardDataQueries = queries.length + 1; // Organization selector uses Prisma findMany.
  await measure("dashboardService", () => getDashboard(db, actor));
  await measure("assignmentsService", () => listAssignments(db, actor, {}));
  await measure("searchService", () => globalSearch(db, actor, { q: "vol" }));
  await measure("fiveDashboardServices", () =>
    Promise.all(identities.map((i) => getDashboard(db, i.actor))),
  );
  const base = "http://localhost:3041",
    password = "Benchmark-test-only-password-42";
  const cookies: string[] = [];
  for (const { user } of identities) {
    await f.db.account.create({
      data: {
        userId: user.id,
        accountId: user.id,
        providerId: "credential",
        password: await hashPassword(password),
      },
    });
    const response: Response = await fetch(base + "/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: base,
        "x-real-ip": "198.18.8." + (cookies.length + 1),
      },
      body: JSON.stringify({ email: user.email, password }),
    });
    if (!response.ok) throw Error("Benchmark sign-in failed");
    await response.text();
    cookies.push(
      response.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; "),
    );
    await f.db.session.updateMany({
      where: { userId: user.id },
      data: { mfaVerifiedAt: new Date(), mfaMethod: "TOTP" },
    });
  }
  async function http(path: string, cookie = cookies[0], search = false) {
    const response = await fetch(base + path, {
      method: search ? "POST" : "GET",
      headers: {
        Cookie: cookie,
        Origin: base,
        ...(search ? { "Content-Type": "application/json" } : {}),
      },
      ...(search ? { body: JSON.stringify({ q: "vol" }) } : {}),
      redirect: "manual",
    });
    const body = await response.text();
    if (
      response.status !== 200 ||
      (!search &&
        !body.includes("Tableau de bord") &&
        !body.includes("Assignations"))
    )
      throw Error("Benchmark HTTP response failed");
    return body.length;
  }
  await measure("dashboardHttp", () => http("/dashboard"));
  await measure("assignmentsHttp", () => http("/assignments"));
  await measure("searchHttp", () => http("/api/search", cookies[0], true));
  await measure("fiveDashboardHttp", () =>
    Promise.all(cookies.map((c) => http("/dashboard", c))),
  );
  const explains = [];
  // Always keep plans of the dashboard queries; mandatory diagnosis if any measured maximum exceeds 1 s.
  for (const q of queries) {
    const plan = (
      await client.query(
        "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + q.sql,
        q.values,
      )
    ).rows[0]["QUERY PLAN"];
    explains.push({ sql: q.sql, observedMs: q.duration, plan });
  }
  report.slowMeasurements = Object.entries(measurements)
    .filter(([, v]) => v.maxMs > 1000)
    .map(([name]) => name);
  report.measurements = measurements;
  mkdirSync("docs/benchmarks", { recursive: true });
  writeFileSync(
    "docs/benchmarks/phase08.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  writeFileSync(
    "docs/benchmarks/phase08-plans.json",
    JSON.stringify(explains, null, 2) + "\n",
  );
  console.log(
    JSON.stringify(
      {
        migration: report.migration,
        queries: report.serviceQueryCount,
        metrics: report.dashboardDataQueries,
        measurements: Object.fromEntries(
          Object.entries(measurements).map(([k, v]) => [
            k,
            { medianMs: v.medianMs, maxMs: v.maxMs },
          ]),
        ),
        slow: report.slowMeasurements,
      },
      null,
      2,
    ),
  );
} finally {
  capture = false;
  await client.query("SET search_path TO public");
  await f.cleanup();
  await removeDashboardVolume(client, prefix);
  // The generated schema name is fixed above, never supplied by a user or an environment file.
  await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await client.end();
  await getDb().$disconnect();
}
