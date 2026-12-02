import { listAttachments } from "@/server/services/attachments";
import { AttachmentGallery } from "@/components/attachments/gallery";
import Link from "next/link";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { softwareDetail } from "@/server/services/software";
import { pageRecord } from "@/server/page-record";
import { PageHeading } from "@/components/layout/page-heading";
import { buttonVariants } from "@/components/ui/button";
import {
  SoftwareInitials,
  SubscriptionTable,
} from "@/components/software/tables";
import { MutationButton } from "@/components/software/mutation-button";
import { formatCost } from "@/lib/subscription-costs";
import { cycleLabels } from "@/lib/software-validation";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params,
    { user, session } = await requirePageUser("/software/" + id, {
      permission: { action: "read", resource: "software" },
    });
  const row = await pageRecord(() =>
    softwareDetail(getDb(), { userId: user.id, sessionId: session.id }, id),
  );
  const fields = {
    name: row.name,
    vendor: row.vendor,
    category: row.category,
    website: row.website,
    description: row.description,
    supplierId: row.supplierId,
  };
  const logos = await listAttachments(
    getDb(),
    { userId: user.id, sessionId: session.id },
    { kind: "software", parentId: id },
  );
  return (
    <section>
      <PageHeading
        eyebrow="CATALOGUE / LOGICIEL"
        title={row.name}
        description={row.vendor ?? "Éditeur non renseigné"}
      >
        <SoftwareInitials name={row.name} logo={row.logo} />
        {row.financial && (
          <Link
            className={buttonVariants({ variant: "outline" })}
            href={`/software/${id}/edit`}
          >
            Modifier
          </Link>
        )}
      </PageHeading>
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <article className="rounded-xl border bg-card p-5 sm:col-span-2">
          <p className="text-sm">{row.description ?? "Aucune description."}</p>
          {row.website && (
            <a
              href={row.website}
              rel="noopener noreferrer"
              target="_blank"
              className="mt-3 inline-block text-sm text-primary"
            >
              Site de l’éditeur ↗
            </a>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            {row.category ?? "Sans catégorie"} ·{" "}
            {row.supplier?.name ?? "Sans fournisseur"}
          </p>
        </article>
        <article className="rounded-xl border bg-card p-5">
          <p className="text-xs text-muted-foreground">
            Sièges occupés / achetés
          </p>
          <p className="mt-2 text-3xl font-semibold">
            {row.used} / {row.seats}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            Tous contrats, historiques inclus.
          </p>
        </article>
      </div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Offres catalogue</h2>
        {row.financial && (
          <Link className={buttonVariants()} href={`/software/${id}/plans/new`}>
            Ajouter une offre
          </Link>
        )}
      </div>
      <div className="mb-8 grid gap-4 sm:grid-cols-2">
        {row.plans.map((p) => (
          <article className="rounded-xl border bg-card p-5" key={p.id}>
            <h3 className="font-semibold">{p.name}</h3>
            <p className="mt-2 text-sm text-muted-foreground">
              {cycleLabels[p.billingCycle]}
              {p.listPrice !== undefined && p.listPrice !== null
                ? ` · ${formatCost(p.listPrice)} HT / siège`
                : ""}
            </p>
            {row.financial && (
              <Link
                className="mt-3 inline-block text-sm text-primary"
                href={`/software/${id}/plans/${p.id}/edit`}
              >
                Modifier l’offre →
              </Link>
            )}
          </article>
        ))}
      </div>
      {row.subscriptions && (
        <section className="mb-8">
          <div className="mb-4 flex flex-wrap justify-between gap-3">
            <h2 className="text-xl font-semibold">Abonnements</h2>
            <Link className={buttonVariants()} href="/subscriptions/new">
              Ajouter un abonnement
            </Link>
          </div>
          <SubscriptionTable result={row.subscriptions} />
        </section>
      )}
      <h2 className="mb-4 text-xl font-semibold">Comptes sur ce logiciel</h2>
      <div className="mb-8 grid gap-3 sm:grid-cols-2">
        {row.accounts.map((a) => (
          <Link
            className="rounded-xl border bg-card p-5 text-sm break-all text-primary"
            key={a.id}
            href={"/accounts/" + a.id}
          >
            {a.identifier}
          </Link>
        ))}
        {!row.accounts.length && (
          <p className="text-sm text-muted-foreground">
            Aucun compte référencé.
          </p>
        )}
      </div>
      {row.financial && (
        <MutationButton
          kind="software"
          redirectTo="/software"
          input={{ id, updatedAt: row.updatedAt, operation: "delete", fields }}
          confirmation="Supprimer ce logiciel uniquement s’il n’a jamais été utilisé ?"
        >
          Supprimer le logiciel inutilisé
        </MutationButton>
      )}
      <div className="mt-6">
        <AttachmentGallery
          target={{ kind: "software", parentId: id }}
          files={logos}
          manage={row.financial}
          title="Logo du logiciel"
        />
      </div>
    </section>
  );
}
