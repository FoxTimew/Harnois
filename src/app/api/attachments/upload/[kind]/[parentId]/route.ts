import { logRequestError } from "@/server/operations/request-error";
import {
  attachmentTargetSchema,
  fileNameSchema,
} from "@/lib/attachment-validation";
import { requireUser } from "@/server/auth/require-user";
import { getDb } from "@/server/db";
import { getStorage } from "@/server/storage";
import { uploadAttachment } from "@/server/services/attachments";
import { assertFileOrigin, fileError } from "@/server/files/http";
export const runtime = "nodejs";
export async function POST(
  request: Request,
  context: { params: Promise<{ kind: string; parentId: string }> },
) {
  try {
    const target = attachmentTargetSchema.parse(await context.params);
    const name = fileNameSchema.parse(
      decodeURIComponent(request.headers.get("x-file-name") ?? ""),
    );
    assertFileOrigin(request);
    const { user, session } = await requireUser({ headers: request.headers });
    const file = await uploadAttachment(
      getDb(),
      { userId: user.id, sessionId: session.id },
      target,
      name,
      request,
      getStorage(),
    );
    return Response.json(file, {
      status: 201,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    logRequestError(e);
    return fileError(e);
  }
}
