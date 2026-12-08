import "server-only";
import type { Prisma, ChecklistEventType } from "@/generated/prisma/client";
import {
  checklistEventMetadata,
  type ChecklistEventMetadata,
} from "@/lib/checklist-events";
import { writeAudit } from "@/server/services/audit";
import { checklistNotifications } from "@/server/notifications/events";
/** Domain event and notification are committed in the same transaction. */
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
  const event = await tx.checklistEvent.create({
    data: { ...input, metadata },
  });
  await checklistNotifications(tx, event);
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
