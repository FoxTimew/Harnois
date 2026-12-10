import assert from "node:assert/strict";
import { getDb } from "../../src/server/db";
import { storageInventory } from "../../src/server/operations/inventory";
const db = getDb();
try {
  const pending = await db.notification.count({
    where: {
      channel: { in: ["EMAIL", "SMS"] },
      status: { in: ["PENDING", "PROCESSING"] },
    },
  });
  const uncertain = await db.notification.count({
    where: { status: "UNCERTAIN", error: "RESTORE_REVIEW_REQUIRED" },
  });
  const sessions = await db.session.count();
  assert.equal(pending, 0);
  assert.equal(uncertain, 2);
  assert.equal(sessions, 0);
  const objects = await storageInventory();
  assert.equal(objects.length, Number(process.argv[2] ?? 3));
  const messages = await fetch("http://mailpit:8025/api/v1/messages").then(
    (response) => response.json(),
  );
  assert.equal(
    messages.total,
    0,
    "Restored pending deliveries must not be sent",
  );
  process.stdout.write(
    JSON.stringify({
      pending,
      uncertain,
      sessions,
      objectCount: objects.length,
      restoredEmailsSent: messages.total,
    }) + "\n",
  );
} finally {
  await db.$disconnect();
}
