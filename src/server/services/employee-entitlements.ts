import "server-only";
import { lockEmployeeChecklists } from "@/server/locks";
import type { PrismaClient } from "@/generated/prisma/client";
import { departureEntitlementsSchema } from "@/lib/software-validation";
import { serviceAccess, type Actor } from "@/server/auth/service-access";
import { softwareTransaction } from "./software-common";
import { revokeLicenseRows } from "./licenses";
import { revokeAccessRows } from "./account-accesses";
import { writeAudit } from "./audit";
import { ServiceError } from "./errors";
export async function revokeEmployeeEntitlements(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = departureEntitlementsSchema.parse(input);
  return softwareTransaction(
    db,
    actor,
    { action: "archive", resource: "licenses" },
    async (tx) => {
      await lockEmployeeChecklists(tx, [data.employeeId]);
      if (data.kind !== "licenses")
        await serviceAccess(tx, actor, {
          action: "archive",
          resource: "accounts",
        });
      const employee = await tx.employee.findUnique({
        where: { id: data.employeeId },
        select: { status: true },
      });
      if (!employee) throw new ServiceError("NOT_FOUND", 404);
      // Recompute the complete current set under the departure/grant lock; no browser IDs.
      const currentLicenses =
        data.kind === "accesses"
          ? []
          : await tx.license.findMany({
              where: { employeeId: data.employeeId, revokedAt: null },
              select: {
                subscription: {
                  select: {
                    plan: {
                      select: {
                        name: true,
                        software: { select: { name: true } },
                      },
                    },
                  },
                },
              },
            });
      const currentAccesses =
        data.kind === "licenses"
          ? []
          : await tx.accountAccess.findMany({
              where: { employeeId: data.employeeId, revokedAt: null },
              select: {
                account: {
                  select: {
                    identifier: true,
                    software: { select: { name: true } },
                  },
                },
              },
            });
      const licenses =
        data.kind === "accesses"
          ? 0
          : await revokeLicenseRows(tx, actor, { employeeId: data.employeeId });
      const accesses =
        data.kind === "licenses"
          ? 0
          : await revokeAccessRows(tx, actor, { employeeId: data.employeeId });
      await writeAudit(tx, {
        action: "EMPLOYEE_ENTITLEMENTS_REVOKED",
        userId: actor.userId,
        entityType: "Employee",
        entityId: data.employeeId,
        changes: { licenses, accesses },
      });
      return {
        licenses,
        accesses,
        checklist: [
          ...currentLicenses.map(
            ({ subscription: { plan } }) =>
              `Licence · ${plan.software.name} · ${plan.name}`,
          ),
          ...currentAccesses.map(
            ({ account }) =>
              `Accès · ${account.software.name} · ${account.identifier}`,
          ),
        ],
      };
    },
  );
}
