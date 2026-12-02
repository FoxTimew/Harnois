import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { subscriptionOptions } from "@/server/services/subscriptions";
import { subscriptionFieldsSchema } from "@/lib/software-validation";
import { todayInParis } from "@/lib/date-only";
import { DomainEditor } from "@/components/software/domain-editor";
import { PageHeading } from "@/components/layout/page-heading";
import Link from "next/link";
import type { SearchParams } from "@/lib/table-query";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, session } = await requirePageUser("/subscriptions/new", {
    permission: { action: "create", resource: "subscriptions" },
  });
  const options = await subscriptionOptions(getDb(), {
      userId: user.id,
      sessionId: session.id,
    }),
    trial = (await searchParams).trial === "true";
  return (
    <section className="max-w-4xl">
      <PageHeading
        title={trial ? "Ajouter un essai" : "Ajouter un abonnement"}
        description="Le coût réel est indépendant du prix catalogue."
      >
        <Link
          href={trial ? "/subscriptions/new" : "/subscriptions/new?trial=true"}
          className="text-sm text-primary"
        >
          {trial ? "Créer un abonnement actif" : "Créer un essai"}
        </Link>
      </PageHeading>
      <DomainEditor
        key={String(trial)}
        kind="subscription"
        initialStatus={trial ? "TRIAL" : "ACTIVE"}
        initial={subscriptionFieldsSchema.parse({
          planId: options.plans[0]?.id ?? "none",
          seats: 1,
          unitPrice: "0",
          billingCycle: "MONTHLY",
          startDate: todayInParis(),
          autoRenew: true,
        })}
        options={{
          ...options,
          plans: options.plans.map((p) => ({
            id: p.id,
            name: p.software.name + " · " + p.name,
          })),
        }}
      />
    </section>
  );
}
