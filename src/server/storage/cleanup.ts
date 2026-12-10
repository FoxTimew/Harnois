import "server-only";
import { logError } from "@/server/operations/log";
import type { Prisma } from "@/generated/prisma/client";
import type { Storage } from "./types";
/** Hold the reservation through reference check/delete. Upload finalization requires this same row. */
export async function cleanupStorageRow(
  tx: Prisma.TransactionClient,
  id: string,
  storage: Storage,
  now = new Date(),
) {
  const rows = await tx.$queryRaw<
    { storageKey: string }[]
  >`SELECT "storageKey" FROM "StorageCleanup" WHERE id=${id} AND "notBefore"<=${now} FOR UPDATE SKIP LOCKED`;
  if (!rows.length) return;
  const key = rows[0].storageKey;
  if (await tx.attachment.count({ where: { storageKey: key } })) {
    await tx.storageCleanup.delete({ where: { id } });
    return;
  }
  try {
    await storage.delete(key);
    await tx.storageCleanup.delete({ where: { id } });
  } catch (error) {
    logError("STORAGE_CLEANUP_FAILED", error);
    await tx.storageCleanup.update({
      where: { id },
      data: {
        attempts: { increment: 1 },
        lastAttemptAt: now,
        lastErrorCode: "STORAGE_UNAVAILABLE",
        notBefore: new Date(+now + 86400000),
      },
    });
  }
}
