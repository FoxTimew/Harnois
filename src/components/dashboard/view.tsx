import Link from "next/link";
import {
  ArrowUpRight,
  Monitor,
  Clock3,
  ShieldCheck,
  Layers,
} from "lucide-react";
import { formatCost } from "@/lib/subscription-costs";
import { equipmentStatusLabels } from "@/lib/equipment-validation";
import { displayCivilDate, addCivilDays } from "@/lib/date-only";
import { queryString } from "@/lib/table-query";
import { subscriptionStatusLabels } from "@/lib/subscription-status";
import { PageHeading } from "@/components/layout/page-heading";
import { buttonVariants } from "@/components/ui/button";
import { DashboardChart } from "./chart";
import { DashboardRefresh } from "./refresh";
import type { getDashboard } from "@/server/services/dashboard";
import {
  ticketPriorityLabels,
  ticketPriorities,
} from "@/lib/ticket-validation";
function Metric({
  label,
  value,
  detail,
  scope,
  href,
  icon: Icon = Layers,
}: {
  label: string;
  value: string | number;
  detail?: string;
  scope: string;
  href: string;
  icon?: typeof Layers;
}) {
  return (
    <Link
      prefetch={false}
      href={href}
      className="group rounded-2xl border bg-card p-5 transition-colors hover:border-primary/50"
    >
      <div className="flex items-center justify-between">
        <span className="rounded-lg bg-primary/10 p-2 text-primary">
          <Icon className="size-4" />
        </span>
        <ArrowUpRight className="size-4 text-muted-foreground group-hover:text-primary" />
      </div>
      <p className="mt-5 text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight break-words tabular-nums">
        {value}
      </p>
      {detail && <p className="mt-2 text-xs text-muted-foreground">{detail}</p>}
      <p className="mt-4 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
        {scope}
      </p>
    </Link>
  );
}
export function DashboardView({
  data: d,
}: {
  data: Awaited<ReturnType<typeof getDashboard>>;
}) {
  const org = d.query.organizationId,
    scoped =
      d.organizations.find((o) => o.id === org)?.name ??
      (org ? "Organisation inconnue" : "Toutes organisations");
  const link = (
    path: string,
    filters: Record<string, unknown> = {},
    organization = false,
  ) =>
    path +
    "?" +
    queryString({
      ...filters,
      ...(organization ? { organizationId: org } : {}),
    });
  const subs = d.subscriptions.rows,
    available = subs.reduce((sum, s) => sum + s.available, 0),
    full = subs.filter((s) => s.full).length,
    renewals = subs.filter((s) => s.renewal60);
  const f = d.financial;
  return (
    <section>
      <PageHeading
        eyebrow="PILOTAGE / VUE D’ENSEMBLE"
        title="Tableau de bord"
        description={
          "Votre parc et les points à suivre · " + displayCivilDate(d.today)
        }
      >
        <DashboardRefresh />
        <Link
          className={buttonVariants({ variant: "outline" })}
          href="/assignments"
        >
          Voir les assignations
        </Link>
      </PageHeading>
      <form
        className="mb-8 flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4"
        action="/dashboard"
      >
        <label className="min-w-48 flex-1 text-xs text-muted-foreground">
          Organisation
          <select
            name="organizationId"
            className="field mt-2"
            defaultValue={org ?? ""}
          >
            <option value="">Toutes organisations</option>
            {d.organizations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <button className={buttonVariants()}>Appliquer</button>
        <p className="w-full text-xs text-muted-foreground">
          Le parc et les factures restent globaux. Les abonnements suivent leur
          organisation budgétaire ; les assignations et comptes suivent les
          employés, les tickets suivent leur demandeur.
        </p>
      </form>
      <h2 className="mb-4 text-lg font-semibold">À suivre</h2>
      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          label="Matériel non restitué après départ"
          value={d.assignments.departed}
          scope={scoped}
          href={link("/equipment", { departed: "true" }, true)}
          icon={Monitor}
        />
        <Metric
          label="Prêts en retard"
          value={d.assignments.lateLoans}
          scope={scoped}
          href={link("/equipment", { lateLoan: "true" }, true)}
          icon={Clock3}
        />
        <Metric
          label="Garanties sous 60 jours"
          value={d.park.warranty}
          detail={
            "Jusqu’au " + displayCivilDate(d.windows.warrantyTo) + " inclus"
          }
          scope="Global · hors matériel réformé"
          href={link("/equipment", { warranty: "soon" })}
          icon={ShieldCheck}
        />
        <Metric
          label="Renouvellements sous 60 jours"
          value={renewals.length}
          scope={scoped + " · abonnements"}
          href={link(
            "/subscriptions",
            { renewalDays: "60", sort: "nextRenewal" },
            true,
          )}
          icon={Clock3}
        />
      </div>
      <section className="mb-8" aria-label="Indicateurs des checklists">
        <h2 className="mb-4 text-lg font-semibold">Arrivées et départs</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Metric
            label="Checklists en retard"
            value={d.checklists.lateChecklists}
            detail="Au moins une tâche obligatoire échue"
            scope={scoped + " · employés"}
            href={link("/checklists", { late: "true" }, true)}
            icon={Clock3}
          />
          <Metric
            label="Tâches en retard"
            value={d.checklists.lateTasks}
            detail="Obligatoires et facultatives, checklists actives"
            scope={scoped + " · employés"}
            href={link("/checklists", { taskLate: "true" }, true)}
            icon={Clock3}
          />
        </div>
      </section>
      <section className="mb-8" aria-label="Indicateurs des tickets">
        <h2 className="mb-4 text-lg font-semibold">Tickets ouverts</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {[...ticketPriorities].reverse().map((priority) => (
            <Metric
              key={priority}
              label={ticketPriorityLabels[priority]}
              value={
                d.tickets.priorities.find((p) => p.priority === priority)
                  ?.count ?? 0
              }
              scope={scoped + " · demandeurs"}
              href={link("/tickets", { open: "true", priority }, true)}
            />
          ))}
          <Metric
            label="Tickets en retard"
            value={d.tickets.overdue}
            icon={Clock3}
            scope={scoped + " · demandeurs"}
            href={link(
              "/tickets",
              { overdue: "true", sort: "dueAt", order: "asc" },
              true,
            )}
          />
        </div>
      </section>
      {f && (
        <section className="mb-8">
          <h2 className="mb-4 text-lg font-semibold">Finances</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Metric
              label="Abonnements mensuels HT"
              value={formatCost(f.costs.monthly)}
              scope={scoped + " · budget"}
              href={link("/subscriptions", { current: "true" }, true)}
            />
            <Metric
              label="Abonnements annuels HT"
              value={formatCost(f.costs.annual)}
              scope={scoped + " · budget"}
              href={link("/subscriptions", { current: "true" }, true)}
            />
            <Metric
              label={"Achats uniques HT · " + d.today.slice(0, 4)}
              value={formatCost(f.costs.oneTime)}
              scope={scoped + " · budget"}
              href={link(
                "/subscriptions",
                { oneTimeYear: d.today.slice(0, 4) },
                true,
              )}
            />
            <Metric
              label="Sièges d’employés partis · HT/mois"
              value={formatCost(f.costs.departedMonthly)}
              detail={
                subs.reduce((sum, s) => sum + s.departed, 0) +
                " siège(s) encore occupé(s)"
              }
              scope={scoped + " · budget"}
              href={link("/subscriptions", { departed: "true" }, true)}
            />
            <Metric
              label="Valeur d’achat du parc HT"
              value={formatCost(f.valuation.purchase)}
              detail={f.valuation.count + " équipement(s) évaluables"}
              scope="Global · hors matériel réformé"
              href={link("/equipment", { valuation: "eligible" })}
            />
            <Metric
              label="Valeur nette comptable HT"
              value={formatCost(f.valuation.net)}
              detail="Amortissement linéaire en jours civils"
              scope="Global · hors matériel réformé"
              href={link("/equipment", { valuation: "eligible" })}
            />
            <Metric
              label="Matériel non évaluable"
              value={f.valuation.notEvaluable}
              detail="Prix, date ou durée manquants ; achat futur"
              scope="Global · hors matériel réformé"
              href={link("/equipment", { valuation: "missing" })}
            />
            <Metric
              label="Factures en retard TTC"
              value={formatCost(f.invoices.overdueTtc)}
              detail={f.invoices.overdueCount + " facture(s)"}
              scope="Global"
              href={link("/invoices", { overdue: "true" })}
            />
          </div>
        </section>
      )}
      <div className="mb-8 grid gap-5 lg:grid-cols-2">
        <DashboardChart
          title={`Parc par statut · ${d.park.total} équipements · global`}
          rows={d.park.statuses.map((r) => ({
            label:
              equipmentStatusLabels[
                r.status as keyof typeof equipmentStatusLabels
              ],
            value: String(r.count),
            href: link("/equipment", { status: r.status }),
          }))}
        />
        <DashboardChart
          title="Parc par catégorie · global"
          rows={d.park.categories.map((r) => ({
            label: r.name,
            value: String(r.count),
            href: link("/equipment", {
              categoryId: r.id,
              categoryExact: "true",
            }),
          }))}
        />
      </div>
      <h2 className="mb-4 text-lg font-semibold">Logiciels et accès</h2>
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          label="Sièges disponibles"
          value={available}
          detail={
            subs.filter((s) => s.available > 0).length +
            " abonnement(s) utilisable(s)"
          }
          scope={scoped + " · budget"}
          href={link("/subscriptions", { capacity: "available" }, true)}
        />
        <Metric
          label="Abonnements complets"
          value={full}
          scope={scoped + " · budget"}
          href={link("/subscriptions", { capacity: "full" }, true)}
        />
        <Metric
          label="Comptes à revoir"
          value={d.review.total}
          detail="Un compte peut cumuler plusieurs motifs"
          scope={scoped + " · accès"}
          href={link("/accounts", { review: "true" }, true)}
        />
        <Metric
          label="Accès d’employés partis"
          value={d.review.departed}
          detail="Comptes concernés"
          scope={scoped + " · accès"}
          href={link(
            "/accounts",
            { review: "true", reviewReason: "DEPARTED" },
            true,
          )}
        />
      </div>
      <div className="mb-8 flex flex-wrap gap-3 text-sm">
        <Link
          className="text-primary underline"
          href={link(
            "/accounts",
            { review: "true", reviewReason: "SHARED_NO_MFA" },
            true,
          )}
        >
          Partagés sans MFA : {d.review.shared}
        </Link>
        <Link
          className="text-primary underline"
          href={link(
            "/accounts",
            { review: "true", reviewReason: "OVERDUE" },
            true,
          )}
        >
          Revue ancienne ou absente : {d.review.overdue}
        </Link>
        <p className="w-full text-xs text-muted-foreground">
          Les comptes partagés peuvent appartenir à plusieurs organisations :
          leurs sous-totaux ne s’additionnent pas.
        </p>
      </div>
      <div className="mb-8 grid gap-5 lg:grid-cols-2">
        <section className="min-w-0 rounded-2xl border bg-card p-5">
          <h2 className="mb-4 text-base font-semibold">
            Sièges disponibles par abonnement
          </h2>
          <ul className="max-h-96 space-y-3 overflow-y-auto">
            {subs.map((s) => (
              <li
                key={s.id}
                className="flex items-center justify-between gap-3 border-b pb-3 text-sm"
              >
                <Link
                  prefetch={false}
                  className="min-w-0 text-primary"
                  href={"/subscriptions/" + s.id}
                >
                  {s.softwareName} · {s.planName}
                  <span className="block text-xs text-muted-foreground">
                    {subscriptionStatusLabels[s.status]} · {s.used}/{s.seats}{" "}
                    occupés
                  </span>
                </Link>
                <span className="rounded-lg bg-muted px-3 py-2 font-semibold tabular-nums">
                  {s.available}
                </span>
              </li>
            ))}
          </ul>
          {!subs.length && (
            <p className="text-sm text-muted-foreground">Aucun abonnement.</p>
          )}
        </section>
        <section className="min-w-0 rounded-2xl border bg-card p-5">
          <h2 className="mb-4 text-base font-semibold">
            Prochaines échéances · sous 60 jours
          </h2>
          <ul className="max-h-96 space-y-3 overflow-y-auto">
            {[...renewals]
              .sort((a, b) => a.nextRenewal!.localeCompare(b.nextRenewal!))
              .map((s) => (
                <li
                  key={s.id}
                  className="flex items-center justify-between gap-3 border-b pb-3 text-sm"
                >
                  <Link
                    prefetch={false}
                    className="text-primary"
                    href={"/subscriptions/" + s.id}
                  >
                    {s.softwareName} · {s.planName}
                  </Link>
                  <span className="shrink-0 text-xs tabular-nums">
                    {displayCivilDate(s.nextRenewal)}
                  </span>
                </li>
              ))}
          </ul>
          {!renewals.length && (
            <p className="text-sm text-muted-foreground">
              Aucune échéance dans cette fenêtre.
            </p>
          )}
        </section>
      </div>
      {f && (
        <DashboardChart
          title="Dépenses HT · 12 mois glissants · global"
          money
          rows={f.invoices.months.map((m) => {
            const [year, month] = m.month.split("-").map(Number),
              nextMonth = new Date(Date.UTC(year, month, 1))
                .toISOString()
                .slice(0, 10),
              last = addCivilDays(nextMonth, -1);
            return {
              label: new Intl.DateTimeFormat("fr-FR", {
                month: "short",
                year: "numeric",
                timeZone: "UTC",
              }).format(new Date(m.month)),
              value: m.amount,
              href: link("/invoices", {
                from: m.month,
                to: last > d.today ? d.today : last,
                excludeCancelled: "true",
              }),
            };
          })}
        />
      )}
    </section>
  );
}
