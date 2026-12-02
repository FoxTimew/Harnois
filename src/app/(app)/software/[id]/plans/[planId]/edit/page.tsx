import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { softwareDetail } from "@/server/services/software";
import { pageRecord } from "@/server/page-record";
import { DomainEditor } from "@/components/software/domain-editor";
import { MutationButton } from "@/components/software/mutation-button";
import { PageHeading } from "@/components/layout/page-heading";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string; planId: string }>;
}) {
  const { id, planId } = await params,
    { user, session } = await requirePageUser("/software/" + id, {
      permission: { action: "update", resource: "software" },
    });
  const r = await pageRecord(() =>
      softwareDetail(getDb(), { userId: user.id, sessionId: session.id }, id),
    ),
    p = r.plans.find((p) => p.id === planId);
  if (!p) notFound();
  const fields = {
    softwareId: id,
    name: p.name,
    billingCycle: p.billingCycle,
    listPrice: p.listPrice ?? null,
    currency: p.currency,
  };
  return (
    <section className="max-w-4xl">
      <PageHeading title="Modifier l’offre" description={r.name} />
      <DomainEditor
        kind="plan"
        id={p.id}
        updatedAt={p.updatedAt}
        initial={fields}
      />
      <div className="mt-6">
        <MutationButton
          kind="plan"
          redirectTo={"/software/" + id}
          input={{
            id: p.id,
            updatedAt: p.updatedAt,
            operation: "delete",
            fields,
          }}
          confirmation="Supprimer cette offre inutilisée ?"
        >
          Supprimer l’offre inutilisée
        </MutationButton>
      </div>
    </section>
  );
}
