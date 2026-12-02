import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { listSoftwareAccounts } from "@/server/services/software-accounts";
import { AccountsTable } from "@/components/software/tables";
import { PageHeading } from "@/components/layout/page-heading";
import type { SearchParams } from "@/lib/table-query";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, session } = await requirePageUser("/accounts/review", {
    permission: { action: "read", resource: "accounts" },
  });
  const result = await listSoftwareAccounts(
    getDb(),
    { userId: user.id, sessionId: session.id },
    { ...(await searchParams), review: "true", sort: "priority" },
  );
  return (
    <section>
      <PageHeading
        eyebrow="COMPTES / CONTRÔLE"
        title="Revue des accès"
        description="Priorité aux employés partis, puis aux comptes partagés sans MFA, puis aux revues anciennes. Marquer comme revu ne résout pas les deux premiers problèmes."
      />
      <AccountsTable
        result={result}
        manage={user.role === "ADMIN" || user.role === "IT_MANAGER"}
      />
    </section>
  );
}
