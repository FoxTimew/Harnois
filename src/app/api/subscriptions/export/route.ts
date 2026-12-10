import { logRequestError } from "@/server/operations/request-error";
import { requireUser } from "@/server/auth/require-user";
import { getDb } from "@/server/db";
import { exportSubscriptions } from "@/server/services/subscriptions";
import { privateHeaders, importError } from "@/server/imports/http";
export async function GET(request: Request) {
  try {
    const { user, session } = await requireUser({
      headers: request.headers,
      permission: { action: "subscriptions:export", resource: "subscriptions" },
    });
    const csv = await exportSubscriptions(
      getDb(),
      { userId: user.id, sessionId: session.id },
      Object.fromEntries(new URL(request.url).searchParams),
    );
    return new Response(csv, {
      headers: {
        ...privateHeaders,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition":
          'attachment; filename="harnois-subscriptions.csv"',
      },
    });
  } catch (error) {
    logRequestError(error);
    return importError(error);
  }
}
