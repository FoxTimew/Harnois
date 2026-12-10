import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { assertEmployeeWritable } from "@/server/privacy/access";

/** Global order: administrators -> staff -> inventory (when needed) -> sorted users
 * -> references -> employees -> checklists -> subscriptions -> accounts -> equipment
 * -> dependent rows/events. Each tier is sorted by ID. Acquire the complete set
 * before moving to the next tier; reacquiring an already-held lock is harmless.
 * Shared staff locks serialize business mutations; auth-only transactions never
 * acquire an advisory/domain lock after locking a User. See docs/CHECKLISTS.md.
 */
export async function lockStaff(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('harnois:active-administrators', 0))`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('harnois:staff', 0))`;
}

/** Caller holds lockStaff and all necessary User locks. Safe to repeat for held rows. */
export async function lockEmployeeChecklists(
  tx: Prisma.TransactionClient,
  employeeIds: string[],
  additionalChecklistIds: string[] = [],
) {
  const ids = [...new Set(employeeIds)].sort();
  if (!ids.length) return;
  await assertEmployeeWritable(tx, ids);
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM "Employee" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`,
  );
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM "Checklist" WHERE "employeeId" IN (${Prisma.join(ids)}) AND (status IN ('PENDING','IN_PROGRESS') OR id IN (${Prisma.join(additionalChecklistIds.length ? additionalChecklistIds : [""])})) ORDER BY id FOR UPDATE`,
  );
}

/** Extends the existing order; shared with reference deletion and employee departure. */
export async function lockInventory(tx: Prisma.TransactionClient) {
  await lockStaff(tx);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('harnois:inventory', 0))`;
}
