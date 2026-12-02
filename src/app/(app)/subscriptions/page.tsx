import Link from "next/link";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { listSubscriptions } from "@/server/services/subscriptions";
import { SubscriptionTable } from "@/components/software/tables";
import { PageHeading } from "@/components/layout/page-heading";
import { buttonVariants } from "@/components/ui/button";
import type { SearchParams } from "@/lib/table-query";
import { listOperationalSubscriptions } from "@/server/services/operational-subscriptions";
import { OperationalSubscriptions } from "@/components/software/operational-subscriptions";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, session } = await requirePageUser("/subscriptions", {
    permission: {
      action: "subscriptions:read-operational",
      resource: "subscriptions",
    },
  });
  if (user.role === "TECHNICIAN") {
    const result = await listOperationalSubscriptions(
      getDb(),
      { userId: user.id, sessionId: session.id },
      await searchParams,
    );
    return (
      <section>
        <PageHeading
          eyebrow="LOGICIELS"
          title="Abonnements"
          description="Dates, état et capacité des abonnements."
        />
        <OperationalSubscriptions result={result} />
      </section>
    );
  }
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
