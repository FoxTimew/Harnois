import "server-only";
import type { PrismaClient, Prisma } from "@/generated/prisma/client";
import { executeChecklistSchema } from "@/lib/checklist-validation";
import { serviceAccess, type Actor } from "@/server/auth/service-access";
import {
  assertMailConfigured,
  sendEmail,
  type EmailSender,
} from "@/server/mail";
import { getServerEnv } from "@/server/env";
import { consumeRateLimit, privateRateKey } from "@/server/auth/rate-limit";
import { checklistTransaction, assertVersion } from "./transaction";
import { checklistActive } from "./policy";
import {
  employeeActionState,
  realActionState,
  type Evidence,
  evidenceSchema,
} from "./state";
import { checklistEvent } from "./events";
import {
  checklistEmployee,
  assertItemActionAccess,
  completeChecklistIfReady,
  startChecklistIfNeeded,
} from "@/server/services/checklists";
import {
  closeAssignmentInTransaction,
  assignEquipmentInTransaction,
} from "@/server/services/equipment-assignments";
import {
  revokeLicenseRows,
  grantLicensesInTransaction,
} from "@/server/services/licenses";
import {
  revokeAccessRows,
  grantAccountAccessesInTransaction,
} from "@/server/services/account-accesses";
import { mutateUserInTransaction } from "@/server/services/users";
import { insertInvitation } from "@/server/services/invitations";
import { ServiceError } from "@/server/services/errors";

