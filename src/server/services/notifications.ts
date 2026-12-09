import "server-only";
import { z } from "zod";
import type { PrismaClient, Prisma } from "@/generated/prisma/client";
import {
  serviceAccess,
  lockUsers,
  type Actor,
} from "@/server/auth/service-access";
import {
  notificationPayloadSchema,
  notificationPath,
  workerHealth,
  preferenceInputSchema,
  preferenceEvents,
} from "@/lib/notifications";
import { visibleScope } from "@/server/notifications/visibility";
import { notificationText } from "@/server/notifications/templates";
import { getServerEnv } from "@/server/env";
import { smtpConfigured } from "@/server/notifications/enqueue";
import { writeAudit } from "./audit";
import { ServiceError } from "./errors";
import { deliveryErrorCodes } from "@/server/notifications/transports";
export const notificationQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    status: z
      .enum([
        "PENDING",
        "SENT",
        "FAILED",
        "PROCESSING",
        "UNCERTAIN",
        "CANCELLED",
      ])
      .optional(),
    channel: z.enum(["IN_APP", "EMAIL", "SMS"]).optional(),
    event: z.string().max(64).optional(),
    error: z.literal("SMTP_NOT_CONFIGURED").optional(),
    unread: z.enum(["true", "false"]).optional(),
  })
  .strict();
