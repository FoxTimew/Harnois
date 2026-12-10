import { logRequestError } from "@/server/operations/request-error";
import { Readable } from "node:stream";
import { requireUser } from "@/server/auth/require-user";
import { getDb } from "@/server/db";
import { getStorage } from "@/server/storage";
import {
  readAttachment,
  deleteAttachment,
} from "@/server/services/attachments";
import { ServiceError } from "@/server/services/errors";
import { fileHeaders } from "@/server/files/headers";
import { assertFileOrigin, fileError } from "@/server/files/http";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
async function download(request: Request, context: Context, head: boolean) {
  try {
    const { id } = await context.params;
    const { user, session } = await requireUser({ headers: request.headers });
    const file = await readAttachment(
      getDb(),
      { userId: user.id, sessionId: session.id },
      id,
    );
    const storage = getStorage();
    if (head) {
      if (!(await storage.exists(file.storageKey)))
        throw new ServiceError("NOT_FOUND", 404);
      return new Response(null, { headers: fileHeaders(file) });
    }
    const body = await storage.get(file.storageKey, request.signal);
    return new Response(Readable.toWeb(body) as ReadableStream<Uint8Array>, {
      headers: fileHeaders(file),
    });
  } catch (e) {
    logRequestError(e);
    return fileError(e);
  }
}
export const GET = (request: Request, context: Context) =>
  download(request, context, false);
export const HEAD = (request: Request, context: Context) =>
  download(request, context, true);
export async function DELETE(request: Request, context: Context) {
  try {
    assertFileOrigin(request);
    const { user, session } = await requireUser({ headers: request.headers });
    await deleteAttachment(
      getDb(),
      { userId: user.id, sessionId: session.id },
      (await context.params).id,
      getStorage(),
    );
    return new Response(null, {
      status: 204,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    logRequestError(e);
    return fileError(e);
  }
}
