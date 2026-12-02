import Link from "next/link";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { listSubscriptions } from "@/server/services/subscriptions";
import { SubscriptionTable } from "@/components/software/tables";
import { PageHeading } from "@/components/layout/page-heading";
import { buttonVariants } from "@/components/ui/button";
import type { SearchParams } from "@/lib/table-query";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, session } = await requirePageUser("/subscriptions", {
    permission: { action: "read", resource: "subscriptions" },
  });
  const result = await listSubscriptions(
    getDb(),
    { userId: user.id, sessionId: session.id },
    await searchParams,
  );
  return (
    <section>
      <PageHeading
        eyebrow="LOGICIELS / FINANCES"
        title="Abonnements"
        description="Contrats, échéances et sièges à libérer."
      >
        <Link className={buttonVariants()} href="/subscriptions/new">
          Ajouter un abonnement
        </Link>
      </PageHeading>
      <SubscriptionTable result={result} />
    </section>
  );
}
