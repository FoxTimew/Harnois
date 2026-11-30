import Link from "next/link";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { listSoftware } from "@/server/services/software";
import { SoftwareTable } from "@/components/software/tables";
import { PageHeading } from "@/components/layout/page-heading";
import { buttonVariants } from "@/components/ui/button";
import type { SearchParams } from "@/lib/table-query";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, session } = await requirePageUser("/software", {
    permission: { action: "read", resource: "software" },
  });
  const result = await listSoftware(
      getDb(),
      { userId: user.id, sessionId: session.id },
      await searchParams,
    ),
    manage = user.role === "ADMIN" || user.role === "IT_MANAGER";
  return (
    <section>
      <PageHeading
        eyebrow="PARC NUMÉRIQUE"
        title="Logiciels"
        description="Vos outils, leurs offres et les accès de votre équipe."
      >
        {manage && (
          <>
            <Link
              className={buttonVariants({ variant: "outline" })}
              href="/subscriptions"
            >
              Abonnements
            </Link>
            <Link className={buttonVariants()} href="/software/new">
              Ajouter un logiciel
            </Link>
          </>
        )}
        <Link
          className={buttonVariants({ variant: "outline" })}
          href="/licenses"
        >
          Licences
        </Link>
      </PageHeading>
      <SoftwareTable result={result} />
    </section>
  );
}
