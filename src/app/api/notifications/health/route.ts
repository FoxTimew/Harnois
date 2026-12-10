import { logRequestError } from "@/server/operations/request-error";
import { requireUser } from "@/server/auth/require-user";
import { getDb } from "@/server/db";
import { notificationOperations } from "@/server/services/notifications";
import { fileError } from "@/server/files/http";
export async function GET(request: Request) {
  try {
    const { user, session } = await requireUser({
      headers: request.headers,
      permission: {
        action: "notifications:read-all",
        resource: "notifications",
      },
    });
    const { health, smtpConfigured } = await notificationOperations(getDb(), {
      userId: user.id,
      sessionId: session.id,
    });
    return Response.json(
      { health, smtpConfigured },
      {
        headers: {
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  } catch (error) {
    logRequestError(error);
    return fileError(error);
  }
}
