import "dotenv/config";
import { getDb } from "../src/server/db";
import { seedChecklists } from "./checklist-seed-data";
const db = getDb();
try {
  console.info(await db.$transaction(seedChecklists));
} catch {
  console.error("Checklist seed failed. Check database and migrations.");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
