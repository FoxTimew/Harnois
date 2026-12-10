import { logRequestError } from "@/server/operations/request-error";
import { z } from "zod";
import { requireUser } from "@/server/auth/require-user";
import { readJson } from "@/server/auth/read-json";
import { assertFileOrigin, fileError } from "@/server/files/http";
import { getDb } from "@/server/db";
import {
  notificationList,
  markNotificationsRead,
  saveNotificationPreferences,
  retryNotifications,
} from "@/server/services/notifications";
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
export async function GET(request: Request) {
  try {
    const { user, session } = await requireUser({ headers: request.headers });
    return Response.json(
      await notificationList(
        getDb(),
        { userId: user.id, sessionId: session.id },
        Object.fromEntries(new URL(request.url).searchParams),
      ),
      { headers },
    );
  } catch (e) {
    logRequestError(e);
    return fileError(e);
  }
}
export async function POST(request: Request) {
  try {
    assertFileOrigin(request);
    const input = z
      .object({
        operation: z.enum(["read", "preferences", "retry"]),
        data: z.unknown(),
      })
      .strict()
      .parse(await readJson(request, 16000));
    const { user, session } = await requireUser({
      headers: request.headers,
      ...(input.operation === "retry"
        ? {
            fresh: true,
            permission: {
              action: "notifications:retry",
              resource: "notifications" as const,
            },
          }
        : {}),
    });
    const actor = { userId: user.id, sessionId: session.id },
      db = getDb();
    const result =
      input.operation === "read"
        ? await markNotificationsRead(db, actor, input.data)
        : input.operation === "preferences"
          ? await saveNotificationPreferences(db, actor, input.data)
          : await retryNotifications(db, actor, input.data);
    return Response.json(result ?? { saved: true }, { headers });
  } catch (e) {
    logRequestError(e);
    return fileError(e);
  }
}
