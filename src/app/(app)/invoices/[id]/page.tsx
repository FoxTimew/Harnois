import Link from "next/link";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { invoiceDetail } from "@/server/services/invoices";
import { listAttachments } from "@/server/services/attachments";
import { invoiceStatusLabels } from "@/lib/invoice-validation";
import { displayCivilDate } from "@/lib/date-only";
import { formatCost } from "@/lib/subscription-costs";
import { pageRecord } from "@/server/page-record";
import { PageHeading } from "@/components/layout/page-heading";
import { buttonVariants } from "@/components/ui/button";
import { AttachmentGallery } from "@/components/attachments/gallery";
import { InvoiceStatusActions } from "@/components/invoices/status-actions";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params,
    { user, session } = await requirePageUser(`/invoices/${id}`, {
      permission: { action: "read", resource: "invoices" },
    });
  const actor = { userId: user.id, sessionId: session.id },
    r = await pageRecord(() => invoiceDetail(getDb(), actor, id)),
    files = await listAttachments(getDb(), actor, {
      kind: "invoice",
      parentId: id,
    });
  return (
    <section className="max-w-6xl">
      <Link
        href="/invoices"
        className="mb-4 inline-block text-sm text-muted-foreground"
      >
        ← Factures
      </Link>
      <PageHeading
        eyebrow="FINANCES / FACTURE"
        title={r.number}
        description={r.supplier.name}
      >
        <Link
          className={buttonVariants({ variant: "outline" })}
          href={`/invoices/${id}/edit`}
        >
          Modifier
        </Link>
      </PageHeading>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <span className="rounded-full bg-primary/10 px-3 py-1 text-sm text-primary">
          {invoiceStatusLabels[r.status]}
        </span>
        {r.overdue && (
          <span className="rounded-full bg-danger/10 px-3 py-1 text-sm text-danger">
            En retard
          </span>
        )}
        <p className="text-sm text-muted-foreground">
          Émise le {displayCivilDate(r.issueDate)} · Échéance :{" "}
          {displayCivilDate(r.dueDate)}
          {r.paidAt ? ` · Payée le ${displayCivilDate(r.paidAt)}` : ""}
        </p>
      </div>
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        {[
          ["Montant HT", r.amountExclTax],
          ["TVA", r.taxAmount],
          ["Montant TTC", r.amountInclTax],
        ].map(([label, value]) => (
          <article key={label} className="rounded-2xl border bg-card p-5">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-2 text-2xl font-semibold">{formatCost(value)}</p>
          </article>
        ))}
      </div>
      <div className="space-y-6">
        <InvoiceStatusActions
          id={id}
          updatedAt={r.updatedAt}
          status={r.status}
        />
        <AttachmentGallery
          target={{ kind: "invoice", parentId: id }}
          files={files}
          manage
        />
        <section className="rounded-2xl border bg-card p-5 sm:p-8">
          <h2 className="mb-4 text-lg font-semibold">Rattachements</h2>
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <h3 className="mb-2 text-sm text-muted-foreground">
                Équipements
              </h3>
              {r.equipments.map((e) => (
                <Link
                  className="mb-2 block text-sm text-primary"
                  key={e.id}
                  href={`/equipment/${e.id}`}
                >
                  {e.inventoryNumber} · {e.name}
                </Link>
              ))}
              {!r.equipments.length && (
                <p className="text-sm">Aucun équipement.</p>
              )}
            </div>
            <div>
              <h3 className="mb-2 text-sm text-muted-foreground">
                Abonnements
              </h3>
              {r.subscriptions.map((s) => (
                <Link
                  className="mb-2 block text-sm text-primary"
                  key={s.id}
                  href={`/subscriptions/${s.id}`}
                >
                  {s.plan.software.name} · {s.plan.name}
                </Link>
              ))}
              {!r.subscriptions.length && (
                <p className="text-sm">Aucun abonnement.</p>
              )}
            </div>
          </div>
        </section>
        {(r.notes || r.externalUrl) && (
          <section className="rounded-2xl border bg-card p-5">
            <h2 className="mb-3 font-semibold">Informations complémentaires</h2>
            {r.notes && (
              <p className="text-sm whitespace-pre-wrap">{r.notes}</p>
            )}
            {r.externalUrl && (
              <a
                href={r.externalUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-block text-sm text-primary"
              >
                Ouvrir le lien fournisseur ↗
              </a>
            )}
          </section>
        )}
      </div>
    </section>
  );
}
