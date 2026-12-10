import "server-only";
import { assertEmployeeVisible } from "@/server/privacy/access";
import type {
  Prisma,
  PrismaClient,
  ChecklistItem,
} from "@/generated/prisma/client";
import {
  launchChecklistSchema,
  checklistMutationSchema,
  checklistItemMutationSchema,
} from "@/lib/checklist-validation";
import { recordId } from "@/lib/admin-validation";
import { dateOnly, todayInParis } from "@/lib/date-only";
import { serviceAccess, type Actor } from "@/server/auth/service-access";
import {
  actionRoles,
  checklistActive,
  effectiveItemDone,
  itemDeadline,
  itemOverdue,
} from "@/server/checklists/policy";
import {
  employeeActionState,
  evidenceFor,
  realActionState,
} from "@/server/checklists/state";
import { checklistEvent } from "@/server/checklists/events";
import {
  checklistTransaction,
  assertVersion,
  assertActiveChecklistScope,
} from "@/server/checklists/transaction";
import { ServiceError } from "./errors";

export async function checklistLaunchOptions(db: PrismaClient, actor: Actor) {
  await serviceAccess(db, actor, { action: "create", resource: "checklists" });
  return {
    templates: await db.checklistTemplate.findMany({
      where: { isActive: true },
      select: { id: true, name: true, type: true },
      orderBy: { name: "asc" },
    }),
    employees: await db.employee.findMany({
      where: { privacyState: "NORMAL" },
      select: { id: true, firstName: true, lastName: true, status: true },
      orderBy: [{ lastName: "asc" }, { id: "asc" }],
    }),
  };
}
export async function launchChecklist(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = launchChecklistSchema.parse(input);
  return checklistTransaction(db, actor, data.employeeId, async (tx) => {
    await serviceAccess(tx, actor, {
      action: "create",
      resource: "checklists",
    });
    const template = await tx.checklistTemplate.findUnique({
      where: { id: data.templateId },
      include: {
        items: {
          where: { isActive: true },
          orderBy: [{ position: "asc" }, { id: "asc" }],
        },
      },
    });
    const employee = await tx.employee.findUnique({
      where: { id: data.employeeId },
    });
    if (!template?.isActive || !employee)
      throw new ServiceError("NOT_FOUND", 404);
    if (!template.items.some((i) => i.isRequired))
      throw new ServiceError("CHECKLIST_REQUIRED_ITEM", 422);
    if (template.type !== "OTHER" && data.referenceDate !== undefined)
      throw new ServiceError("INVALID_REQUEST", 422);
    const reference =
      template.type === "ONBOARDING"
        ? dateOnly(employee.startDate)
        : template.type === "OFFBOARDING"
          ? dateOnly(employee.endDate)
          : (data.referenceDate ?? null);
    const users = await tx.user.findMany({
      where: {
        isActive: true,
        role: { in: ["ADMIN", "IT_MANAGER", "TECHNICIAN"] },
      },
      select: { id: true, role: true },
    });
    await assertActiveChecklistScope(tx, {
      employeeId: employee.id,
      type: template.type,
      templateId: template.id,
    });
    const checklist = await tx.checklist.create({
      data: {
        title: template.name,
        description: template.description,
        type: template.type,
        templateId: template.id,
        templateVersion: template.version,
        employeeId: employee.id,
        createdById: actor.userId,
        referenceDate: reference ? new Date(reference) : null,
      },
    });
    for (const [position, source] of template.items.entries()) {
      const candidates = users.filter(
        (u) =>
          u.role === source.defaultAssigneeRole &&
          actionRoles(source.actionKey).includes(u.role),
      );
      const due = itemDeadline(reference, source.dueOffsetDays);
      const item = await tx.checklistItem.create({
        data: {
          checklistId: checklist.id,
          label: source.label,
          description: source.description,
          position,
          isRequired: source.isRequired,
          actionKey: source.actionKey,
          dueOffsetDays: source.dueOffsetDays,
          defaultAssigneeRole: source.defaultAssigneeRole,
          dueDate: due ? new Date(due) : null,
          assigneeId: candidates.length === 1 ? candidates[0].id : null,
        },
      });
      if (item.assigneeId)
        await checklistEvent(tx, {
          checklistId: checklist.id,
          itemId: item.id,
          actorId: actor.userId,
          type: "ITEM_ASSIGNED",
          metadata: { assigneeId: item.assigneeId },
        });
    }
    await checklistEvent(tx, {
      checklistId: checklist.id,
      actorId: actor.userId,
      type: "LAUNCHED",
      metadata: {
        templateId: template.id,
        employeeId: employee.id,
        version: template.version,
      },
    });
    return { id: checklist.id };
  });
}
export async function checklistEmployee(
  db: PrismaClient,
  id: string,
  item = false,
) {
  const row = item
    ? await db.checklistItem
        .findUnique({
          where: { id },
          select: { checklist: { select: { employeeId: true } } },
        })
        .then((r) => r?.checklist)
    : await db.checklist.findUnique({
        where: { id },
        select: { employeeId: true },
      });
  if (!row) throw new ServiceError("NOT_FOUND", 404);
  return row.employeeId;
}
export async function assertItemActionAccess(
  tx: Prisma.TransactionClient,
  actor: Actor,
  item: Pick<ChecklistItem, "actionKey">,
) {
  const { user } = await serviceAccess(tx, actor, {
    action: "update",
    resource: "checklists",
  });
  if (!actionRoles(item.actionKey).includes(user.role))
    throw new ServiceError("FORBIDDEN", 403);
  if (item.actionKey === "DEACTIVATE_USER")
    await serviceAccess(
      tx,
      actor,
      { action: "users:set-active", resource: "users" },
      true,
    );
}
/** Evaluate ALL required tasks against current state, including stale action evidence. */
export async function completeChecklistIfReady(
  tx: Prisma.TransactionClient,
  actor: Pick<Actor, "userId">,
  id: string,
  confirmOptional: boolean,
) {
  const row = await tx.checklist.findUniqueOrThrow({
    where: { id },
    include: { items: true },
  });
  if (!checklistActive(row.status)) return;
  const state = await employeeActionState(tx, row.employeeId);
  const done = (i: ChecklistItem) =>
    effectiveItemDone(
      i,
      realActionState(i.actionKey, i.actionEvidence, state).satisfied,
      row.status,
    );
  if (
    !row.items.some((i) => i.isRequired) ||
    row.items.some((i) => i.isRequired && !done(i))
  )
    return;
  if (!confirmOptional && row.items.some((i) => !i.isRequired && !done(i)))
    throw new ServiceError("OPTIONAL_TASKS_REMAIN", 409);
  await tx.checklist.update({
    where: { id },
    data: {
      status: "DONE",
      completedAt: new Date(),
      version: { increment: 1 },
    },
  });
  await checklistEvent(tx, {
    checklistId: id,
    actorId: actor.userId,
    type: "COMPLETED",
  });
}
export async function startChecklistIfNeeded(
  tx: Prisma.TransactionClient,
  actor: Pick<Actor, "userId">,
  id: string,
) {
  const updated = await tx.checklist.updateMany({
    where: { id, status: "PENDING" },
    data: { status: "IN_PROGRESS", startedAt: new Date() },
  });
  if (updated.count)
    await checklistEvent(tx, {
      checklistId: id,
      actorId: actor.userId,
      type: "STARTED",
    });
}
export async function mutateChecklistItem(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = checklistItemMutationSchema.parse(input);
  await serviceAccess(db, actor, { action: "update", resource: "checklists" });
  const employeeId = await checklistEmployee(db, data.id, true);
  return checklistTransaction(
    db,
    actor,
    employeeId,
    async (tx) => {
      const item = await tx.checklistItem.findUnique({
        where: { id: data.id },
        include: { checklist: true },
      });
      assertVersion(item, data.version);
      if (!item || !checklistActive(item.checklist.status))
        throw new ServiceError("CHECKLIST_CLOSED", 409);
      await startChecklistIfNeeded(tx, actor, item.checklistId);
      if (data.operation === "assign" && data.assigneeId) {
        const assignee = await tx.user.findUnique({
          where: { id: data.assigneeId },
          select: { isActive: true, role: true },
        });
        if (
          !assignee?.isActive ||
          !actionRoles(item.actionKey).includes(assignee.role)
        )
          throw new ServiceError("ASSIGNEE_FORBIDDEN", 422);
      }
      let update: Prisma.ChecklistItemUpdateInput = {
        version: { increment: 1 },
      };
      if (data.operation === "check") {
        await assertItemActionAccess(tx, actor, item);
        if (item.actionKey) {
          const state = await employeeActionState(tx, employeeId);
          const evidence = evidenceFor(
            item.actionKey,
            state,
            item.actionEvidence,
          );
          if (!realActionState(item.actionKey, evidence, state).satisfied)
            throw new ServiceError("ACTION_INCOMPLETE", 409);
          update.actionEvidence = evidence;
        }
        update = {
          ...update,
          isDone: true,
          doneAt: new Date(),
          doneBy: { connect: { id: actor.userId } },
        };
      } else if (data.operation === "uncheck") {
        await assertItemActionAccess(tx, actor, item);
        if (!item.isDone) throw new ServiceError("STALE_RECORD", 409);
        update = {
          ...update,
          isDone: false,
          doneAt: null,
          doneBy: { disconnect: true },
        };
      } else if (data.operation === "assign")
        update.assignee = data.assigneeId
          ? { connect: { id: data.assigneeId } }
          : { disconnect: true };
      await tx.checklistItem.update({ where: { id: item.id }, data: update });
      await tx.checklist.update({
        where: { id: item.checklistId },
        data: { version: { increment: 1 } },
      });
      await checklistEvent(tx, {
        checklistId: item.checklistId,
        itemId: item.id,
        actorId: actor.userId,
        type:
          data.operation === "check"
            ? "ITEM_CHECKED"
            : data.operation === "uncheck"
              ? "ITEM_UNCHECKED"
              : data.operation === "assign"
                ? "ITEM_ASSIGNED"
                : "ITEM_COMMENTED",
        ...(data.operation === "uncheck"
          ? { message: data.reason }
          : data.operation === "comment"
            ? { message: data.message }
            : {}),
        metadata: {
          version: item.version + 1,
          ...(data.operation === "assign"
            ? { assigneeId: data.assigneeId }
            : {}),
        },
      });
      if (data.operation === "check")
        await completeChecklistIfReady(
          tx,
          actor,
          item.checklistId,
          data.confirmOptional,
        );
      return { id: item.checklistId };
    },
    data.operation === "assign" && data.assigneeId ? [data.assigneeId] : [],
  );
}
export async function mutateChecklist(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = checklistMutationSchema.parse(input);
  await serviceAccess(db, actor, { action: "update", resource: "checklists" });
  return checklistTransaction(
    db,
    actor,
    await checklistEmployee(db, data.id),
    async (tx) => {
      const row = await tx.checklist.findUnique({
        where: { id: data.id },
        include: { items: true },
      });
      assertVersion(row, data.version);
      if (!row) throw new ServiceError("NOT_FOUND", 404);
      await assertEmployeeVisible(tx, row.employeeId);
      if (data.operation === "reopen") {
        await serviceAccess(tx, actor, {
          action: "checklists:reopen",
          resource: "checklists",
        });
        const item = row.items.find(
          (i) => i.id === data.itemId && i.isRequired,
        );
        if (row.status !== "DONE" || !item)
          throw new ServiceError("INVALID_STATUS_TRANSITION", 409);
        await assertActiveChecklistScope(tx, row);
        await tx.checklistItem.update({
          where: { id: item.id },
          data: {
            isDone: false,
            doneAt: null,
            doneById: null,
            version: { increment: 1 },
          },
        });
        await tx.checklist.update({
          where: { id: row.id },
          data: {
            status: "IN_PROGRESS",
            completedAt: null,
            version: { increment: 1 },
          },
        });
        await checklistEvent(tx, {
          checklistId: row.id,
          actorId: actor.userId,
          itemId: item.id,
          type: "REOPENED",
          message: data.reason,
        });
      } else {
        if (!checklistActive(row.status))
          throw new ServiceError("CHECKLIST_CLOSED", 409);
        if (data.operation === "cancel") {
          await serviceAccess(tx, actor, {
            action: "archive",
            resource: "checklists",
          });
          await tx.checklist.update({
            where: { id: row.id },
            data: {
              status: "CANCELLED",
              cancelledAt: new Date(),
              version: { increment: 1 },
            },
          });
          await checklistEvent(tx, {
            checklistId: row.id,
            actorId: actor.userId,
            type: "CANCELLED",
            message: data.reason,
          });
        } else if (data.operation === "reschedule") {
          await serviceAccess(tx, actor, {
            action: "checklists:reschedule",
            resource: "checklists",
          });
          const employee = await tx.employee.findUniqueOrThrow({
            where: { id: row.employeeId },
            select: { startDate: true, endDate: true },
          });
          const reference =
            row.type === "ONBOARDING"
              ? dateOnly(employee.startDate)
              : row.type === "OFFBOARDING"
                ? dateOnly(employee.endDate)
                : data.referenceDate;
          if (reference !== data.referenceDate)
            throw new ServiceError("STALE_RECORD", 409);
          for (const item of row.items.filter(
            (i) => !i.isDone && i.dueOffsetDays !== null,
          )) {
            const due = itemDeadline(reference, item.dueOffsetDays);
            await tx.checklistItem.update({
              where: { id: item.id },
              data: {
                dueDate: due ? new Date(due) : null,
                version: { increment: 1 },
              },
            });
          }
          await tx.checklist.update({
            where: { id: row.id },
            data: {
              referenceDate: reference ? new Date(reference) : null,
              version: { increment: 1 },
            },
          });
          await checklistEvent(tx, {
            checklistId: row.id,
            actorId: actor.userId,
            type: "RESCHEDULED",
          });
        } else {
          await startChecklistIfNeeded(tx, actor, row.id);
          await tx.checklist.update({
            where: { id: row.id },
            data: { version: { increment: 1 } },
          });
        }
      }
      return { id: row.id };
    },
    [],
    [data.id],
  );
}
export async function checklistDetail(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const id = recordId.parse(input);
  return db.$transaction(
    async (tx) => {
      const { user } = await serviceAccess(tx, actor, {
        action: "read",
        resource: "checklists",
      });
      const row = await tx.checklist.findUnique({
        where: { id },
        include: {
          employee: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              status: true,
              updatedAt: true,
              startDate: true,
              endDate: true,
            },
          },
          items: {
            orderBy: [{ position: "asc" }, { id: "asc" }],
            include: {
              assignee: {
                select: {
                  id: true,
                  name: true,
                  isActive: true,
                  role: true,
                  erasedAt: true,
                },
              },
              doneBy: { select: { name: true, erasedAt: true } },
            },
          },
          events: {
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            include: { actor: { select: { name: true, erasedAt: true } } },
          },
        },
      });
      if (!row) throw new ServiceError("NOT_FOUND", 404);
      await assertEmployeeVisible(tx, row.employeeId);
      const hidden = new Set(
        (
          await tx.privacyOperationItem.findMany({
            where: {
              kind: { in: ["ChecklistItem", "ChecklistEvent"] },
              entityId: {
                in: [
                  ...row.items.map((i) => i.id),
                  ...row.events.map((e) => e.id),
                ],
              },
            },
            select: { entityId: true },
          })
        ).map((i) => i.entityId),
      );
      const person = <T extends { name: string; erasedAt: Date | null }>(
        u: T | null,
      ): T | null => (u?.erasedAt ? { ...u, name: "Dossier effacé" } : u);
      for (const i of row.items) {
        i.assignee = person(i.assignee);
        i.doneBy = person(i.doneBy);
        if (hidden.has(i.id)) {
          i.label = "Tâche archivée";
          i.description = null;
          i.comment = null;
          i.actionEvidence = null;
        }
      }
      for (const e of row.events) {
        e.actor = person(e.actor);
        if (hidden.has(e.id)) {
          e.message = null;
          e.metadata = {};
        }
      }
      const state = await employeeActionState(tx, row.employeeId),
        today = todayInParis();
      const items = row.items.map((i) => {
        const real = realActionState(i.actionKey, i.actionEvidence, state);
        const done = effectiveItemDone(i, real.satisfied, row.status);
        return {
          ...i,
          real,
          done,
          discrepancy: i.isDone && !real.satisfied,
          overdue: itemOverdue(dateOnly(i.dueDate), done, row.status, today),
          canAct: actionRoles(i.actionKey).includes(user.role),
        };
      });
      const assignees = await tx.user.findMany({
        where: {
          isActive: true,
          role: { in: ["ADMIN", "IT_MANAGER", "TECHNICIAN"] },
        },
        select: { id: true, name: true, role: true },
        orderBy: { name: "asc" },
      });
      const currentReferenceDate =
        row.type === "ONBOARDING"
          ? dateOnly(row.employee.startDate)
          : row.type === "OFFBOARDING"
            ? dateOnly(row.employee.endDate)
            : dateOnly(row.referenceDate);
      // Reference-date exception is confined to this checklist DTO.
      const { startDate: _start, endDate: _end, ...employee } = row.employee;
      void _start;
      void _end;
      return {
        ...row,
        employee,
        items,
        assignees,
        currentReferenceDate,
        dateChanged: dateOnly(row.referenceDate) !== currentReferenceDate,
        state,
        role: user.role,
      };
    },
    { isolationLevel: "RepeatableRead", timeout: 20000 },
  );
}
