import "dotenv/config";
import "../src/server/operations/command";
import { logError } from "../src/server/operations/log";
import { getDb } from "../src/server/db";
import { scanChecklistOverdue } from "../src/server/checklists/overdue";
const db = getDb();
try {
  console.info(await scanChecklistOverdue(db));
} catch (error) {
  logError("COMMAND_FAILED", error, "command");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
