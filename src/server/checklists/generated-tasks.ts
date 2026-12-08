import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { Actor } from "@/server/auth/service-access";
import { todayInParis } from "@/lib/date-only";
import { checklistEvent } from "./events";
/** Called under employee/checklist locks BEFORE completing any checklist action. */
export async function generateProviderTask(
  tx: Prisma.TransactionClient,
  actor: Actor,
  source: {
    employeeId: string;
    licenseId?: string;
    accessId?: string;
    software: string;
  },
) {
  const checklist = await tx.checklist.findFirst({
    where: {
      employeeId: source.employeeId,
      type: "OFFBOARDING",
      status: { in: ["PENDING", "IN_PROGRESS"] },
    },
    select: { id: true },
  });
  if (!checklist) return;
  const where = {
    checklistId: checklist.id,
    ...(source.licenseId
      ? { sourceLicenseId: source.licenseId }
      : { sourceAccessId: source.accessId! }),
  };
  if (await tx.checklistItem.findFirst({ where, select: { id: true } })) return;
  const last = await tx.checklistItem.aggregate({
    where: { checklistId: checklist.id },
    _max: { position: true },
  });
  const item = await tx.checklistItem.create({
    data: {
      ...where,
      label: `Libérer ${source.software} chez l’éditeur (${source.licenseId ? "licence" : "accès"})`,
      description:
        "Retiré dans Harnois. Confirmez la libération chez l’éditeur ; aucune action externe n’est automatique.",
      position: (last._max.position ?? -1) + 1,
      isRequired: true,
      assigneeId: actor.userId,
      dueDate: new Date(todayInParis()),
    },
  });
  await tx.checklist.update({
    where: { id: checklist.id },
    data: { version: { increment: 1 } },
  });
  await checklistEvent(tx, {
    checklistId: checklist.id,
    itemId: item.id,
    actorId: actor.userId,
    type: "ITEM_GENERATED",
    metadata: {
      ...(source.licenseId
        ? { sourceLicenseId: source.licenseId }
        : { sourceAccessId: source.accessId! }),
    },
  });
  await checklistEvent(tx, {
    checklistId: checklist.id,
    itemId: item.id,
    actorId: actor.userId,
    type: "ITEM_ASSIGNED",
    metadata: { assigneeId: actor.userId },
  });
}
