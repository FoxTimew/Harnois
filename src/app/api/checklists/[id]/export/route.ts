import { logRequestError } from "@/server/operations/request-error";
import { restrictiveCsp } from "@/lib/security-headers";
import { requireUser } from "@/server/auth/require-user";
import { getDb } from "@/server/db";
import { exportChecklist } from "@/server/services/checklist-documents";
import { ServiceError } from "@/server/services/errors";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { user, session } = await requireUser({
        headers: request.headers,
        permission: { action: "checklists:export", resource: "checklists" },
      }),
      { id } = await params,
      pdf = await exportChecklist(
        getDb(),
        { userId: user.id, sessionId: session.id },
        id,
      );
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="checklist.pdf"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": restrictiveCsp,
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (e) {
    logRequestError(e);
    return Response.json(
      { error: e instanceof ServiceError ? e.code : "INVALID_REQUEST" },
      {
        status: e instanceof ServiceError ? e.status : 400,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
