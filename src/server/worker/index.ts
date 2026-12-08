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
  const heartbeat = setInterval(() => {
    void db.workerHeartbeat
      .updateMany({
        where: { id, state: { not: "STOPPED" } },
        data: {
          lastSeenAt: new Date(),
          state: stopping ? "DRAINING" : "RUNNING",
        },
      })
      .catch(() => process.stderr.write("WORKER_HEARTBEAT_FAILED\n"));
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
  process.stdout.write("WORKER_STARTED\n");
  try {
    while (!stopping) {
      try {
        await recoverAbandoned(db);
        await Promise.allSettled(
          Array.from({ length: env.WORKER_CONCURRENCY }, async () => {
            if (stopping) return;
            const item = await claimNotification(db, id, ++turn % 5 === 0);
            if (item) await dispatchNotification(db, item);
          }),
        );
        for (const task of taskNames) {
          if (stopping) break;
          await runScheduledBatch(db, task);
        }
      } catch {
        process.stderr.write("WORKER_CYCLE_FAILED\n");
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
    process.stdout.write("WORKER_STOPPED\n");
  }
}
runWorker().catch(() => {
  process.stderr.write("WORKER_START_FAILED\n");
  process.exitCode = 1;
});
