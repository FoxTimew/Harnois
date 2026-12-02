"use client";
import Link from "next/link";
import { DataTable, type DataColumn } from "@/components/data-table/data-table";
import { TableFilters } from "@/components/data-table/filters";
import { subscriptionStatusLabels } from "@/lib/subscription-status";
import { displayCivilDate } from "@/lib/date-only";
import type {
  listOperationalSubscriptions,
  operationalSubscriptionDetail,
} from "@/server/services/operational-subscriptions";
export const subscriptionFilterFields = [
  {
    name: "status",
    label: "Statut",
    options: Object.entries(subscriptionStatusLabels).map(([value, label]) => ({
      value,
      label,
    })),
  },
  {
    name: "capacity",
    label: "Capacité",
    options: [
      { value: "available", label: "Sièges disponibles" },
      { value: "full", label: "Abonnements complets" },
    ],
  },
  {
    name: "renewalDays",
    label: "Renouvellement",
    options: [
      { value: "30", label: "Sous 30 jours" },
      { value: "60", label: "Sous 60 jours" },
    ],
  },
  {
    name: "departed",
    label: "Employés partis",
    options: [{ value: "true", label: "Sièges encore occupés" }],
  },
  {
    name: "current",
    label: "Récurrent",
    options: [{ value: "true", label: "Effectivement actif" }],
  },
  {
    name: "oneTimeYear",
    label: "Achats uniques de l’année",
    type: "text" as const,
  },
];
export function OperationalSubscriptions({
  result,
}: {
  result: Awaited<ReturnType<typeof listOperationalSubscriptions>>;
}) {
  type Row = (typeof result.rows)[number];
  const columns: DataColumn<Row>[] = [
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
          {r.softwareName}
          <span className="block text-xs text-muted-foreground">
            {r.planName} · {r.organizationName ?? "Sans organisation"}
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
      label: "Sièges occupés",
      sort: true,
      cell: (r) => (
        <>
          {r.used} / {r.seats}
          {r.full && (
            <span className="block text-xs text-warning">Complet</span>
          )}
          {!r.usable && (
            <span className="block text-xs text-muted-foreground">
              Abonnement inactif
            </span>
          )}
        </>
      ),
    },
    { id: "available", label: "Disponibles", cell: (r) => r.available },
    {
      id: "nextRenewal",
      label: "Prochaine échéance",
      sort: true,
      cell: (r) => displayCivilDate(r.nextRenewal),
    },
  ];
  return (
    <>
      <p className="mb-5 text-sm text-muted-foreground">
        {result.total} abonnement(s) · {result.available} siège(s) disponible(s)
        · {result.used} occupé(s)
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
        searchPlaceholder="Logiciel ou offre…"
        sortOptions={[
          { value: "name", label: "Logiciel" },
          { value: "nextRenewal", label: "Prochaine échéance" },
          { value: "used", label: "Sièges occupés" },
        ]}
      />
      <DataTable
        {...result}
        columns={columns}
        label="Abonnements — lecture opérationnelle"
      />
    </>
  );
}
export function OperationalSubscription({
  row: r,
}: {
  row: Awaited<ReturnType<typeof operationalSubscriptionDetail>>;
}) {
  return (
    <dl className="grid gap-4 sm:grid-cols-3">
      {[
        ["Statut", subscriptionStatusLabels[r.status]],
        ["Organisation", r.organizationName ?? "Sans organisation"],
        [
          "Sièges occupés",
          `${r.used} / ${r.seats}${r.full ? " · Complet" : ""}`,
        ],
        ["Sièges disponibles", String(r.available)],
        ["Début", displayCivilDate(r.startDate)],
        ["Fin", displayCivilDate(r.endDate)],
        ["Prochaine échéance", displayCivilDate(r.nextRenewal)],
        ["Renouvellement automatique", r.autoRenew ? "Oui" : "Non"],
        ["Employés partis", String(r.departed)],
      ].map(([label, value]) => (
        <div key={label} className="rounded-xl border bg-card p-5">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="mt-2 text-lg font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