const own = (id: string) => ({
  type: "notifications" as const,
  recipientUserId: id,
});
export async function notificationList(
  db: PrismaClient,
  actor: Actor,
  input: unknown = {},
  admin = false,
) {
  const query = notificationQuerySchema.parse(
    Object.fromEntries(
      Object.entries((input ?? {}) as Record<string, unknown>).filter(
        ([, v]) => v !== "" && v !== undefined,
      ),
    ),
  );
  return db.$transaction(
    async (tx) => {
      const { user } = await serviceAccess(tx, actor, {
        action: admin ? "notifications:read-all" : "read",
        resource: admin ? "notifications" : own(actor.userId),
      });
      const env = getServerEnv();
      if (query.channel === "SMS" && env.SMS_PROVIDER === "none")
        throw new ServiceError("INVALID_REQUEST", 400);
      const base = admin ? {} : await visibleScope(tx, user);
      const where: Prisma.NotificationWhereInput = {
        AND: [
          base,
          {
            ...(query.status ? { status: query.status } : {}),
            ...(query.channel
              ? { channel: query.channel }
              : env.SMS_PROVIDER === "none"
                ? { channel: { not: "SMS" } }
                : {}),
            ...(query.event ? { event: query.event } : {}),
            ...(query.error ? { error: query.error } : {}),
            ...(query.unread === "true" ? { readAt: null } : {}),
          },
        ],
      };
      const rows = await tx.notification.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (query.page - 1) * 25,
        take: 25,
        select: {
          id: true,
          payload: true,
          event: true,
          channel: true,
          status: true,
          error: true,
          attempts: true,
          retryCycle: true,
          readAt: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      const total = await tx.notification.count({ where }),
        unread = await tx.notification.count({
          where: { ...(await visibleScope(tx, user)), readAt: null },
        });
      return {
        query,
        total,
        unread,
        smsEnabled: env.SMS_PROVIDER !== "none",
        rows: rows.map((r) => {
          const p = notificationPayloadSchema.safeParse(r.payload);
          return {
            id: r.id,
            event: r.event,
            channel: r.channel,
            status: r.status,
            error:
              r.error &&
              deliveryErrorCodes.includes(
                r.error as (typeof deliveryErrorCodes)[number],
              )
                ? r.error
                : r.error
                  ? "DELIVERY_UNCERTAIN"
                  : null,
            attempts: r.attempts,
            retryCycle: r.retryCycle,
            readAt: r.readAt?.toISOString() ?? null,
            createdAt: r.createdAt.toISOString(),
            version: r.updatedAt.toISOString(),
            body: p.success
              ? notificationText(p.data)
              : "Notification historique (contenu non affiché)",
            href: p.success ? notificationPath(p.data) : "/notifications",
          };
        }),
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
export async function markNotificationsRead(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = z
    .object({ id: z.string().min(1).max(128).optional() })
    .strict()
    .parse(input);
  return db.$transaction(async (tx) => {
    await lockUsers(tx, [actor.userId]);
    const { user } = await serviceAccess(tx, actor, {
      action: "notifications:mark-read",
      resource: own(actor.userId),
    });
    const result = await tx.notification.updateMany({
      where: {
        ...(await visibleScope(tx, user)),
        readAt: null,
        ...(data.id ? { id: data.id } : {}),
      },
      data: { readAt: new Date() },
    });
    await writeAudit(tx, {
      action: "NOTIFICATIONS_READ",
      userId: actor.userId,
      entityType: "Notification",
      changes: { count: result.count },
    });
    return result;
  });
}
export async function notificationPreferences(db: PrismaClient, actor: Actor) {
  const { user } = await serviceAccess(db, actor, {
    action: "notifications:preferences",
    resource: own(actor.userId),
  });
  const settings = await db.notificationSettings.findUnique({
      where: { userId: user.id },
    }),
    preferences = await db.notificationPreference.findMany({
      where: { userId: user.id },
    });
  const smsEnabled = getServerEnv().SMS_PROVIDER !== "none";
  return {
    role: user.role,
    smsEnabled,
    settings: {
      ticketCreatedEmail: settings?.ticketCreatedEmail ?? "HIGH_URGENT",
      smsQuietEnabled: settings?.smsQuietEnabled ?? true,
      smsQuietStart: settings?.smsQuietStart ?? 1200,
      smsQuietEnd: settings?.smsQuietEnd ?? 480,
    },
    preferences: preferenceEvents.flatMap((event) => {
      if (
        user.role === "EMPLOYEE" &&
        !["TICKET_COMMENTED", "TICKET_STATUS_CHANGED"].includes(event)
      )
        return [];
      if (
        event === "DAILY_DIGEST" &&
        !["ADMIN", "IT_MANAGER"].includes(user.role)
      )
        return [];
      const channels =
        event === "TICKET_URGENT"
          ? smsEnabled
            ? ["SMS" as const]
            : []
          : ["IN_APP" as const, "EMAIL" as const];
      return channels.map((channel) => ({
        event,
        channel,
        enabled:
          preferences.find((p) => p.event === event && p.channel === channel)
            ?.enabled ?? true,
      }));
    }),
  };
}
export async function saveNotificationPreferences(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = preferenceInputSchema.parse(input);
  return db.$transaction(async (tx) => {
    await lockUsers(tx, [actor.userId]);
    await serviceAccess(tx, actor, {
      action: "notifications:preferences",
      resource: own(actor.userId),
    });
    if (
      getServerEnv().SMS_PROVIDER === "none" &&
      data.preferences.some((p) => p.channel === "SMS")
    )
      throw new ServiceError("INVALID_REQUEST", 400);
    const { preferences, ...settings } = data;
    await tx.notificationSettings.upsert({
      where: { userId: actor.userId },
      create: { userId: actor.userId, ...settings },
      update: settings,
    });
    for (const p of preferences)
      await tx.notificationPreference.upsert({
        where: {
          userId_event_channel: {
            userId: actor.userId,
            event: p.event,
            channel: p.channel,
          },
        },
        create: { userId: actor.userId, ...p },
        update: { enabled: p.enabled },
      });
    await writeAudit(tx, {
      action: "NOTIFICATION_PREFERENCES_UPDATED",
      userId: actor.userId,
      entityType: "Notification",
      changes: { events: [...new Set(preferences.map((p) => p.event))] },
    });
  });
}
export const retryNotificationSchema = z
  .object({
    id: z.string().min(1).max(128).optional(),
    version: z.iso.datetime().optional(),
    smtpMissingBatch: z.boolean().default(false),
    confirm: z.literal(true),
  })
  .strict()
  .refine((d) => (d.smtpMissingBatch ? !d.id : !!d.id && !!d.version));
export async function retryNotifications(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
  env = getServerEnv(),
) {
  const data = retryNotificationSchema.parse(input);
  return db.$transaction(async (tx) => {
    await lockUsers(tx, [actor.userId]);
    await serviceAccess(
      tx,
      actor,
      { action: "notifications:retry", resource: "notifications" },
      true,
    );
    if (data.smtpMissingBatch && !smtpConfigured(env))
      throw new ServiceError("SMTP_NOT_CONFIGURED", 409);
    const rows = await tx.notification.findMany({
      where: data.smtpMissingBatch
        ? { status: "FAILED", error: "SMTP_NOT_CONFIGURED" }
        : {
            id: data.id,
            status: { in: ["FAILED", "UNCERTAIN"] },
            updatedAt: new Date(data.version!),
          },
      orderBy: { id: "asc" },
      take: 100,
      select: { id: true, updatedAt: true, status: true },
    });
    if (!rows.length && data.id) throw new ServiceError("STALE_RECORD", 409);
    let count = 0;
    for (const row of rows)
      count += (
        await tx.notification.updateMany({
          where: { id: row.id, status: row.status, updatedAt: row.updatedAt },
          data: {
            status: "PENDING",
            attempts: 0,
            retryCycle: { increment: 1 },
            scheduledAt: new Date(),
            error: null,
            completedAt: null,
          },
        })
      ).count;
    await writeAudit(tx, {
      action: "NOTIFICATIONS_RETRIED",
      userId: actor.userId,
      entityType: "Notification",
      changes: { count, uncertainConfirmed: true },
    });
    return { count };
  });
}
export async function notificationOperations(
  db: PrismaClient,
  actor: Actor,
  now = new Date(),
) {
  await serviceAccess(db, actor, {
    action: "notifications:read-all",
    resource: "notifications",
  });
  const workers = await db.workerHeartbeat.findMany({
    orderBy: { lastSeenAt: "desc" },
    take: 20,
  });
  const tasks = await db.scheduledTask.findMany({ orderBy: { key: "asc" } });
  return {
    health: workerHealth(workers, now),
    smtpConfigured: smtpConfigured(getServerEnv()),
    workers,
    tasks,
  };
}
