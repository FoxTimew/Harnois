import "dotenv/config";
import "../src/server/operations/command";
import { logError } from "../src/server/operations/log";
import { z } from "zod";
import { getDb } from "../src/server/db";
import { getStorage } from "../src/server/storage";
import { cleanupStorageRow } from "../src/server/storage/cleanup";
import {
  databaseInventory,
  storageInventory,
} from "../src/server/operations/inventory";
import { writeAudit } from "../src/server/services/audit";

async function main() {
  const command = z
    .enum(["inventory", "prepare-backup", "quarantine-restore"])
    .parse(process.argv[2]);
  if (command === "inventory") {
    const database = await databaseInventory();
    const objects = await storageInventory();
    process.stdout.write(JSON.stringify({ database, objects }) + "\n");
    return;
  }
  if (process.argv[3] !== "--writers-stopped")
    throw new Error("WRITERS_MUST_BE_STOPPED");
  const db = getDb();
  try {
    if (command === "prepare-backup") {
      const now = new Date();
      let count = 0;
      // All writers are stopped by the host lock; future upload reservations are now abandoned.
      while (true) {
        const row = await db.storageCleanup.findFirst({
          orderBy: { id: "asc" },
          select: { id: true },
        });
        if (!row) break;
        await db.$transaction(
          async (tx) => {
            await tx.storageCleanup.update({
              where: { id: row.id },
              data: { notBefore: now },
            });
            await cleanupStorageRow(tx, row.id, getStorage(), now);
          },
          { timeout: 30000 },
        );
        if (await db.storageCleanup.findUnique({ where: { id: row.id } }))
          throw new Error("STORAGE_CLEANUP_INCOMPLETE");
        count++;
      }
      process.stdout.write(
        JSON.stringify({ status: "ready", cleaned: count }) + "\n",
      );
    } else {
      const result = await db.$transaction(async (tx) => {
        const notifications = await tx.notification.updateMany({
          where: {
            channel: { in: ["EMAIL", "SMS"] },
            status: { in: ["PENDING", "PROCESSING"] },
          },
          data: {
            status: "UNCERTAIN",
            error: "RESTORE_REVIEW_REQUIRED",
            completedAt: new Date(),
            leaseToken: null,
            leaseOwner: null,
            leaseExpiresAt: null,
          },
        });
        const sessions = await tx.session.deleteMany();
        await tx.workerHeartbeat.updateMany({
          where: { state: { not: "STOPPED" } },
          data: { state: "STOPPED", stoppedAt: new Date() },
        });
        await writeAudit(tx, {
          action: "OPERATIONS_RESTORE_PREPARED",
          entityType: "Notification",
          changes: {
            notifications: notifications.count,
            sessions: sessions.count,
          },
        });
        return { notifications: notifications.count, sessions: sessions.count };
      });
      process.stdout.write(
        JSON.stringify({ status: "quarantined", ...result }) + "\n",
      );
    }
  } finally {
    await db.$disconnect();
  }
}
main().catch((error) => {
  logError("COMMAND_FAILED", error, "command");
  process.exitCode = 1;
});
