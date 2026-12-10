import { logRequestError } from "@/server/operations/request-error";
import { requireUser } from "@/server/auth/require-user";
import { getDb } from "@/server/db";
import { getServerEnv } from "@/server/env";
import { recordId } from "@/lib/admin-validation";
import { revealLicenseKey } from "@/server/services/licenses";
import { ServiceError } from "@/server/services/errors";
import { privateHeaders, importError } from "@/server/imports/http";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const id = recordId.parse((await params).id);
    if (
      request.headers.get("origin") !==
      new URL(getServerEnv().BETTER_AUTH_URL).origin
    )
      throw new ServiceError("FORBIDDEN", 403);
    const { user, session } = await requireUser({
      headers: request.headers,
      permission: { action: "licenses:reveal-key", resource: "licenses" },
      fresh: true,
    });
    const value = await revealLicenseKey(
      getDb(),
      { userId: user.id, sessionId: session.id },
      id,
    );
    return Response.json({ value }, { headers: privateHeaders });
  } catch (error) {
    logRequestError(error);
    return importError(error);
  }
}
