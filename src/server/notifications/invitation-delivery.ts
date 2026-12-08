import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { lockStaff, lockEmployeeChecklists } from "@/server/locks";
import { lockUsers } from "@/server/auth/service-access";
import { evidenceSchema } from "@/server/checklists/state";
import { markActionDone } from "@/server/checklists/actions";
import { checklistActive } from "@/server/checklists/policy";

export async function finalizeInvitationDelivery(
  tx: Prisma.TransactionClient,
  invitationId: string,
  notificationId: string,
  leaseToken: string,
) {
  await lockStaff(tx);
  const invitation = await tx.invitation.findUnique({
    where: { id: invitationId },
  });
  if (
    !invitation?.employeeId ||
    !invitation.invitedById ||
    invitation.revokedAt ||
    invitation.acceptedAt ||
    invitation.expiresAt <= new Date()
  )
    return;
  await lockUsers(tx, [invitation.invitedById]);
  await lockEmployeeChecklists(tx, [invitation.employeeId]);
  // Fence the finalizer as well as the queue update: an expired sender cannot mutate a task.
  if (
    !(await tx.notification.findFirst({
      where: {
        id: notificationId,
        status: "PROCESSING",
        leaseToken,
        leaseExpiresAt: { gt: new Date() },
      },
    }))
  )
    return;
  const actor = await tx.user.findUnique({
    where: { id: invitation.invitedById },
  });
  if (!actor?.isActive || !["ADMIN", "IT_MANAGER"].includes(actor.role)) return;
  const items = await tx.checklistItem.findMany({
    where: {
      checklist: {
        employeeId: invitation.employeeId,
        status: { in: ["PENDING", "IN_PROGRESS"] },
      },
      actionKey: "INVITE_EMPLOYEE",
      isDone: false,
      actionEvidence: { path: ["invitationId"], equals: invitationId },
    },
    include: { checklist: true },
  });
  for (const item of items) {
    const parsed = evidenceSchema.safeParse(item.actionEvidence);
    if (
      !parsed.success ||
      parsed.data.queuedVersion !== item.version ||
      !checklistActive(item.checklist.status)
    )
      continue;
    const evidence = { ...parsed.data, mailAccepted: true };
    // A changed optional task requires an explicit new confirmation; preserve accepted evidence.
    if (
      !evidence.confirmOptional &&
      (await tx.checklistItem.count({
        where: {
          checklistId: item.checklistId,
          isRequired: false,
          isDone: false,
        },
      }))
    ) {
      await tx.checklistItem.update({
        where: { id: item.id },
        data: { actionEvidence: evidence, version: { increment: 1 } },
      });
      continue;
    }
    await markActionDone(
      tx,
      { userId: actor.id },
      item.id,
      evidence,
      evidence.confirmOptional ?? false,
    );
  }
}
