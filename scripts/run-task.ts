import "dotenv/config";
import { getDb } from "../src/server/db";
import { taskNames, type TaskName } from "../src/server/scheduler/schedule";
import { runScheduledBatch } from "../src/server/scheduler/runner";
const name = process.argv[2];
if (!taskNames.includes(name as TaskName)) {
  process.stderr.write(`Tâche attendue : ${taskNames.join(", ")}\n`);
  process.exitCode = 1;
} else {
  const db = getDb();
  try {
    while (await runScheduledBatch(db, name as TaskName)) {
      /* bounded committed batches */
    }
    const state = await db.scheduledTask.findUnique({ where: { key: name } });
    process.stdout.write(`${name}: ${state?.status ?? "NOT_DUE"}\n`);
    if (state?.status === "FAILED") process.exitCode = 1;
  } catch {
    process.stderr.write("TASK_FAILED\n");
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
