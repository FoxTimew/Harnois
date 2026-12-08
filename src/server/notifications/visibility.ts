import "server-only";
import type { Prisma } from "@/generated/prisma/client";
/** Filtering is performed in SQL before pagination/counting. No stale-role payload is returned. */
export function recipientScope(user: {
  id: string;
  role: string;
  employeeId: string | null;
}): Prisma.NotificationWhereInput {
  return {
    userId: user.id,
    channel: "IN_APP",
    status: "SENT",
    OR: [
      {
        event: {
          in: ["FACTOR_ADDED", "FACTOR_REMOVED", "RECOVERY_USED", "MFA_RESET"],
        },
      },
      ...(user.role === "EMPLOYEE"
        ? user.employeeId
          ? [
              {
                event: { in: ["TICKET_COMMENTED", "TICKET_STATUS_CHANGED"] },
                entityId: { in: [] as string[] },
              },
            ]
          : []
        : [
            { event: { startsWith: "TICKET_" } },
            { event: { startsWith: "CHECKLIST_" } },
          ]),
      ...(["ADMIN", "IT_MANAGER"].includes(user.role)
        ? [{ event: "DAILY_DIGEST" }]
        : []),
    ],
  };
}
export async function visibleScope(
  tx: Prisma.TransactionClient,
  user: { id: string; role: string; employeeId: string | null },
) {
  const scope = recipientScope(user);
  if (user.role === "EMPLOYEE" && user.employeeId) {
    const tickets = await tx.ticket.findMany({
      where: { requesterId: user.employeeId },
      select: { id: true },
    });
    scope.OR![1] = {
      event: { in: ["TICKET_COMMENTED", "TICKET_STATUS_CHANGED"] },
      entityId: { in: tickets.map((t) => t.id) },
    };
  }
  return scope;
}
