import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { lockInventory, lockEmployeeChecklists } from "@/server/locks";
import {
  lockUsers,
  serviceAccess,
  type Actor,
} from "@/server/auth/service-access";
import { ServiceError } from "@/server/services/errors";
export async function checklistTransaction<T>(
  db: PrismaClient,
  actor: Actor,
  employeeId: string,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  extraUsers: string[] = [],
  extraChecklists: string[] = [],
) {
  try {
    return await db.$transaction(
      async (tx) => {
        await lockInventory(tx);
        const linked = await tx.user.findUnique({
          where: { employeeId },
          select: { id: true },
        });
        await lockUsers(tx, [
          actor.userId,
          ...extraUsers,
          ...(linked ? [linked.id] : []),
        ]);
        await serviceAccess(tx, actor, {
          action: "update",
          resource: "checklists",
        });
        await lockEmployeeChecklists(tx, [employeeId], extraChecklists);
        return work(tx);
      },
      { timeout: 30000 },
    );
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "P2002") {
      const target =
        "meta" in e &&
        e.meta &&
        typeof e.meta === "object" &&
        "target" in e.meta
          ? e.meta.target
          : null;
      if (
        (Array.isArray(target) && target.includes("employeeId")) ||
        (typeof target === "string" && target.startsWith("Checklist_active_"))
      )
        throw new ServiceError("ACTIVE_CHECKLIST_EXISTS", 409);
    }
    throw e;
  }
}
export function assertVersion(
  row: { version: number } | null,
  version: number,
) {
  if (!row || row.version !== version)
    throw new ServiceError("STALE_RECORD", 409);
}

/** The shared staff/employee lock makes this check atomic with the write; indexes remain the DB guarantee. */
export async function assertActiveChecklistScope(
  tx: Prisma.TransactionClient,
  row: {
    employeeId: string;
    type: "ONBOARDING" | "OFFBOARDING" | "OTHER";
    templateId: string | null;
    id?: string;
  },
) {
  const existing = await tx.checklist.findFirst({
    where: {
      employeeId: row.employeeId,
      type: row.type,
      status: { in: ["PENDING", "IN_PROGRESS"] },
      ...(row.type === "OTHER" ? { templateId: row.templateId } : {}),
      ...(row.id ? { id: { not: row.id } } : {}),
    },
    select: { id: true },
  });
  if (existing) throw new ServiceError("ACTIVE_CHECKLIST_EXISTS", 409);
}
