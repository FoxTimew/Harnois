"use client";
import Link from "next/link";
import { DataTable, type DataColumn } from "@/components/data-table/data-table";
import { TableFilters } from "@/components/data-table/filters";
import { DownloadButton } from "@/components/equipment/download";
import { queryString } from "@/lib/table-query";
import { formatCost } from "@/lib/subscription-costs";
import { displayCivilDate } from "@/lib/date-only";
import { invoiceStatusLabels } from "@/lib/invoice-validation";
import type { listInvoices } from "@/server/services/invoices";
export function InvoiceTable({
  result,
  suppliers,
}: {
  result: Awaited<ReturnType<typeof listInvoices>>;
  suppliers: { id: string; name: string }[];
}) {
  const columns: DataColumn<(typeof result.rows)[number]>[] = [
    {
      id: "number",
      label: "Facture",
      required: true,
      sort: true,
      cell: (r) => (
        <Link className="font-medium text-primary" href={`/invoices/${r.id}`}>
          {r.number}
          <span className="mt-1 block text-xs text-muted-foreground">
            {r.supplier.name}
          </span>
        </Link>
      ),
    },
    {
      id: "issueDate",
      label: "Émission",
      sort: true,
      cell: (r) => displayCivilDate(r.issueDate),
    },
    {
      id: "dueDate",
      label: "Échéance",
      sort: true,
      cell: (r) => displayCivilDate(r.dueDate),
    },
    {
      id: "status",
      label: "Statut",
      sort: true,
      cell: (r) => (
        <>
          <span
            className={`rounded-full px-2.5 py-1 text-xs ${r.status === "PAID" ? "bg-primary/10 text-primary" : "bg-muted"}`}
          >
            {invoiceStatusLabels[r.status]}
          </span>
          {r.overdue && (
            <span className="mt-2 block text-xs text-danger">En retard</span>
          )}
        </>
      ),
    },
    { id: "ht", label: "Montant HT", cell: (r) => formatCost(r.amountExclTax) },
    {
      id: "amountInclTax",
      label: "Montant TTC",
      sort: true,
      cell: (r) => formatCost(r.amountInclTax),
    },
  ];
  return (
    <>
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        {[
          ["Factures sélectionnées", result.total.toLocaleString("fr-FR")],
          ["Total HT de la sélection", formatCost(result.totals.ht)],
          ["Total TTC de la sélection", formatCost(result.totals.ttc)],
        ].map(([label, value]) => (
          <article key={label} className="rounded-2xl border bg-card p-5">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-2 text-2xl font-semibold">{value}</p>
          </article>
        ))}
      </div>
      <TableFilters
        query={result.query}
        fields={[
          {
            name: "excludeCancelled",
            label: "Annulations",
            options: [
              { value: "true", label: "Exclure les factures annulées" },
            ],
          },
          { name: "from", label: "Émission depuis", type: "date" },
          { name: "to", label: "Émission jusqu’au", type: "date" },
          {
            name: "supplierId",
            label: "Fournisseur",
            options: suppliers.map((s) => ({ value: s.id, label: s.name })),
          },
          {
            name: "status",
            label: "Statut",
            options: Object.entries(invoiceStatusLabels).map(
              ([value, label]) => ({ value, label }),
            ),
          },
          {
            name: "overdue",
            label: "Retard",
            options: [{ value: "true", label: "En retard uniquement" }],
          },
        ]}
        search
        searchPlaceholder="Numéro ou fournisseur…"
        sortOptions={[
          { value: "issueDate", label: "Date d’émission" },
          { value: "dueDate", label: "Échéance" },
          { value: "amountInclTax", label: "Montant TTC" },
          { value: "number", label: "Numéro" },
        ]}
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <DownloadButton
          url={`/api/invoices/export?${queryString(result.query)}`}
          filename="harnois-factures.csv"
        >
          Exporter pour la comptabilité
        </DownloadButton>
        <p className="text-xs text-muted-foreground">
          Choisissez les deux dates d’émission. Les totaux portent sur toute la
          sélection, y compris les annulations si elles sont sélectionnées.
        </p>
      </div>
      <DataTable {...result} columns={columns} label="Factures" />
    </>
  );
}
