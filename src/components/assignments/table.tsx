"use client";
import { useState } from "react";
import Link from "next/link";
import * as Tooltip from "@radix-ui/react-tooltip";
import { DataTable, type DataColumn } from "@/components/data-table/data-table";
import { TableFilters } from "@/components/data-table/filters";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { DownloadButton } from "@/components/equipment/download";
import { queryString } from "@/lib/table-query";
import {
  employeeStatusLabels,
  type EmployeeStatus,
} from "@/lib/employee-validation";
import type {
  listAssignments,
  assignmentOptions,
  assignmentContents,
  AssignmentRow,
} from "@/server/services/assignments";
const labels = {
  equipment: "Matériel",
  licenses: "Licences",
  accounts: "Comptes",
};
function Counter({
  row,
  kind,
}: {
  row: AssignmentRow;
  kind: keyof typeof labels;
}) {
  const [result, setResult] =
      useState<Awaited<ReturnType<typeof assignmentContents>>>(),
    [error, setError] = useState(false),
    [busy, setBusy] = useState(false);
  async function load(page = 1) {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(
        "/api/assignments?" + queryString({ employeeId: row.id, kind, page }),
        { cache: "no-store" },
      );
      if (!response.ok) throw Error();
      setResult(await response.json());
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Tooltip.Root>
      <Sheet
        title={`${labels[kind]} de ${row.firstName}`}
        description="Assignations en cours. Les licences inactives continuent d’occuper un siège."
        trigger={
          <Tooltip.Trigger asChild>
            <Button
              variant="outline"
              aria-label={`${labels[kind]} de ${row.firstName} ${row.lastName} : ${row[kind]}`}
              onClick={() => void load()}
            >
              {row[kind]}
              <span className="ml-1 text-xs text-muted-foreground">
                {labels[kind]}
              </span>
            </Button>
          </Tooltip.Trigger>
        }
      >
        {busy ? (
          <p role="status">Chargement…</p>
        ) : error ? (
          <div role="alert">
            <p>Impossible de charger l’aperçu.</p>
            <Button onClick={() => void load()}>Réessayer</Button>
          </div>
        ) : (
          <>
            <ul className="space-y-3">
              {result?.items.map((r) => (
                <li key={r.id} className="rounded-xl border p-4">
                  <Link
                    className="font-medium break-words text-primary"
                    href={r.href}
                  >
                    {r.label}
                  </Link>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {r.detail}
                  </p>
                </li>
              ))}
            </ul>
            {result?.items.length === 0 && <p>Aucune assignation en cours.</p>}
            <div className="mt-5 flex justify-between">
              <Button
                variant="outline"
                disabled={!result || result.page <= 1}
                onClick={() => void load((result?.page ?? 1) - 1)}
              >
                Précédent
              </Button>
              <Button
                variant="outline"
                disabled={!result?.hasMore}
                onClick={() => void load((result?.page ?? 1) + 1)}
              >
                Suivant
              </Button>
            </div>
          </>
        )}
      </Sheet>
      <Tooltip.Portal>
        <Tooltip.Content
          className="z-50 max-w-xs rounded-xl border bg-card p-4 text-xs shadow-lg"
          sideOffset={6}
        >
          <p className="mb-2 font-semibold">
            {labels[kind]} · {row[kind]}
          </p>
          <ul>
            {row.preview[kind].map((s, i) => (
              <li className="mb-1" key={i}>
                {s}
              </li>
            ))}
          </ul>
          {row[kind] > 3 && (
            <p className="text-muted-foreground">
              Et {row[kind] - 3} autre(s) · cliquer pour consulter
            </p>
          )}
          {row[kind] === 0 && "Aucun"}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
export function AssignmentsTable({
  result,
  options,
  canExport,
}: {
  result: Awaited<ReturnType<typeof listAssignments>>;
  options: Awaited<ReturnType<typeof assignmentOptions>>;
  canExport: boolean;
}) {
  const columns: DataColumn<AssignmentRow>[] = [
    {
      id: "name",
      label: "Employé",
      sort: true,
      required: true,
      cell: (r) => (
        <Link className="font-medium text-primary" href={"/employees/" + r.id}>
          {r.firstName} {r.lastName}
          <span className="mt-1 block text-xs text-muted-foreground">
            {employeeStatusLabels[r.status as EmployeeStatus]}
          </span>
        </Link>
      ),
    },
    {
      id: "organization",
      label: "Organisation / pôle",
      cell: (r) => (
        <>
          {r.organization ?? "—"}
          <span className="block text-xs text-muted-foreground">
            {r.department ?? "Sans pôle"} · {r.location ?? "Sans site"}
          </span>
        </>
      ),
    },
    ...Object.keys(labels).map((k) => ({
      id: k,
      label: labels[k as keyof typeof labels],
      cell: (r: AssignmentRow) => (
        <Counter row={r} kind={k as keyof typeof labels} />
      ),
    })),
  ];
  const opts = (rows: { id: string; name: string }[]) =>
    rows.map((r) => ({ value: r.id, label: r.name }));
  return (
    <>
      <TableFilters
        query={result.query}
        search
        sortOptions={[{ value: "name", label: "Employé" }]}
        fields={[
          {
            name: "organizationId",
            label: "Organisation",
            options: opts(options.organizations),
          },
          {
            name: "departmentId",
            label: "Pôle",
            options: opts(options.departments),
          },
          {
            name: "locationId",
            label: "Site",
            options: opts(options.locations),
          },
          {
            name: "status",
            label: "Statut",
            options: Object.entries(employeeStatusLabels)
              .filter(([v]) => v !== "LEFT")
              .map(([value, label]) => ({ value, label })),
          },
          {
            name: "noEquipment",
            label: "Sans matériel",
            options: [{ value: "true", label: "Oui" }],
          },
          {
            name: "noLicense",
            label: "Sans licence",
            options: [{ value: "true", label: "Oui" }],
          },
        ]}
      />
      {canExport && (
        <div className="mb-5">
          <DownloadButton
            url={"/api/assignments/export?" + queryString(result.query)}
            filename="harnois-assignations.csv"
          >
            Exporter en CSV
          </DownloadButton>
        </div>
      )}
      <DataTable
        {...result}
        columns={columns}
        label="Assignations en cours"
        mobileCard={(r) => (
          <div className="space-y-4">
            <div>{columns[0].cell(r)}</div>
            <p className="text-xs text-muted-foreground">
              {r.organization ?? "Sans organisation"} ·{" "}
              {r.department ?? "Sans pôle"} · {r.location ?? "Sans site"}
            </p>
            <div className="flex flex-wrap gap-2">
              {Object.keys(labels).map((k) => (
                <Counter key={k} row={r} kind={k as keyof typeof labels} />
              ))}
            </div>
          </div>
        )}
      />
    </>
  );
}
