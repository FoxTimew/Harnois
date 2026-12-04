import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { recordId } from "@/lib/admin-validation";
import {
  serviceAccess,
  lockUsers,
  type Actor,
} from "@/server/auth/service-access";
import { checklistDetail } from "./checklists";
import { renderChecklist } from "@/server/pdf/checklist";
import { writeAudit } from "./audit";
export async function exportChecklist(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const id = recordId.parse(input);
  await serviceAccess(db, actor, {
    action: "checklists:export",
    resource: "checklists",
  });
  const data = await checklistDetail(db, actor, id),
    pdf = await renderChecklist(data);
  await db.$transaction(async (tx) => {
    await lockUsers(tx, [actor.userId]);
    await serviceAccess(tx, actor, {
      action: "checklists:export",
      resource: "checklists",
    });
    await writeAudit(tx, {
      action: "CHECKLIST_EXPORTED",
      userId: actor.userId,
      entityType: "Checklist",
      entityId: id,
      changes: { count: data.items.length },
    });
  });
  return pdf;
}
