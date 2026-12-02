"use client";
import Link from "next/link";
import Image from "next/image";
import { DataTable, type DataColumn } from "@/components/data-table/data-table";
import { TableFilters } from "@/components/data-table/filters";
import { DownloadButton } from "@/components/equipment/download";
import { queryString } from "@/lib/table-query";
import { formatCost } from "@/lib/subscription-costs";
import { subscriptionStatusLabels } from "@/lib/subscription-status";
import { displayCivilDate } from "@/lib/date-only";
import type { listSoftware } from "@/server/services/software";
import type { listSubscriptions } from "@/server/services/subscriptions";
import type { listSoftwareAccounts } from "@/server/services/software-accounts";
import { MutationButton } from "./mutation-button";
export function SoftwareInitials({
  name,
  logo,
}: {
  name: string;
  logo?: { id: string; width: number | null; height: number | null } | null;
}) {
  if (logo)
    return (
      <Image
        unoptimized
        src={`/api/attachments/${logo.id}`}
        width={logo.width ?? 80}
        height={logo.height ?? 80}
        alt={`Logo ${name}`}
        className="size-10 shrink-0 rounded-xl object-contain"
      />
    );
  return (
    <span
      aria-hidden
      className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-sm font-bold text-primary"
    >
      {name
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0])
        .join("")
        .toUpperCase()}
    </span>
  );
}
import { subscriptionFilterFields } from "./operational-subscriptions";
import { reviewLabels } from "@/lib/software-validation";
export function SoftwareTable({
  result,
}: {
  result: Awaited<ReturnType<typeof listSoftware>>;
}) {
  const columns: DataColumn<(typeof result.rows)[number]>[] = [
    {
      id: "name",
      label: "Logiciel",
      sort: true,
      required: true,
      cell: (r) => (
        <Link
          href={"/software/" + r.id}
          className="flex items-center gap-3 font-medium text-primary"
        >
          <SoftwareInitials name={r.name} logo={r.logo} />
          {r.name}
        </Link>
      ),
    },
    { id: "vendor", label: "Éditeur", cell: (r) => r.vendor ?? "—" },
    { id: "category", label: "Catégorie", cell: (r) => r.category ?? "—" },
    { id: "plans", label: "Offres", cell: (r) => r._count.plans },
    { id: "accounts", label: "Comptes", cell: (r) => r._count.accounts },
  ];
  return (
    <>
      <TableFilters
        query={result.query}
        fields={[]}
        search
        searchPlaceholder="Logiciel, éditeur, catégorie…"
        sortOptions={[{ value: "name", label: "Nom" }]}
      />
      <DataTable
        {...result}
        columns={columns}
        label="Catalogue des logiciels"
      />
    </>
  );
}
export function SubscriptionTable({
  result,
}: {
  result: Awaited<ReturnType<typeof listSubscriptions>>;
}) {
  const columns: DataColumn<(typeof result.rows)[number]>[] = [
    {
      id: "name",
      label: "Logiciel / offre",
      sort: true,
      required: true,
      cell: (r) => (
        <Link
          className="font-medium text-primary"
          href={"/subscriptions/" + r.id}
        >
          {r.plan.software.name}
          <span className="mt-1 block text-xs text-muted-foreground">
            {r.plan.name}
          </span>
        </Link>
      ),
    },
    {
      id: "status",
      label: "Statut",
      sort: true,
      cell: (r) => subscriptionStatusLabels[r.status],
    },
    {
      id: "used",
      label: "Sièges",
      sort: true,
      cell: (r) => (
        <>
          {r.used} / {r.seats}
          {r.full && (
            <span className="block text-xs text-warning">Complet</span>
          )}
          {r.departed > 0 && (
            <span className="block text-xs text-danger">
              {r.departed} employé(s) parti(s) ·{" "}
              {formatCost(r.costs.departedMonthly)} HT/mois
            </span>
          )}
        </>
      ),
    },
    {
      id: "nextRenewal",
      label: "Prochaine échéance",
      sort: true,
      cell: (r) => (
        <>
          {displayCivilDate(r.nextRenewal)}
          {r.renewalSoon && (
            <span className="block text-xs text-warning">Sous 30 jours</span>
          )}
        </>
      ),
    },
    {
      id: "monthly",
      label: "Mensuel HT",
      cell: (r) => formatCost(r.costs.monthly),
    },
    {
      id: "annual",
      label: "Annuel HT",
      cell: (r) => formatCost(r.costs.annual),
    },
  ];
  return (
    <>
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {[
          ["Récurrent mensuel HT", result.totals.monthly],
          ["Récurrent annuel HT", result.totals.annual],
          ["Achats uniques HT (hors récurrent)", result.totals.oneTime],
        ].map(([label, v]) => (
          <div key={label} className="rounded-xl border bg-card p-5">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-2 text-2xl font-semibold">{formatCost(v)}</p>
          </div>
        ))}
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        {result.total} abonnement(s) · {result.available} siège(s) disponible(s)
      </p>
      <TableFilters
        query={result.query}
        fields={[
          ...subscriptionFilterFields,
          {
            name: "organizationId",
            label: "Organisation budgétaire",
            options: result.organizations.map((r) => ({
              value: r.id,
              label: r.name,
            })),
          },
        ]}
        search
        searchPlaceholder="Logiciel, offre, contrat…"
        sortOptions={[
          { value: "name", label: "Logiciel" },
          { value: "nextRenewal", label: "Prochaine échéance" },
          { value: "used", label: "Sièges utilisés" },
        ]}
      />
      <div className="mb-4">
        <DownloadButton
          url={"/api/subscriptions/export?" + queryString(result.query)}
          filename="harnois-abonnements.csv"
        >
          Exporter en CSV
        </DownloadButton>
      </div>
      <DataTable {...result} columns={columns} label="Abonnements" />
    </>
  );
}
export function AccountsTable({
  result,
  manage,
}: {
  result: Awaited<ReturnType<typeof listSoftwareAccounts>>;
  manage: boolean;
}) {
  const columns: DataColumn<(typeof result.rows)[number]>[] = [
    {
      id: "name",
      label: "Compte",
      required: true,
      cell: (r) => (
        <Link
          className="font-medium break-all text-primary"
          href={"/accounts/" + r.id}
        >
          {r.identifier}
          <span className="mt-1 block text-xs text-muted-foreground">
            {r.software.name}
          </span>
        </Link>
      ),
    },
    {
      id: "status",
      label: "Statut",
      cell: (r) =>
        r.status === "ACTIVE"
          ? "Actif"
          : r.status === "SUSPENDED"
            ? "Suspendu"
            : "Archivé",
    },
    {
      id: "sharing",
      label: "Protection",
      cell: (r) => (
        <>
          {r.isShared ? "Partagé" : "Personnel"}
          <span className="block text-xs text-muted-foreground">
            MFA {r.mfaEnabled ? "activée" : "absente"}
          </span>
        </>
      ),
    },
    { id: "used", label: "Accès actifs", cell: (r) => r.used },
    {
      id: "review",
      label: "Revue des accès",
      cell: (r) => (
        <ul className="space-y-1">
          {r.reasons.map((reason) => (
            <li key={reason} className="text-xs text-warning">
              {reviewLabels[reason]}
            </li>
          ))}
          {!r.reasons.length && (
            <li className="text-xs text-muted-foreground">À jour</li>
          )}
        </ul>
      ),
    },
    ...(manage
      ? [
          {
            id: "action",
            label: "Action",
            cell: (r: (typeof result.rows)[number]) =>
              r.status !== "DELETED" ? (
                <MutationButton kind="review" input={r.id}>
                  Marquer comme revu
                </MutationButton>
              ) : null,
          },
        ]
      : []),
  ];
  return (
    <>
      <TableFilters
        query={result.query}
        fields={[
          {
            name: "organizationId",
            label: "Organisation des accès",
            options: result.organizations.map((r) => ({
              value: r.id,
              label: r.name,
            })),
          },
          {
            name: "review",
            label: "Revue",
            options: [{ value: "true", label: "Comptes à revoir" }],
          },
          {
            name: "reviewReason",
            label: "Motif",
            options: Object.entries(reviewLabels).map(([value, label]) => ({
              value,
              label,
            })),
          },
          {
            name: "status",
            label: "Statut",
            options: [
              { value: "ACTIVE", label: "Actif" },
              { value: "SUSPENDED", label: "Suspendu" },
              { value: "DELETED", label: "Archivé" },
            ],
          },
        ]}
        search
        searchPlaceholder="Identifiant ou logiciel…"
        sortOptions={[
          {
            value: result.query.review ? "priority" : "name",
            label: result.query.review ? "Priorité de revue" : "Identifiant",
          },
        ]}
      />
      {manage && (
        <div className="mb-4">
          <DownloadButton
            url={"/api/accounts/export?" + queryString(result.query)}
            filename="harnois-comptes.csv"
          >
            Exporter en CSV
          </DownloadButton>
        </div>
      )}
      <DataTable
        {...result}
        columns={columns}
        label={result.query.review ? "Revue des accès" : "Comptes logiciels"}
      />
    </>
  );
}
