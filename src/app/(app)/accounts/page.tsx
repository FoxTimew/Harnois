import Link from "next/link";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { listSoftwareAccounts } from "@/server/services/software-accounts";
import { AccountsTable } from "@/components/software/tables";
import { PageHeading } from "@/components/layout/page-heading";
import { buttonVariants } from "@/components/ui/button";
import type { SearchParams } from "@/lib/table-query";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, session } = await requirePageUser("/accounts", {
    permission: { action: "read", resource: "accounts" },
  });
  const result = await listSoftwareAccounts(
      getDb(),
      { userId: user.id, sessionId: session.id },
      await searchParams,
    ),
    manage = user.role === "ADMIN" || user.role === "IT_MANAGER";
  return (
    <section>
      <PageHeading
        eyebrow="PARC NUMÉRIQUE"
        title="Comptes"
        description="Les comptes sur vos plateformes, sans aucun mot de passe."
      >
        <Link
          className={buttonVariants({ variant: "outline" })}
          href="/accounts/review"
        >
          Revue des accès
        </Link>
        {manage && (
          <Link className={buttonVariants()} href="/accounts/new">
            Ajouter un compte
          </Link>
        )}
      </PageHeading>
      <AccountsTable result={result} manage={manage} />
    </section>
  );
}
