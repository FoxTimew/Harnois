import { requirePageUser } from "@/server/auth/require-page-user";
import { DomainEditor } from "@/components/software/domain-editor";
import { PageHeading } from "@/components/layout/page-heading";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await requirePageUser("/software/" + id + "/plans/new", {
    permission: { action: "create", resource: "software" },
  });
  return (
    <section className="max-w-4xl">
      <PageHeading
        title="Ajouter une offre"
        description="Le prix catalogue ne modifie pas le prix réel des abonnements."
      />
      <DomainEditor
        kind="plan"
        initial={{
          softwareId: id,
          name: "Standard",
          billingCycle: "MONTHLY",
          listPrice: null,
          currency: "EUR",
        }}
      />
    </section>
  );
}
