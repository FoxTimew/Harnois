import "dotenv/config";
import { getDb } from "../src/server/db";
import { scanChecklistOverdue } from "../src/server/checklists/overdue";
const db = getDb();
try {
  console.info(await scanChecklistOverdue(db));
} catch {
  console.error("Checklist overdue scan failed.");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
