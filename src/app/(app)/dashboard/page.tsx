import { connection } from "next/server";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { getDashboard } from "@/server/services/dashboard";
import { DashboardView } from "@/components/dashboard/view";
import type { SearchParams } from "@/lib/table-query";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await connection();
  const { user, session } = await requirePageUser("/dashboard", {
    permission: { action: "dashboard:read", resource: { type: "dashboard" } },
  });
  return (
    <DashboardView
      data={await getDashboard(
        getDb(),
        { userId: user.id, sessionId: session.id },
        await searchParams,
      )}
    />
  );
}
