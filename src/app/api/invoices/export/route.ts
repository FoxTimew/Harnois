import { logRequestError } from "@/server/operations/request-error";
import { requireUser } from "@/server/auth/require-user";
import { getDb } from "@/server/db";
import { exportInvoices } from "@/server/services/invoices";
import { fileError } from "@/server/files/http";
export async function GET(request: Request) {
  try {
    const { user, session } = await requireUser({
      headers: request.headers,
      permission: { action: "invoices:export", resource: "invoices" },
    });
    const csv = await exportInvoices(
      getDb(),
      { userId: user.id, sessionId: session.id },
      Object.fromEntries(new URL(request.url).searchParams),
    );
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="harnois-factures.csv"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (e) {
    logRequestError(e);
    return fileError(e);
  }
}
