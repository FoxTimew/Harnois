import "server-only";
import { Client } from "pg";
import { HeadBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { getServerEnv } from "@/server/env";
import { logError } from "./log";

export type HealthState = "ok" | "unavailable" | "not_configured" | "stale";
export type WorkerSample = {
  state: string;
  lastSeenAt: Date;
  lastProgressAt: Date;
};
export function workerIsHealthy(
  worker: WorkerSample | null,
  now: Date,
  maxAgeSeconds: number,
) {
  return (
    !!worker &&
    worker.state === "RUNNING" &&
    [worker.lastSeenAt, worker.lastProgressAt].every((date) => {
      const age = +now - +date;
      return age >= 0 && age <= maxAgeSeconds * 1000;
    })
  );
}

/** Dedicated, bounded diagnostic connection; no transaction or shared business pool is held. */
export async function databaseHealth(
  ownWorkerId?: string,
): Promise<{ database: HealthState; worker: HealthState }> {
  const env = getServerEnv();
  const client = new Client({
    connectionString: env.DATABASE_URL,
    connectionTimeoutMillis: 2000,
    query_timeout: 2000,
    statement_timeout: 2000,
  });
  try {
    await client.connect();
    await client.query("SELECT 1");
    const result = await client.query<WorkerSample>(
      'SELECT state, "lastSeenAt" AT TIME ZONE \'UTC\' AS "lastSeenAt", "lastProgressAt" AT TIME ZONE \'UTC\' AS "lastProgressAt" FROM "WorkerHeartbeat" WHERE ($1::text IS NULL OR id=$1) AND state=\'RUNNING\' ORDER BY "lastProgressAt" DESC LIMIT 1',
      [ownWorkerId ?? null],
    );
    return {
      database: "ok",
      worker: workerIsHealthy(
        result.rows[0] ?? null,
        new Date(),
        env.WORKER_HEALTH_MAX_AGE_SECONDS,
      )
        ? "ok"
        : "stale",
    };
  } catch (error) {
    logError("HEALTH_CHECK_FAILED", error);
    return { database: "unavailable", worker: "unavailable" };
  } finally {
    await client.end().catch(() => undefined);
  }
}
export async function storageHealth(): Promise<HealthState> {
  const env = getServerEnv();
  if (
    !env.S3_ENDPOINT ||
    !env.S3_BUCKET ||
    !env.S3_REGION ||
    !env.S3_ACCESS_KEY ||
    !env.S3_SECRET_KEY
  )
    return "not_configured";
  const client = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY,
      secretAccessKey: env.S3_SECRET_KEY,
    },
    maxAttempts: 1,
    requestHandler: { connectionTimeout: 2000, requestTimeout: 2000 },
  });
  try {
    await client.send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }), {
      abortSignal: AbortSignal.timeout(2500),
    });
    return "ok";
  } catch (error) {
    logError("HEALTH_CHECK_FAILED", error);
    return "unavailable";
  } finally {
    client.destroy();
  }
}
export async function readiness(
  probes = { database: databaseHealth, storage: storageHealth },
) {
  const [db, storage] = await Promise.all([
    probes.database(),
    probes.storage(),
  ]);
  const checks = { ...db, storage };
  return {
    status: Object.values(checks).every((value) => value === "ok")
      ? "ready"
      : "unavailable",
    checks,
  } as const;
}
export function liveness() {
  return Response.json(
    { status: "ok" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
