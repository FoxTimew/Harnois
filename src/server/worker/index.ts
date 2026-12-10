import "dotenv/config";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { getDb } from "@/server/db";
import { getServerEnv } from "@/server/env";
import {
  claimNotification,
  dispatchNotification,
  recoverAbandoned,
} from "@/server/notifications/dispatch";
import { runScheduledBatch } from "@/server/scheduler/runner";
import { taskNames } from "@/server/scheduler/schedule";
import { log } from "@/server/operations/log";
import { writeWorkerIdentity } from "./identity";

export async function runWorker() {
  const env = getServerEnv(),
    db = getDb(),
    id = randomUUID();
  let stopping = false,
    turn = 0;
  const controller = new AbortController();
  const stop = () => {
    stopping = true;
    controller.abort();
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  await db.workerHeartbeat.create({ data: { id } });
  await writeWorkerIdentity(id);
  const heartbeat = setInterval(() => {
    void db.workerHeartbeat
      .updateMany({
        where: { id, state: { not: "STOPPED" } },
        data: {
          lastSeenAt: new Date(),
          state: stopping ? "DRAINING" : "RUNNING",
        },
      })
      .catch(() => log("error", "WORKER_HEARTBEAT_FAILED"));
  }, 30000);
  const drain = () => {
    void db.workerHeartbeat
      .updateMany({
        where: { id, state: { not: "STOPPED" } },
        data: { state: "DRAINING", lastSeenAt: new Date() },
      })
      .catch(() => undefined);
  };
  controller.signal.addEventListener("abort", drain, { once: true });
  log("info", "WORKER_STARTED");
  try {
    while (!stopping) {
      try {
        await recoverAbandoned(db);
        const deliveries = await Promise.allSettled(
          Array.from({ length: env.WORKER_CONCURRENCY }, async () => {
            if (stopping) return;
            const item = await claimNotification(db, id, ++turn % 5 === 0);
            if (item) await dispatchNotification(db, item);
          }),
        );
        if (deliveries.some((result) => result.status === "rejected"))
          throw new Error("Notification cycle incomplete");
        for (const task of taskNames) {
          if (stopping) break;
          await runScheduledBatch(db, task);
        }
        if (!stopping) {
          await db.workerHeartbeat.update({
            where: { id },
            data: { lastProgressAt: new Date() },
          });
          log("debug", "WORKER_CYCLE_COMPLETED");
        }
      } catch {
        log("error", "WORKER_CYCLE_FAILED");
      }
      if (!stopping)
        await sleep(2000, undefined, { signal: controller.signal }).catch(
          () => undefined,
        );
    }
  } finally {
    clearInterval(heartbeat);
    await db.workerHeartbeat.update({
      where: { id },
      data: { state: "STOPPED", lastSeenAt: new Date(), stoppedAt: new Date() },
    });
    await db.$disconnect();
    log("info", "WORKER_STOPPED");
  }
}
runWorker().catch(() => {
  log("error", "WORKER_START_FAILED");
  process.exitCode = 1;
});
