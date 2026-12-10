import "server-only";
import { logRequestError } from "@/server/operations/request-error";
import { z } from "zod";
import { getServerEnv } from "@/server/env";
import { ServiceError } from "@/server/services/errors";
import { actionMessage } from "@/lib/action-result";
export function assertFileOrigin(request: Request) {
  if (
    request.headers.get("origin") !==
    new URL(getServerEnv().BETTER_AUTH_URL).origin
  )
    throw new ServiceError("FORBIDDEN", 403);
}
export function fileError(error: unknown) {
  logRequestError(error);
  const code =
    error instanceof ServiceError
      ? error.code
      : error instanceof z.ZodError || error instanceof URIError
        ? "INVALID_REQUEST"
        : "STORAGE_UNAVAILABLE";
  return Response.json(
    { code, message: actionMessage(code) },
    {
      status:
        error instanceof ServiceError
          ? error.status
          : code === "INVALID_REQUEST"
            ? 400
            : 503,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      },
    },
  );
}
