"use client";
import Link from "next/link";
import { DataTable, type DataColumn } from "@/components/data-table/data-table";
import {
  TableFilters,
  type FilterField,
} from "@/components/data-table/filters";
import {
  ticketStatuses,
  ticketPriorities,
  ticketTypes,
  ticketStatusLabels,
  ticketPriorityLabels,
  ticketTypeLabels,
} from "@/lib/ticket-validation";
import type { listTickets, ticketOptions } from "@/server/services/tickets";
import { ticketDate } from "./client";
export function TicketTable({
  result,
  options,
}: {
  result: Awaited<ReturnType<typeof listTickets>>;
  options: Awaited<ReturnType<typeof ticketOptions>>;
}) {
  const fields: FilterField[] = [
    {
      name: "open",
      label: "Cycle",
      options: [
        { value: "true", label: "Tickets ouverts" },
        { value: "false", label: "Résolus ou fermés" },
      ],
    },
    {
      name: "status",
      label: "Statut",
      options: ticketStatuses.map((value) => ({
        value,
        label: ticketStatusLabels[value],
      })),
    },
    {
      name: "priority",
      label: "Priorité",
      options: ticketPriorities.map((value) => ({
        value,
        label: ticketPriorityLabels[value],
      })),
    },
    {
      name: "type",
      label: "Type",
      options: ticketTypes.map((value) => ({
        value,
        label: ticketTypeLabels[value],
      })),
    },
    {
      name: "overdue",
      label: "Retard",
      options: [
        { value: "true", label: "En retard" },
        { value: "false", label: "Sans retard" },
      ],
    },
    {
      name: "equipmentId",
      label: "Équipement",
      options: options.equipment.map((e) => ({
        value: e.id,
        label: e.assetTag + " · " + e.name,
      })),
    },
    {
      name: "softwareId",
      label: "Logiciel",
      options: options.software.map((s) => ({ value: s.id, label: s.name })),
    },
    ...(result.it
      ? [
          {
            name: "assigneeId",
            label: "Assigné",
            options: options.assignees.map((u) => ({
              value: u.id,
              label: u.name,
            })),
          },
          {
            name: "requesterId",
            label: "Demandeur",
            options: options.employees.map((e) => ({
              value: e.id,
              label: e.firstName + " " + e.lastName,
            })),
          },
          {
            name: "assignedToMe",
            label: "Prise en charge",
            options: [{ value: "true", label: "Assignés à moi" }],
          },
        ]
      : []),
  ];
  const columns: DataColumn<(typeof result.rows)[number]>[] = [
    {
      id: "number",
      label: "Ticket",
      required: true,
      sort: true,
      cell: (r) => (
        <Link className="font-medium text-primary" href={"/tickets/" + r.id}>
          #{r.number}
          <span className="mt-1 block text-foreground">{r.title}</span>
        </Link>
      ),
    },
    {
      id: "status",
      label: "Statut",
      cell: (r) => (
        <>
          <span className="rounded-full bg-muted px-2.5 py-1 text-xs">
            {ticketStatusLabels[r.status]}
          </span>
          {r.overdue && (
            <span className="mt-2 block text-xs font-medium text-danger">
              En retard
            </span>
          )}
        </>
      ),
    },
    {
      id: "priority",
      label: "Priorité",
      sort: true,
      cell: (r) => (
        <span
          className={r.priority === "URGENT" ? "font-semibold text-danger" : ""}
        >
          {ticketPriorityLabels[r.priority]}
        </span>
      ),
    },
    {
      id: "requester",
      label: "Demandeur",
      cell: (r) => r.requester.firstName + " " + r.requester.lastName,
    },
    {
      id: "assignee",
      label: "Assigné",
      cell: (r) =>
        r.assignee
          ? r.assignee.name + (r.assignee.available ? "" : " (indisponible)")
          : "Non assigné",
    },
    {
      id: "dueAt",
      label: "Échéance · Paris",
      sort: true,
      cell: (r) => ticketDate(r.dueAt),
    },
    {
      id: "createdAt",
      label: "Création · Paris",
      sort: true,
      cell: (r) => ticketDate(r.createdAt),
    },
  ];
  return (
    <>
      <TableFilters
        query={result.query}
        fields={fields}
        search
        searchPlaceholder="Numéro ou titre…"
        sortOptions={[
          { value: "createdAt", label: "Création" },
          { value: "number", label: "Numéro" },
          { value: "priority", label: "Priorité" },
          { value: "dueAt", label: "Échéance" },
        ]}
      />
      {options.limited && (
        <p className="mb-3 text-xs text-muted-foreground">
          Certains sélecteurs affichent les 100 premiers éléments. Les filtres
          par lien direct restent disponibles.
        </p>
      )}
      <DataTable
        rows={result.rows}
        total={result.total}
        columns={columns}
        query={result.query}
        label="Tickets"
      />
    </>
  );
}
