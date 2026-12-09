import "server-only";
import { randomUUID } from "node:crypto";
import type {
  Prisma,
  TicketEvent,
  ChecklistEvent,
} from "@/generated/prisma/client";
import { enqueue } from "./enqueue";
import type { NotificationPayload } from "@/lib/notifications";
import { getServerEnv, type ServerEnv } from "@/server/env";
import type { EmailMessage } from "@/server/mail";

export async function ticketNotifications(
  tx: Prisma.TransactionClient,
  event: TicketEvent,
) {
  if (
    event.type === "COMMENTED" &&
    (event.metadata as { isInternal?: boolean }).isInternal
  )
    return;
  const ticket = await tx.ticket.findUniqueOrThrow({
    where: { id: event.ticketId },
    include: { requester: { select: { user: { select: { id: true } } } } },
  });
  const payload: NotificationPayload = {
    event: "TICKET_CREATED",
    entityId: ticket.id,
    number: ticket.number,
    priority: ticket.priority,
    ticketType: ticket.type,
    dueAt: ticket.dueAt?.toISOString(),
    at: event.createdAt.toISOString(),
  };
  const destinations: {
    userId: string;
    event: NotificationPayload["event"];
    channel: "IN_APP" | "EMAIL" | "SMS";
  }[] = [];
  const both = (
    userId: string | undefined,
    kind: NotificationPayload["event"],
  ) => {
    if (userId)
      for (const channel of ["IN_APP", "EMAIL"] as const)
        destinations.push({ userId, event: kind, channel });
  };
  if (event.type === "CREATED")
    for (const u of await tx.user.findMany({
      where: {
        isActive: true,
        role: { in: ["ADMIN", "IT_MANAGER", "TECHNICIAN"] },
      },
      select: { id: true },
    }))
      both(u.id, "TICKET_CREATED");
  if (event.type === "COMMENTED")
    both(ticket.requester.user?.id, "TICKET_COMMENTED");
  if (event.type === "STATUS_CHANGED") {
    both(ticket.requester.user?.id, "TICKET_STATUS_CHANGED");
    Object.assign(payload, event.metadata);
    delete (payload as Record<string, unknown>).reason;
  }
  if (event.type === "ASSIGNED")
    both(ticket.assigneeId ?? undefined, "TICKET_ASSIGNED");
  if (
    ticket.priority === "URGENT" &&
    ticket.assigneeId &&
    ["CREATED", "ASSIGNED", "PRIORITY_CHANGED"].includes(event.type)
  )
    destinations.push({
      userId: ticket.assigneeId,
      event: "TICKET_URGENT",
      channel: "SMS",
    });
  for (const d of destinations)
    await enqueue(tx, {
      key: `ticket:${event.id}:${d.event}`,
      actorId: event.actorId,
      userId: d.userId,
      channel: d.channel,
      payload: { ...payload, event: d.event },
    });
}
export async function checklistNotifications(
  tx: Prisma.TransactionClient,
  event: ChecklistEvent,
) {
  if (!["ITEM_ASSIGNED", "ITEM_OVERDUE"].includes(event.type) || !event.itemId)
    return;
  const item = await tx.checklistItem.findUnique({
    where: { id: event.itemId },
    include: { checklist: { select: { type: true } } },
  });
  if (!item?.assigneeId) return;
  for (const channel of ["IN_APP", "EMAIL"] as const)
    await enqueue(tx, {
      key: `checklist:${event.id}`,
      actorId: event.actorId,
      userId: item.assigneeId,
      channel,
      payload: {
        event:
          event.type === "ITEM_ASSIGNED"
            ? "CHECKLIST_ASSIGNED"
            : "CHECKLIST_OVERDUE",
        entityId: item.checklistId,
        at: event.createdAt.toISOString(),
        dueAt: item.dueDate?.toISOString(),
        checklistType: item.checklist.type,
      },
    });
}
export async function queueSecurity(
  tx: Prisma.TransactionClient,
  userId: string,
  event: "factor-added" | "factor-removed" | "recovery-used" | "mfa-reset",
  now: Date,
  env = getServerEnv(),
) {
  const kind = (
    {
      "factor-added": "FACTOR_ADDED",
      "factor-removed": "FACTOR_REMOVED",
      "recovery-used": "RECOVERY_USED",
      "mfa-reset": "MFA_RESET",
    } as const
  )[event];
  const key = `security:${randomUUID()}`;
  for (const channel of ["EMAIL", "IN_APP"] as const)
    await enqueue(
      tx,
      { key, userId, channel, payload: { event: kind, at: now.toISOString() } },
      env,
    );
}
/** Official Better Auth callback: durable enqueue only; token creation is managed by its adapter. */
export async function queueAuthEmail(
  tx: Prisma.TransactionClient,
  message: EmailMessage,
  env: ServerEnv,
) {
  if (message.template === "security")
    throw new Error("Use transactional security emitter");
  const url = new URL(message.url);
  if (url.origin !== new URL(env.BETTER_AUTH_URL).origin)
    throw new Error("Invalid authentication origin");
  const user = await tx.user.findUnique({
    where: { email: message.to },
    select: { id: true },
  });
  const now = new Date();
  await enqueue(
    tx,
    {
      key: `auth:${randomUUID()}`,
      recipient: message.to,
      userId: user?.id,
      channel: "EMAIL",
      payload: {
        event:
          message.template === "verification"
            ? "VERIFICATION"
            : "PASSWORD_RESET",
        at: now.toISOString(),
      },
      secretUrl: message.url,
      expiresAt: new Date(+now + 3600000),
    },
    env,
  );
}