async function markActionDone(
  tx: Prisma.TransactionClient,
  actor: Actor,
  itemId: string,
  evidence: Evidence,
  confirmOptional: boolean,
) {
  const item = await tx.checklistItem.findUniqueOrThrow({
    where: { id: itemId },
    include: { checklist: true },
  });
  if (!item.actionKey || !checklistActive(item.checklist.status))
    throw new ServiceError("CHECKLIST_CLOSED", 409);
  const state = await employeeActionState(tx, item.checklist.employeeId);
  if (!realActionState(item.actionKey, evidence, state).satisfied)
    throw new ServiceError("ACTION_INCOMPLETE", 409);
  await startChecklistIfNeeded(tx, actor, item.checklistId);
  await tx.checklistItem.update({
    where: { id: item.id },
    data: {
      isDone: true,
      doneAt: new Date(),
      doneById: actor.userId,
      actionEvidence: evidence,
      version: { increment: 1 },
    },
  });
  await tx.checklist.update({
    where: { id: item.checklistId },
    data: { version: { increment: 1 } },
  });
  await checklistEvent(tx, {
    checklistId: item.checklistId,
    itemId,
    actorId: actor.userId,
    type: "ACTION_EXECUTED",
    metadata: { actionKey: item.actionKey },
  });
  await checklistEvent(tx, {
    checklistId: item.checklistId,
    itemId,
    actorId: actor.userId,
    type: "ITEM_CHECKED",
  });
  await completeChecklistIfReady(tx, actor, item.checklistId, confirmOptional);
}
export async function executeChecklistAction(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
  mail?: EmailSender,
) {
  const data = executeChecklistSchema.parse(input);
  await serviceAccess(db, actor, { action: "update", resource: "checklists" });
  const employeeId = await checklistEmployee(db, data.id, true);
  const pending = await checklistTransaction(
    db,
    actor,
    employeeId,
    async (tx) => {
      const item = await tx.checklistItem.findUnique({
        where: { id: data.id },
        include: { checklist: true },
      });
      assertVersion(item, data.version);
      if (!item?.actionKey || !checklistActive(item.checklist.status))
        throw new ServiceError("CHECKLIST_CLOSED", 409);
      await assertItemActionAccess(tx, actor, item);
      const evidence: Evidence = { at: new Date().toISOString() };
      switch (item.actionKey) {
        case "RETURN_ALL_EQUIPMENT": {
          const rows = await tx.equipmentAssignment.findMany({
            where: { employeeId, returnedAt: null },
            select: { id: true, equipmentId: true },
            orderBy: { equipmentId: "asc" },
          });
          const returns = data.returns ?? [];
          if (
            returns.length !== rows.length ||
            new Set(returns.map((r) => r.assignmentId)).size !== rows.length ||
            rows.some((r) => !returns.some((i) => i.assignmentId === r.id))
          )
            throw new ServiceError("STALE_RECORD", 409);
          for (const row of rows)
            await closeAssignmentInTransaction(
              tx,
              actor,
              returns.find((r) => r.assignmentId === row.id),
            );
          break;
        }
        case "REVOKE_ALL_LICENSES":
          await revokeLicenseRows(tx, actor, { employeeId });
          break;
        case "REVOKE_ALL_ACCESSES":
          await revokeAccessRows(tx, actor, { employeeId });
          break;
        case "DEACTIVATE_USER": {
          const target = await tx.user.findUnique({
            where: { employeeId },
            select: { id: true },
          });
          if (target)
            await mutateUserInTransaction(tx, actor, {
              operation: "active",
              userId: target.id,
              isActive: false,
            });
          break;
        }
        case "ASSIGN_EQUIPMENT": {
          if (
            !data.assignments?.length ||
            new Set(data.assignments.map((a) => a.equipmentId)).size !==
              data.assignments.length
          )
            throw new ServiceError("INVALID_REQUEST", 422);
          evidence.ids = [];
          for (const a of [...data.assignments].sort((a, b) =>
            a.equipmentId.localeCompare(b.equipmentId),
          ))
            evidence.ids.push(
              (
                await assignEquipmentInTransaction(tx, actor, {
                  ...a,
                  employeeId,
                })
              ).id,
            );
          break;
        }
        case "GRANT_LICENSES":
          evidence.ids = (
            await grantLicensesInTransaction(tx, actor, {
              subscriptionId: data.subscriptionId,
              employeeIds: [employeeId],
            })
          ).ids;
          break;
        case "GRANT_ACCOUNT_ACCESSES":
          evidence.ids = (
            await grantAccountAccessesInTransaction(tx, actor, {
              accountId: data.accountId,
              employeeIds: [employeeId],
              role: data.accessRole ?? "",
            })
          ).ids;
          break;
        case "INVITE_EMPLOYEE": {
          const state = await employeeActionState(tx, employeeId);
          if (state.user?.isActive) break;
          const employee = await tx.employee.findUniqueOrThrow({
            where: { id: employeeId },
            select: { email: true, status: true },
          });
          if (employee.status === "LEFT")
            throw new ServiceError("EMPLOYEE_UNAVAILABLE", 409);
          if (!mail) assertMailConfigured(getServerEnv());
          if (
            !(await consumeRateLimit(
              tx,
              privateRateKey("admin-invitations", actor.userId),
              10,
              60,
            ))
          )
            throw new ServiceError("RATE_LIMITED", 429);
          // Confirm optional-task closure BEFORE the transport can run outside the transaction.
          if (
            !data.confirmOptional &&
            item.isRequired &&
            (await tx.checklistItem.count({
              where: {
                checklistId: item.checklistId,
                isRequired: false,
                isDone: false,
              },
            }))
          )
            throw new ServiceError("OPTIONAL_TASKS_REMAIN", 409);
          const sent = await insertInvitation(
            tx,
            { email: employee.email, employeeId, role: "EMPLOYEE" },
            actor.userId,
          );
          await tx.checklistItem.update({
            where: { id: item.id },
            data: {
              version: { increment: 1 },
              actionEvidence: {
                invitationId: sent.invitation.id,
                mailAccepted: false,
                at: evidence.at!,
              },
            },
          });
          await tx.checklist.update({
            where: { id: item.checklistId },
            data: { version: { increment: 1 } },
          });
          return {
            id: item.checklistId,
            mail: {
              invitationId: sent.invitation.id,
              email: sent.invitation.email,
              token: sent.token,
            },
          };
        }
      }
      await markActionDone(tx, actor, item.id, evidence, data.confirmOptional);
      return { id: item.checklistId, mail: null };
    },
  );
  if (pending.mail) {
    // Neither token nor address is returned to the browser or written to an event/log.
    await (mail ?? sendEmail)({
      to: pending.mail.email,
      template: "invitation",
      url: `${getServerEnv().BETTER_AUTH_URL}/invitation/${pending.mail.token}`,
    });
    await checklistTransaction(db, actor, employeeId, async (tx) => {
      const item = await tx.checklistItem.findUniqueOrThrow({
        where: { id: data.id },
        include: { checklist: true },
      });
      const evidence = evidenceSchema.safeParse(item.actionEvidence);
      if (
        !checklistActive(item.checklist.status) ||
        !evidence.success ||
        evidence.data.invitationId !== pending.mail!.invitationId
      )
        return;
      await assertItemActionAccess(tx, actor, item);
      await markActionDone(
        tx,
        actor,
        item.id,
        { ...evidence.data, mailAccepted: true },
        data.confirmOptional,
      );
    });
  }
  return { id: pending.id };
}

export async function checklistActionOptions(db: PrismaClient, actor: Actor) {
  const { user } = await serviceAccess(db, actor, {
    action: "update",
    resource: "checklists",
  });
  const equipment = await db.equipment.findMany({
    where: { status: "IN_STOCK", condition: { not: "DAMAGED" } },
    select: { id: true, name: true, inventoryNumber: true, condition: true },
    orderBy: { inventoryNumber: "asc" },
  });
  const subscriptions =
    user.role === "TECHNICIAN"
      ? []
      : await db.subscription.findMany({
          select: {
            id: true,
            plan: {
              select: { name: true, software: { select: { name: true } } },
            },
          },
          orderBy: { id: "asc" },
        });
  const accounts =
    user.role === "TECHNICIAN"
      ? []
      : await db.softwareAccount.findMany({
          where: { status: "ACTIVE" },
          select: {
            id: true,
            identifier: true,
            software: { select: { name: true } },
          },
          orderBy: { identifier: "asc" },
        });
  return { equipment, subscriptions, accounts };
}
