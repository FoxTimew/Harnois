import { logRequestError } from "@/server/operations/request-error";
import { requireUser } from "@/server/auth/require-user";
import { getDb } from "@/server/db";
import { exportSoftwareAccounts } from "@/server/services/software-accounts";
import { privateHeaders, importError } from "@/server/imports/http";
export async function GET(request: Request) {
  try {
    const { user, session } = await requireUser({
      headers: request.headers,
      permission: { action: "accounts:export", resource: "accounts" },
    });
    const csv = await exportSoftwareAccounts(
      getDb(),
      { userId: user.id, sessionId: session.id },
      Object.fromEntries(new URL(request.url).searchParams),
    );
    return new Response(csv, {
      headers: {
        ...privateHeaders,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="harnois-accounts.csv"',
      },
    });
  } catch (error) {
    logRequestError(error);
    return importError(error);
  }
}
