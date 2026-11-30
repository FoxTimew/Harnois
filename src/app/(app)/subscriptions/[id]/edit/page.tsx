import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import {
  subscriptionDetail,
  subscriptionOptions,
} from "@/server/services/subscriptions";
import { pageRecord } from "@/server/page-record";
import { DomainEditor } from "@/components/software/domain-editor";
import { PageHeading } from "@/components/layout/page-heading";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params,
    { user, session } = await requirePageUser(
      "/subscriptions/" + id + "/edit",
      { permission: { action: "update", resource: "subscriptions" } },
    );
  const actor = { userId: user.id, sessionId: session.id },
    r = await pageRecord(() => subscriptionDetail(getDb(), actor, id)),
    options = await subscriptionOptions(getDb(), actor);
  return (
    <section className="max-w-4xl">
      <PageHeading
        title={
          r.status === "EXPIRED"
            ? "Renouveler l’abonnement"
            : "Modifier l’abonnement"
        }
        description={r.plan.software.name}
      />
      <DomainEditor
        kind="subscription"
        id={id}
        updatedAt={r.updatedAt}
        operation={r.status === "EXPIRED" ? "renew" : "save"}
        initial={{
          planId: r.planId,
          organizationId: r.organizationId,
          seats: r.seats,
          unitPrice: r.unitPrice,
          billingCycle: r.billingCycle,
          currency: r.currency,
          startDate: r.startDate,
          renewalDate: r.renewalDate,
          endDate: r.endDate,
          autoRenew: r.autoRenew,
          contractRef: r.contractRef,
          notes: r.notes,
        }}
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
