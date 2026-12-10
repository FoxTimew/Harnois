import "dotenv/config";
import "../src/server/operations/command";
import { logError } from "../src/server/operations/log";
import { getDb } from "../src/server/db";
import { seedChecklists } from "./checklist-seed-data";
const db = getDb();
try {
  console.info(await db.$transaction(seedChecklists));
} catch (error) {
  logError("COMMAND_FAILED", error, "command");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
