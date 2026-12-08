import "server-only";
import type { Prisma, ChecklistEventType } from "@/generated/prisma/client";
import {
  checklistEventMetadata,
  type ChecklistEventMetadata,
} from "@/lib/checklist-events";
import { writeAudit } from "@/server/services/audit";
/** Durable domain events; phase 11 will consume the named assignment/overdue events. */
export async function checklistEvent(
  tx: Prisma.TransactionClient,
  input: {
    checklistId: string;
    itemId?: string;
    actorId?: string;
    type: ChecklistEventType;
    metadata?: ChecklistEventMetadata;
    message?: string;
    dedupeKey?: string;
  },
) {
  const metadata = checklistEventMetadata.parse({
    ...input.metadata,
    ...(input.type === "ITEM_ASSIGNED"
      ? { event: "checklist.item_assigned" }
      : {}),
    ...(input.type === "ITEM_OVERDUE"
      ? { event: "checklist.item_overdue" }
      : {}),
  });
  if (
    input.dedupeKey &&
    (await tx.checklistEvent.findUnique({
      where: { dedupeKey: input.dedupeKey },
    }))
  )
    return;
  await tx.checklistEvent.create({ data: { ...input, metadata } });
  if (input.type !== "ITEM_COMMENTED")
    await writeAudit(tx, {
      action: `CHECKLIST_${input.type}`,
      userId: input.actorId,
      entityType: "Checklist",
      entityId: input.checklistId,
      changes: {
        ...metadata,
        ...(input.itemId ? { itemId: input.itemId } : {}),
      },
    });
}
