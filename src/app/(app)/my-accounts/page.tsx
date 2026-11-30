import { redirect } from "next/navigation";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { employeeAccounts } from "@/server/services/account-accesses";
import { AccountCards } from "@/components/software/entitlements";
import { PageHeading } from "@/components/layout/page-heading";
export default async function Page() {
  const { user, session } = await requirePageUser("/my-accounts");
  if (!user.employeeId) redirect("/forbidden");
  const rows = await employeeAccounts(
    getDb(),
    { userId: user.id, sessionId: session.id },
    user.employeeId,
  );
  return (
    <section>
      <PageHeading
        eyebrow="MON ESPACE"
        title="Mes comptes"
        description="Vos accès aux plateformes de l’organisation."
      />
      <AccountCards rows={rows} personal />
    </section>
  );
}
