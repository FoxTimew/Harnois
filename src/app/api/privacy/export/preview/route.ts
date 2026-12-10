import { requireUser } from "@/server/auth/require-user";
import { readJson } from "@/server/auth/read-json";
import { assertFileOrigin } from "@/server/files/http";
import { getDb } from "@/server/db";
import {
  previewPrivacyExport,
  privacyPermission,
} from "@/server/services/privacy-export";
import { privateHeaders, importError } from "@/server/imports/http";
export async function POST(request: Request) {
  try {
    assertFileOrigin(request);
    const { user, session } = await requireUser({
      headers: request.headers,
      permission: privacyPermission,
      fresh: true,
    });
    const data = await previewPrivacyExport(
      getDb(),
      { userId: user.id, sessionId: session.id },
      await readJson(request, 2048),
    );
    return Response.json(data, { headers: privateHeaders });
  } catch (error) {
    return importError(error);
  }
}
