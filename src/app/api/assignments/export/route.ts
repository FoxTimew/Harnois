import { logRequestError } from "@/server/operations/request-error";
import { requireUser } from "@/server/auth/require-user";
import { getDb } from "@/server/db";
import { exportAssignments } from "@/server/services/assignments";
import { fileError } from "@/server/files/http";
export async function GET(request: Request) {
  try {
    const { user, session } = await requireUser({
      headers: request.headers,
      permission: { action: "assignments:export", resource: "assignments" },
    });
    return new Response(
      await exportAssignments(
        getDb(),
        { userId: user.id, sessionId: session.id },
        Object.fromEntries(new URL(request.url).searchParams),
      ),
      {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition":
            'attachment; filename="harnois-assignations.csv"',
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
        },
      },
    );
  } catch (error) {
    logRequestError(error);
    return fileError(error);
  }
}
