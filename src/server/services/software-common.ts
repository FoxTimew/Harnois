import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { lockStaff } from "@/server/locks";
import {
  lockUsers,
  serviceAccess,
  type Actor,
} from "@/server/auth/service-access";
import type { Permission } from "@/server/auth/permissions";
import { ServiceError } from "./errors";
import type { SoftwareQuery } from "@/lib/software-validation";

export async function softwareTransaction<T>(
  db: PrismaClient,
  actor: Actor,
  permission: Permission,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  fresh = false,
) {
  try {
    return await db.$transaction(
      async (tx) => {
        // Same order as employee departure and reference deletion, then parent row locks.
        await lockStaff(tx);
        await lockUsers(tx, [actor.userId]);
        await serviceAccess(tx, actor, permission, fresh);
        return work(tx);
      },
      { timeout: 20000 },
    );
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "P2002")
      throw new ServiceError("DUPLICATE_REFERENCE", 409);
    throw error;
  }
}
export function checkVersion(
  old: { updatedAt: Date } | null,
  version?: string,
) {
  if (!old || old.updatedAt.toISOString() !== version)
    throw new ServiceError("STALE_RECORD", 409);
}
export async function eligibleEmployees(
  tx: Prisma.TransactionClient,
  ids: string[],
) {
  const rows = await tx.employee.findMany({
    where: { id: { in: ids }, status: { not: "LEFT" } },
    select: { id: true },
  });
  if (rows.length !== ids.length)
    throw new ServiceError("EMPLOYEE_UNAVAILABLE", 409);
}
export function paginate<T>(rows: T[], query: SoftwareQuery) {
  const total = rows.length,
    page = Math.min(query.page, Math.max(1, Math.ceil(total / query.pageSize)));
  return {
    rows: rows.slice((page - 1) * query.pageSize, page * query.pageSize),
    total,
    query: { ...query, page },
  };
}
export function exportLimit(rows: unknown[]) {
  if (rows.length > 10000) throw new ServiceError("EXPORT_LIMIT", 422);
}
export const personSelect = {
  privacyState: true,
  id: true,
  firstName: true,
  lastName: true,
  status: true,
} satisfies Prisma.EmployeeSelect;
