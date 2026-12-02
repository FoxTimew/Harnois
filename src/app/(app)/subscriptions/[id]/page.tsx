import { invoiceLinks } from "@/server/services/invoices";
import { InvoiceLinks } from "@/components/invoices/links";
import Link from "next/link";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { subscriptionDetail } from "@/server/services/subscriptions";
import {
  listLicenses,
  entitlementEmployeeOptions,
} from "@/server/services/licenses";
import { pageRecord } from "@/server/page-record";
import { PageHeading } from "@/components/layout/page-heading";
import { buttonVariants } from "@/components/ui/button";
import { LicenseCards } from "@/components/software/entitlements";
import { GrantPanel } from "@/components/software/grant-panel";
import { MutationButton } from "@/components/software/mutation-button";
import { subscriptionStatusLabels } from "@/lib/subscription-status";
import { formatCost } from "@/lib/subscription-costs";
import { displayCivilDate } from "@/lib/date-only";
import { subscriptionFieldsSchema } from "@/lib/software-validation";
import { operationalSubscriptionDetail } from "@/server/services/operational-subscriptions";
import { OperationalSubscription } from "@/components/software/operational-subscriptions";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params,
    { user, session } = await requirePageUser("/subscriptions/" + id, {
      permission: {
        action: "subscriptions:read-operational",
        resource: "subscriptions",
      },
    });
  if (user.role === "TECHNICIAN") {
    const row = await pageRecord(() =>
      operationalSubscriptionDetail(
        getDb(),
        { userId: user.id, sessionId: session.id },
        id,
      ),
    );
    return (
      <section>
        <PageHeading
          eyebrow="LOGICIELS / ABONNEMENT"
          title={row.softwareName + " · " + row.planName}
          description="Lecture opérationnelle de l’abonnement."
        />
        <OperationalSubscription row={row} />
      </section>
    );
  }
  const actor = { userId: user.id, sessionId: session.id },
    r = await pageRecord(() => subscriptionDetail(getDb(), actor, id)),
    licenses = await listLicenses(getDb(), actor, {
      subscriptionId: id,
      pageSize: 100,
    }),
    employees = await entitlementEmployeeOptions(getDb(), actor);
  const invoices = await invoiceLinks(getDb(), actor, "subscription", id);
  const fields = subscriptionFieldsSchema.parse({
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
  });
  return (
    <section>
      <PageHeading
        eyebrow="LOGICIELS / ABONNEMENT"
        title={r.plan.software.name + " · " + r.plan.name}
        description={
          subscriptionStatusLabels[r.status] +
          " · " +
          (r.organization?.name ?? "Toutes organisations")
        }
      >
        {r.storedStatus !== "CANCELLED" && (
          <Link
            className={buttonVariants({ variant: "outline" })}
            href={`/subscriptions/${id}/edit`}
          >
            {r.status === "EXPIRED" ? "Renouveler" : "Modifier"}
          </Link>
        )}
      </PageHeading>
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        {[
          [
            "Sièges utilisés",
            r.used + " / " + r.seats + (r.full ? " · Complet" : ""),
          ],
          ["Récurrent mensuel HT", formatCost(r.costs.monthly)],
          ["Récurrent annuel HT", formatCost(r.costs.annual)],
          [
            "Prochaine échéance",
            displayCivilDate(r.nextRenewal) +
              (r.renewalSoon ? " · Sous 30 jours" : ""),
          ],
          [
            "Sièges d’employés partis",
            r.departed +
              " · " +
              formatCost(r.costs.departedMonthly) +
              " HT/mois",
          ],
          ["Achat unique HT", formatCost(r.costs.oneTime)],
        ].map(([label, v]) => (
          <article key={label} className="rounded-xl border bg-card p-5">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-2 text-xl font-semibold">{v}</p>
          </article>
        ))}
      </div>
      <p className="mb-6 text-sm text-muted-foreground">
        Du {displayCivilDate(r.startDate)} au {displayCivilDate(r.endDate)} ·
        Renouvellement automatique : {r.autoRenew ? "oui" : "non"}. Les licences
        non retirées occupent toujours un siège.
      </p>
      <div className="mb-6 flex flex-wrap gap-3">
        {r.status === "TRIAL" && (
          <MutationButton
            kind="subscription"
            input={{
              id,
              updatedAt: r.updatedAt,
              operation: "activate",
              fields,
            }}
          >
            Activer l’abonnement
          </MutationButton>
        )}
        {r.storedStatus !== "CANCELLED" && (
          <MutationButton
            kind="subscription"
            input={{ id, updatedAt: r.updatedAt, operation: "cancel", fields }}
            confirmation="Annuler immédiatement ? Les licences seront inactives et conservées."
          >
            Annuler immédiatement
          </MutationButton>
        )}
      </div>
      <div className="mb-6">
        <InvoiceLinks result={invoices} kind="subscription" parentId={id} />
      </div>
      <h2 className="mb-4 text-xl font-semibold">Licences et historique</h2>
      <LicenseCards rows={licenses.rows} manage />
      {licenses.total > 100 && (
        <Link href={"/licenses?subscriptionId=" + id}>
          Voir toutes les licences ({licenses.total})
        </Link>
      )}
      {r.usable && (
        <div className="mt-6">
          <GrantPanel
            kind="licenses"
            parentId={id}
            employees={employees.filter(
              (e) =>
                !licenses.rows.some(
                  (l) => l.employeeId === e.id && !l.revokedAt,
                ),
            )}
            available={r.seats - r.used}
          />
        </div>
      )}
    </section>
  );
}
