import { logRequestError } from "@/server/operations/request-error";
import { requireUser } from "@/server/auth/require-user";
import { readiness } from "@/server/operations/health";
import { fileError } from "@/server/files/http";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    await requireUser({
      headers: request.headers,
      permission: {
        action: "operations:read",
        resource: { type: "operations" },
      },
    });
    const result = await readiness();
    return Response.json(result, {
      status: result.status === "ready" ? 200 : 503,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    logRequestError(error);
    return fileError(error);
  }
}
