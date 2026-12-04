import "server-only";
import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { recordId } from "@/lib/admin-validation";
import { lockStaff } from "@/server/locks";
import { serviceAccess, type Actor } from "@/server/auth/service-access";
import {
  employeeFields,
  lockEmployeeChanges,
  validateEmployeeChanges,
  persistEmployeeChanges,
  type EmployeeChange,
} from "./employees";
import { ServiceError } from "./errors";
export const checklistEmployeeStatusSchema = z
  .object({
    id: recordId,
    version: z.number().int().positive(),
    employeeUpdatedAt: z.iso.datetime(),
    confirmed: z.literal(true),
    immediateDepartureConfirmed: z.boolean().default(false),
    deactivateAccount: z.boolean().default(false),
  })
  .strict();
/** Explicit UI confirmation, same phase-04 validators/persistence and same transaction. */
export async function transitionChecklistEmployee(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = checklistEmployeeStatusSchema.parse(input);
  return db.$transaction(
    async (tx) => {
      await lockStaff(tx);
      await serviceAccess(tx, actor, {
        action: "update",
        resource: "employees",
      });
      const checklist = await tx.checklist.findUnique({
        where: { id: data.id },
      });
      if (
        !checklist ||
        checklist.status !== "DONE" ||
        checklist.type === "OTHER" ||
        checklist.version !== data.version
      )
        throw new ServiceError("STALE_RECORD", 409);
      const before = await tx.employee.findUniqueOrThrow({
        where: { id: checklist.employeeId },
      });
      if (before.updatedAt.toISOString() !== data.employeeUpdatedAt)
        throw new ServiceError("STALE_RECORD", 409);
      if (checklist.type === "ONBOARDING" && before.status !== "ONBOARDING")
        throw new ServiceError("INVALID_STATUS_TRANSITION", 409);
      if (
        checklist.type === "OFFBOARDING" &&
        !["ACTIVE", "OFFBOARDING"].includes(before.status)
      )
        throw new ServiceError("INVALID_STATUS_TRANSITION", 409);
      const change: EmployeeChange = {
        id: before.id,
        before,
        fields: {
          ...employeeFields(before),
          status: checklist.type === "ONBOARDING" ? "ACTIVE" : "LEFT",
        },
      };
      if (change.fields.status !== "LEFT" && data.deactivateAccount)
        throw new ServiceError("INVALID_REQUEST", 422);
      await lockEmployeeChanges(tx, actor, [change]);
      await tx.$queryRaw`SELECT id FROM "Checklist" WHERE id=${checklist.id} FOR UPDATE`;
      await validateEmployeeChanges(tx, actor, [change], data);
      await persistEmployeeChanges(tx, actor, [change], data.deactivateAccount);
      return { id: checklist.id };
    },
    { timeout: 30000 },
  );
}
