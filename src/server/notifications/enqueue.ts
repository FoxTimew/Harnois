import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma, NotificationChannel } from "@/generated/prisma/client";
import { getServerEnv, type ServerEnv } from "@/server/env";
import { encryptSecret } from "@/server/crypto";
import {
  mandatoryEvent,
  notificationPayloadSchema,
  type NotificationPayload,
  quietUntil,
} from "@/lib/notifications";
import { notificationText } from "./templates";
import { emailSchema } from "@/lib/validation";

export const dedupeHash = (...parts: string[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex");
export const smtpConfigured = (env: ServerEnv) =>
  Boolean(
    env.SMTP_HOST &&
    env.SMTP_PORT &&
    env.SMTP_FROM &&
    Boolean(env.SMTP_USER) === Boolean(env.SMTP_PASSWORD),
  );
export async function enqueue(
  tx: Prisma.TransactionClient,
  input: {
    key: string;
    payload: NotificationPayload;
    channel: NotificationChannel;
    userId?: string;
    recipient?: string;
    actorId?: string | null;
    secretUrl?: string;
    expiresAt?: Date;
  },
  env = getServerEnv(),
) {
  const payload = notificationPayloadSchema.parse({
      ...input.payload,
      ...(input.secretUrl && input.expiresAt
        ? { dueAt: input.expiresAt.toISOString() }
        : {}),
    }),
    mandatory = mandatoryEvent(payload.event);
  const user = input.userId
    ? await tx.user.findUnique({
        where: { id: input.userId },
        include: {
          employee: { select: { phone: true } },
          notificationSettings: true,
          notificationPreferences: true,
        },
      })
    : null;
  if (input.userId && (!user || !user.isActive)) return null;
  if (!mandatory && input.actorId && input.actorId === input.userId)
    return null;
  if (
    input.channel === "SMS" &&
    (env.SMS_PROVIDER === "none" ||
      !user?.employee?.phone?.match(/^\+[1-9]\d{6,14}$/))
  )
    return null;
  if (!mandatory && user) {
    const preference = user.notificationPreferences.find(
      (p) => p.event === payload.event && p.channel === input.channel,
    );
    if (payload.event === "TICKET_CREATED" && input.channel === "EMAIL") {
      const mode =
        user.notificationSettings?.ticketCreatedEmail ?? "HIGH_URGENT";
      if (
        mode === "NONE" ||
        (mode === "HIGH_URGENT" &&
          !["HIGH", "URGENT"].includes(payload.priority ?? ""))
      )
        return null;
    } else if (preference?.enabled === false) return null;
  }
  const recipient =
    input.channel === "EMAIL"
      ? emailSchema.parse(input.recipient ?? user?.email)
      : input.channel === "SMS"
        ? user!.employee!.phone
        : null;
  const key = dedupeHash(
    input.key,
    input.userId ?? recipient ?? "",
    input.channel,
  );
  const accepted = await tx.notificationDedupe.createMany({
    data: { key },
    skipDuplicates: true,
  });
  if (!accepted.count) return null;
  const id = randomUUID(),
    now = new Date(payload.at);
  const missingSmtp = input.channel === "EMAIL" && !smtpConfigured(env);
  return tx.notification.create({
    data: {
      id,
      dedupeKey: key,
      channel: input.channel,
      userId: user?.id,
      recipient,
      status: missingSmtp
        ? "FAILED"
        : input.channel === "IN_APP"
          ? "SENT"
          : "PENDING",
      error: missingSmtp ? "SMTP_NOT_CONFIGURED" : null,
      event: payload.event,
      entityId: payload.entityId,
      entityType: payload.event.startsWith("TICKET_")
        ? "Ticket"
        : payload.event.startsWith("CHECKLIST_")
          ? "Checklist"
          : payload.event === "INVITATION"
            ? "Invitation"
            : "Notification",
      payload,
      body: notificationText(payload),
      priority: mandatory ? 0 : 50,
      expiresAt: input.expiresAt,
      scheduledAt:
        input.channel === "SMS"
          ? quietUntil(now, user?.notificationSettings)
          : now,
      ...(input.channel === "IN_APP" ? { sentAt: now, completedAt: now } : {}),
      ...(input.secretUrl
        ? {
            secret: {
              create: {
                ciphertext: encryptSecret(
                  input.secretUrl,
                  env.ENCRYPTION_KEY,
                  `notification:${id}`,
                ),
                expiresAt: input.expiresAt!,
              },
            },
          }
        : {}),
    },
  });
}
