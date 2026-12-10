import "dotenv/config";
import "../src/server/operations/command";
import { logError } from "../src/server/operations/log";
import { getDb } from "../src/server/db";
import { seedDemoData } from "./seed-data";
import { seedChecklists } from "./checklist-seed-data";

const db = getDb();
try {
  await db.$transaction(seedDemoData);
  console.info(await db.$transaction(seedChecklists));
  console.info(
    "Seed complete: 1 organization, 2 departments, 1 location, 5 categories.",
  );
} catch (error) {
  logError("COMMAND_FAILED", error, "command");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
