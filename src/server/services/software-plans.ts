import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { planMutationSchema } from "@/lib/software-validation";
import type { Actor } from "@/server/auth/service-access";
import { softwareTransaction, checkVersion } from "./software-common";
import { writeAudit } from "./audit";
import { ServiceError } from "./errors";
export async function mutatePlan(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = planMutationSchema.parse(input);
  return softwareTransaction(
    db,
    actor,
    {
      action:
        data.operation === "delete" ? "archive" : data.id ? "update" : "create",
      resource: "software",
    },
    async (tx) => {
      const old = data.id
        ? await tx.softwarePlan.findUnique({ where: { id: data.id } })
        : null;
      if (data.id) checkVersion(old, data.updatedAt);
      if (old && old.softwareId !== data.fields.softwareId)
        throw new ServiceError("SOFTWARE_IMMUTABLE", 409);
      if (!(await tx.software.count({ where: { id: data.fields.softwareId } })))
        throw new ServiceError("NOT_FOUND", 404);
      if (data.operation === "delete") {
        if (!old) throw new ServiceError("NOT_FOUND", 404);
        if (await tx.subscription.count({ where: { planId: old.id } }))
          throw new ServiceError("REFERENCE_IN_USE", 409);
        await tx.softwarePlan.delete({ where: { id: old.id } });
        await writeAudit(tx, {
          action: "SOFTWARE_PLAN_DELETED",
          userId: actor.userId,
          entityType: "SoftwarePlan",
          entityId: old.id,
          changes: {},
        });
        return { id: old.id };
      }
      const saved = old
        ? await tx.softwarePlan.update({
            where: { id: old.id },
            data: data.fields,
          })
        : await tx.softwarePlan.create({ data: data.fields });
      await writeAudit(tx, {
        action: old ? "SOFTWARE_PLAN_UPDATED" : "SOFTWARE_PLAN_CREATED",
        userId: actor.userId,
        entityType: "SoftwarePlan",
        entityId: saved.id,
        changes: { fields: Object.keys(data.fields) },
      });
      return { id: saved.id };
    },
  );
}
