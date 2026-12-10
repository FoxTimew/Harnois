import { logRequestError } from "@/server/operations/request-error";
import { requireUser } from "@/server/auth/require-user";
import { readJson } from "@/server/auth/read-json";
import { consumeRateLimit, privateRateKey } from "@/server/auth/rate-limit";
import { getDb } from "@/server/db";
import { globalSearch } from "@/server/services/global-search";
import { assertFileOrigin, fileError } from "@/server/files/http";
import { ServiceError } from "@/server/services/errors";
export async function POST(request: Request) {
  try {
    assertFileOrigin(request);
    const input = await readJson(request, 2048).catch(() => {
      throw new ServiceError("INVALID_REQUEST", 400);
    });
    const { user, session } = await requireUser({ headers: request.headers });
    const db = getDb();
    if (
      !(await consumeRateLimit(
        db,
        privateRateKey("global-search", user.id),
        120,
        60,
      ))
    )
      throw new ServiceError("RATE_LIMITED", 429);
    return Response.json(
      await globalSearch(db, { userId: user.id, sessionId: session.id }, input),
      {
        headers: {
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
