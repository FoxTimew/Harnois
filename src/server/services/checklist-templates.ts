import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { templateSchema } from "@/lib/checklist-validation";
import { recordId } from "@/lib/admin-validation";
import {
  serviceAccess,
  lockUsers,
  type Actor,
} from "@/server/auth/service-access";
import { lockStaff } from "@/server/locks";
import { actionRoles } from "@/server/checklists/policy";
import { writeAudit } from "./audit";
import { ServiceError } from "./errors";

export async function listChecklistTemplates(db: PrismaClient, actor: Actor) {
  await serviceAccess(db, actor, {
    action: "read",
    resource: "checklistTemplates",
  });
  return db.checklistTemplate.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { checklists: true } } },
  });
}
export async function checklistTemplateDetail(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const id = recordId.parse(input);
  await serviceAccess(db, actor, {
    action: "read",
    resource: "checklistTemplates",
  });
  const row = await db.checklistTemplate.findUnique({
    where: { id },
    include: { items: { orderBy: [{ position: "asc" }, { id: "asc" }] } },
  });
  if (!row) throw new ServiceError("NOT_FOUND", 404);
  return row;
}
export async function saveChecklistTemplate(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = templateSchema.parse(input);
  for (const item of data.items)
    if (
      item.defaultAssigneeRole &&
      !actionRoles(item.actionKey).includes(item.defaultAssigneeRole)
    )
      throw new ServiceError("ASSIGNEE_FORBIDDEN", 422);
  try {
    return await db.$transaction(async (tx) => {
      await lockStaff(tx);
      await lockUsers(tx, [actor.userId]);
      await serviceAccess(tx, actor, {
        action: data.id ? "update" : "create",
        resource: "checklistTemplates",
      });
      const old = data.id
        ? await tx.checklistTemplate.findUnique({
            where: { id: data.id },
            include: { items: { select: { id: true } } },
          })
        : null;
      if (data.id && (!old || old.version !== data.version))
        throw new ServiceError("STALE_RECORD", 409);
      const oldIds = new Set(old?.items.map((i) => i.id));
      if (data.items.some((i) => i.id && !oldIds.has(i.id)))
        throw new ServiceError("INVALID_REQUEST", 422);
      const fields = {
        name: data.name,
        type: data.type,
        description: data.description || null,
        isActive: data.isActive,
      };
      const row = old
        ? await tx.checklistTemplate.update({
            where: { id: old.id },
            data: { ...fields, version: { increment: 1 } },
          })
        : await tx.checklistTemplate.create({ data: fields });
      // Archive omitted items; preserve previous snapshots and all template records.
      await tx.checklistTemplateItem.updateMany({
        where: {
          templateId: row.id,
          id: { notIn: data.items.flatMap((i) => (i.id ? [i.id] : [])) },
        },
        data: { isActive: false },
      });
      for (const [position, { id, ...item }] of data.items.entries()) {
        const fields = {
          ...item,
          position,
          description: item.description || null,
        };
        if (id)
          await tx.checklistTemplateItem.update({
            where: { id },
            data: fields,
          });
        else
          await tx.checklistTemplateItem.create({
            data: { ...fields, templateId: row.id },
          });
      }
      await writeAudit(tx, {
        action: "CHECKLIST_TEMPLATE_SAVED",
        userId: actor.userId,
        entityType: "ChecklistTemplate",
        entityId: row.id,
        changes: {
          version: row.version,
          count: data.items.filter((i) => i.isActive).length,
        },
      });
      return { id: row.id };
    });
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "P2002")
      throw new ServiceError("DUPLICATE_REFERENCE", 409);
    throw e;
  }
}
