import "server-only";
import { logError } from "@/server/operations/log";
import { randomUUID } from "node:crypto";
import {
  Prisma,
  type PrismaClient,
  type Notification,
} from "@/generated/prisma/client";
import {
  notificationPayloadSchema,
  mandatoryEvent,
  quietUntil,
} from "@/lib/notifications";
import { decryptSecret } from "@/server/crypto";
import { getServerEnv, type ServerEnv } from "@/server/env";
import { effectiveTicketStatus } from "@/server/tickets/policy";
import { renderNotification } from "./templates";
import { smtpConfigured } from "./enqueue";
import { DeliveryError, transports, type Transports } from "./transports";
import { finalizeInvitationDelivery } from "./invitation-delivery";
import { writeAudit } from "@/server/services/audit";

export const deliveryLeaseMs = 120000;
export async function recoverAbandoned(db: PrismaClient, now = new Date()) {
  return db.notification.updateMany({
    where: { status: "PROCESSING", leaseExpiresAt: { lte: now } },
    data: {
      status: "UNCERTAIN",
      error: "WORKER_LEASE_EXPIRED",
      leaseToken: null,
      leaseOwner: null,
      leaseExpiresAt: null,
      completedAt: now,
    },
  });
}
/** Claim transaction is independent from domain locks and always ends before networking. */
export async function claimNotification(
  db: PrismaClient,
  owner: string,
  normalFirst = false,
  now = new Date(),
) {
  const token = randomUUID();
  const order = normalFirst
    ? Prisma.sql`CASE WHEN priority>0 THEN 0 ELSE 1 END`
    : Prisma.sql`priority`;
  const rows = await db.$queryRaw<Notification[]>(Prisma.sql`
    WITH candidate AS (SELECT id FROM "Notification" WHERE status='PENDING' AND "scheduledAt"<=${now} AND channel!='IN_APP'
    ORDER BY ${order}, "scheduledAt", id FOR UPDATE SKIP LOCKED LIMIT 1)
    UPDATE "Notification" n SET status='PROCESSING',"leaseOwner"=${owner},"leaseToken"=${token},"leaseExpiresAt"=${new Date(+now + deliveryLeaseMs)},"updatedAt"=${now}
    FROM candidate c WHERE n.id=c.id RETURNING n.*`);
  return rows[0] ?? null;
}
async function cancellation(
  db: PrismaClient,
  n: Notification,
  now: Date,
  env: ServerEnv,
) {
  if (n.expiresAt && n.expiresAt <= now) return true;
  if (n.event === "INVITATION") {
    const invitation = await db.invitation.findUnique({
      where: { id: n.entityId ?? "" },
    });
    return (
      !invitation ||
      !!invitation.revokedAt ||
      !!invitation.acceptedAt ||
      invitation.expiresAt <= now
    );
  }
  if (!n.userId)
    return !["VERIFICATION", "PASSWORD_RESET"].includes(n.event ?? "");
  const user = await db.user.findUnique({
    where: { id: n.userId },
    include: {
      employee: { select: { phone: true } },
      notificationSettings: true,
      notificationPreferences: true,
    },
  });
  if (!user?.isActive) return true;
  if (mandatoryEvent(n.event ?? "")) return false;
  if (
    user.notificationPreferences.some(
      (p) =>
        p.event === n.event &&
        p.channel === n.channel &&
        !p.enabled &&
        !(n.event === "TICKET_CREATED" && n.channel === "EMAIL"),
    )
  )
    return true;
  if (n.event === "DAILY_DIGEST")
    return !["ADMIN", "IT_MANAGER"].includes(user.role);
  if (n.event === "TICKET_CREATED") {
    if (user.role === "EMPLOYEE") return true;
    if (n.channel === "EMAIL") {
      const mode =
        user.notificationSettings?.ticketCreatedEmail ?? "HIGH_URGENT";
      const payload = notificationPayloadSchema.safeParse(n.payload);
      if (
        mode === "NONE" ||
        (mode === "HIGH_URGENT" &&
          (!payload.success ||
            !["HIGH", "URGENT"].includes(payload.data.priority ?? "")))
      )
        return true;
    }
  }
  if (n.event?.startsWith("CHECKLIST_")) return user.role === "EMPLOYEE";
  if (n.event?.startsWith("TICKET_")) {
    const ticket = await db.ticket.findUnique({
      where: { id: n.entityId ?? "" },
    });
    if (
      !ticket ||
      (user.role === "EMPLOYEE" && ticket.requesterId !== user.employeeId)
    )
      return true;
    if (n.channel === "SMS")
      return (
        env.SMS_PROVIDER === "none" ||
        !user.employee?.phone ||
        user.employee.phone !== n.recipient ||
        ticket.assigneeId !== user.id ||
        ticket.priority !== "URGENT" ||
        ["RESOLVED", "CLOSED"].includes(effectiveTicketStatus(ticket, now))
      );
  }
  return false;
}
export async function dispatchNotification(
  db: PrismaClient,
  n: Notification,
  options: { env?: ServerEnv; transport?: Transports; now?: () => Date } = {},
) {
  const env = options.env ?? getServerEnv(),
    clock = options.now ?? (() => new Date()),
    transport = options.transport ?? transports(env);
  const owned = {
    id: n.id,
    status: "PROCESSING" as const,
    leaseToken: n.leaseToken,
    leaseOwner: n.leaseOwner,
  };
  const complete = async (
    status: "SENT" | "CANCELLED" | "FAILED" | "UNCERTAIN" | "PENDING",
    error: string | null = null,
    scheduledAt?: Date,
  ) =>
    db.$transaction(async (tx) => {
      // Domain finalization acquires business locks before any Notification row lock.
      if (status === "SENT" && n.event === "INVITATION")
        await finalizeInvitationDelivery(tx, n.entityId!, n.id, n.leaseToken!);
      const result = await tx.notification.updateMany({
        where: owned,
        data: {
          status,
          error,
          leaseToken: null,
          leaseOwner: null,
          leaseExpiresAt: null,
          completedAt: status === "PENDING" ? null : clock(),
          ...(status === "SENT" ? { sentAt: clock() } : {}),
          ...(scheduledAt ? { scheduledAt } : {}),
        },
      });
      if (result.count && ["SENT", "CANCELLED"].includes(status))
        await tx.notificationSecret.deleteMany({
          where: { notificationId: n.id },
        });
      if (result.count)
        await writeAudit(tx, {
          action: "NOTIFICATION_DELIVERY",
          entityType: "Notification",
          entityId: n.id,
          changes: { status, cycle: n.retryCycle, attempt: n.attempts, error },
        });
    });
  if (await cancellation(db, n, clock(), env)) {
    await complete("CANCELLED");
    return;
  }
  if (n.channel === "EMAIL" && !smtpConfigured(env)) {
    await complete("FAILED", "SMTP_NOT_CONFIGURED");
    return;
  }
  if (n.channel === "SMS" && n.userId) {
    const settings = await db.notificationSettings.findUnique({
        where: { userId: n.userId },
      }),
      after = quietUntil(clock(), settings);
    if (after > clock()) {
      await complete("PENDING", null, after);
      return;
    }
  }
  const parsed = notificationPayloadSchema.safeParse(n.payload);
  if (!parsed.success || n.templateVersion !== 1) {
    await complete("FAILED", "INVALID_TEMPLATE");
    return;
  }
  let secretUrl: string | undefined;
  if (
    ["INVITATION", "VERIFICATION", "PASSWORD_RESET"].includes(parsed.data.event)
  ) {
    const secret = await db.notificationSecret.findUnique({
      where: { notificationId: n.id },
    });
    if (!secret || secret.expiresAt <= clock()) {
      await complete("CANCELLED");
      return;
    }
    try {
      secretUrl = decryptSecret(secret.ciphertext, env, `notification:${n.id}`);
      if (new URL(secretUrl).origin !== new URL(env.BETTER_AUTH_URL).origin)
        throw new Error();
    } catch {
      await complete("FAILED", "INVALID_TEMPLATE");
      return;
    }
  }
  const started = await db.notification.updateMany({
    where: { ...owned, leaseExpiresAt: { gt: clock() } },
    data: { attempts: { increment: 1 }, lastAttemptAt: clock() },
  });
  if (!started.count) return;
  n.attempts++;
  let status: "SENT" | "UNCERTAIN" | "FAILED" | "PENDING" = "SENT",
    error: string | null = null,
    scheduledAt: Date | undefined;
  try {
    const message = renderNotification(
      parsed.data,
      env.BETTER_AUTH_URL,
      secretUrl,
    );
    if (n.channel === "EMAIL")
      await transport.email({ to: n.recipient!, ...message });
    else await transport.sms({ to: n.recipient!, text: message.text });
  } catch (e) {
    logError("NOTIFICATION_FAILED", e);
    const failure =
      e instanceof DeliveryError
        ? e
        : new DeliveryError("DELIVERY_UNCERTAIN", true);
    error = failure.code;
    status = failure.uncertain
      ? "UNCERTAIN"
      : n.attempts >= 3
        ? "FAILED"
        : "PENDING";
    if (status === "PENDING")
      scheduledAt = new Date(+clock() + (n.attempts === 1 ? 60000 : 300000));
  }
  // A database failure here must never become a retry: the reservation expires to UNCERTAIN.
  await complete(status, error, scheduledAt);
}
