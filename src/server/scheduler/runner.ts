import "server-only";
import { logError } from "@/server/operations/log";
import type { PrismaClient } from "@/generated/prisma/client";
import type { Storage } from "@/server/storage";
import { taskSlot, type TaskName } from "./schedule";
import { runTaskBatch } from "./tasks";
/** Each batch, its cursor and its effects commit together; the global gate precedes all domain locks. */
export async function runScheduledBatch(
  db: PrismaClient,
  name: TaskName,
  now = new Date(),
  storage?: Storage,
) {
  const slot = taskSlot(name, now);
  if (!slot) return false;
  let observedVersion: string | null | undefined;
  try {
    return await db.$transaction(
      async (tx) => {
        const [lock] = await tx.$queryRaw<
          { locked: boolean }[]
        >`SELECT pg_try_advisory_xact_lock(hashtextextended('harnois:scheduler',0)) AS locked`;
        if (!lock.locked) return false;
        let task = await tx.scheduledTask.findUnique({ where: { key: name } });
        observedVersion = task?.updatedAt.toISOString() ?? null;
        if (task?.slotKey === slot.key && task.status === "SUCCEEDED")
          return false;
        if (
          task?.slotKey === slot.key &&
          task.status === "FAILED" &&
          task.nextRunAt > now
        )
          return false;
        // Resume committed batches, except an old daily digest which must never catch up the next day.
        const resume =
          task?.status === "RUNNING" &&
          (name !== "daily-digest" || task.slotKey === slot.key);
        if (!resume && task?.slotKey !== slot.key) task = null;
        const activeSlot = resume ? task!.slotKey : slot.key;
        await tx.scheduledTask.upsert({
          where: { key: name },
          create: {
            key: name,
            slotKey: activeSlot,
            nextRunAt: slot.next,
            status: "RUNNING",
            startedAt: now,
            attempts: 1,
          },
          update: {
            slotKey: activeSlot,
            status: "RUNNING",
            startedAt: task?.startedAt ?? now,
            cursor: task?.cursor ?? null,
            errorCode: null,
            attempts: { increment: 1 },
          },
        });
        const result = await runTaskBatch(
          tx,
          name,
          task?.cursor ?? null,
          now,
          storage,
        );
        await tx.scheduledTask.update({
          where: { key: name },
          data: {
            cursor: result.cursor,
            status: result.done ? "SUCCEEDED" : "RUNNING",
            nextRunAt: slot.next,
            ...(result.done ? { finishedAt: now, lastSuccessAt: now } : {}),
          },
        });
        return true;
      },
      { timeout: 30000, maxWait: 10000 },
    );
  } catch (error) {
    logError("TASK_FAILED", error);
    if (observedVersion !== undefined)
      await db.$transaction(async (tx) => {
        const [gate] = await tx.$queryRaw<
          { locked: boolean }[]
        >`SELECT pg_try_advisory_xact_lock(hashtextextended('harnois:scheduler',0)) AS locked`;
        if (!gate.locked) return;
        const current = await tx.scheduledTask.findUnique({
          where: { key: name },
        });
        if ((current?.updatedAt.toISOString() ?? null) !== observedVersion)
          return;
        await tx.scheduledTask.upsert({
          where: { key: name },
          create: {
            key: name,
            slotKey: slot.key,
            status: "FAILED",
            nextRunAt: new Date(+now + 60000),
            errorCode: "TASK_FAILED",
            finishedAt: now,
          },
          update: {
            status: "FAILED",
            errorCode: "TASK_FAILED",
            nextRunAt: new Date(+now + 60000),
            finishedAt: now,
          },
        });
      });
    return false;
  }
}
