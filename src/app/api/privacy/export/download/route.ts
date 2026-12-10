import { Readable } from "node:stream";
import { requireUser } from "@/server/auth/require-user";
import { readJson } from "@/server/auth/read-json";
import { assertFileOrigin } from "@/server/files/http";
import { fileHeaders } from "@/server/files/headers";
import { getStorage } from "@/server/storage";
import { getDb } from "@/server/db";
import {
  preparePrivacyDownload,
  privacyPermission,
} from "@/server/services/privacy-export";
import { renderPrivacyExport } from "@/server/pdf/privacy";
import { privateHeaders, importError } from "@/server/imports/http";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    assertFileOrigin(request);
    const { user, session } = await requireUser({
      headers: request.headers,
      permission: privacyPermission,
      fresh: true,
    });
    const { projection, format, file } = await preparePrivacyDownload(
      getDb(),
      { userId: user.id, sessionId: session.id },
      await readJson(request, 12_000_000),
    );
    if (file) {
      const body = await getStorage().get(file.storageKey, request.signal);
      const headers = fileHeaders(file);
      headers.set(
        "Content-Disposition",
        `attachment; filename="piece-jointe.${file.mimeType === "application/pdf" ? "pdf" : file.mimeType.split("/")[1]}"`,
      );
      return new Response(Readable.toWeb(body) as ReadableStream<Uint8Array>, {
        headers,
      });
    }
    const body =
      format === "pdf"
        ? new Uint8Array(await renderPrivacyExport(projection))
        : JSON.stringify(projection, null, 2);
    return new Response(body, {
      headers: {
        ...privateHeaders,
        "Content-Type":
          format === "pdf"
            ? "application/pdf"
            : "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="harnois-donnees-personnelles.${format}"`,
      },
    });
  } catch (error) {
    return importError(error);
  }
}
