import { requireUser } from "@/server/auth/require-user";
import { readJson } from "@/server/auth/read-json";
import { assertFileOrigin } from "@/server/files/http";
import { getDb } from "@/server/db";
import {
  erasurePermission,
  confirmErasure,
} from "@/server/services/privacy-erasure";
import { privateHeaders, importError } from "@/server/imports/http";
export async function POST(request: Request) {
  try {
    assertFileOrigin(request);
    const { user, session } = await requireUser({
      headers: request.headers,
      permission: erasurePermission,
      fresh: true,
    });
    const data = await confirmErasure(
      getDb(),
      { userId: user.id, sessionId: session.id },
      await readJson(request, 4096),
    );
    return Response.json(data, { status: 202, headers: privateHeaders });
  } catch (error) {
    return importError(error);
  }
}
