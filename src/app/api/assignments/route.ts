import { logRequestError } from "@/server/operations/request-error";
import { requireUser } from "@/server/auth/require-user";
import { getDb } from "@/server/db";
import { assignmentContents } from "@/server/services/assignments";
import { fileError } from "@/server/files/http";
export async function GET(request: Request) {
  try {
    const { user, session } = await requireUser({
      headers: request.headers,
      permission: { action: "assignments:overview", resource: "assignments" },
    });
    return Response.json(
      await assignmentContents(
        getDb(),
        { userId: user.id, sessionId: session.id },
        Object.fromEntries(new URL(request.url).searchParams),
      ),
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
