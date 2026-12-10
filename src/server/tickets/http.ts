import "server-only";
import { logRequestError } from "@/server/operations/request-error";
import { z } from "zod";
import { requireUser } from "@/server/auth/require-user";
import { readJson } from "@/server/auth/read-json";
import type { Actor } from "@/server/auth/service-access";
import { assertFileOrigin } from "@/server/files/http";
import { ServiceError } from "@/server/services/errors";
import { actionMessage } from "@/lib/action-result";
const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
function errorResponse(error: unknown) {
  logRequestError(error);
  const known = error instanceof ServiceError,
    invalid = error instanceof z.ZodError;
  const code = known
    ? error.code
    : invalid
      ? "INVALID_REQUEST"
      : "TICKET_UNAVAILABLE";
  return Response.json(
    {
      code,
      message:
        known || invalid
          ? actionMessage(code)
          : "Les tickets sont momentanément indisponibles.",
    },
    { status: known ? error.status : invalid ? 400 : 503, headers },
  );
}
export async function ticketRead(
  request: Request,
  read: (actor: Actor) => Promise<unknown>,
) {
  try {
    const { user, session } = await requireUser({ headers: request.headers });
    return Response.json(
      await read({ userId: user.id, sessionId: session.id }),
      { headers },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
export async function ticketMutation<S extends z.ZodType>(
  request: Request,
  schema: S,
  mutate: (actor: Actor, input: z.output<S>) => Promise<unknown>,
) {
  try {
    assertFileOrigin(request);
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      throw new ServiceError("INVALID_REQUEST");
    let raw: unknown;
    try {
      raw = await readJson(request, 65_536);
    } catch {
      throw new ServiceError("INVALID_REQUEST");
    }
    const input = schema.parse(raw);
    const { user, session } = await requireUser({ headers: request.headers });
    return Response.json(
      await mutate({ userId: user.id, sessionId: session.id }, input),
      { headers },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
