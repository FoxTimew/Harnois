"use client";
import Link from "next/link";
import { DataTable, type DataColumn } from "@/components/data-table/data-table";
import {
  checklistStatusLabels,
  checklistTypeLabels,
} from "@/lib/checklist-validation";
import type {
  listChecklists,
  ChecklistListRow,
} from "@/server/services/checklist-list";
export function ChecklistTable({
  result,
}: {
  result: Awaited<ReturnType<typeof listChecklists>>;
}) {
  const columns: DataColumn<ChecklistListRow>[] = [
    {
      id: "title",
      label: "Checklist",
      required: true,
      cell: (r) => (
        <Link
          className="font-medium text-primary hover:underline"
          href={`/checklists/${r.id}`}
        >
          {r.title}
        </Link>
      ),
    },
    {
      id: "employee",
      label: "Employé",
      cell: (r) => `${r.firstName} ${r.lastName}`,
    },
    { id: "type", label: "Type", cell: (r) => checklistTypeLabels[r.type] },
    {
      id: "status",
      label: "Statut",
      cell: (r) => checklistStatusLabels[r.status],
    },
    {
      id: "progress",
      label: "Obligatoires",
      cell: (r) => `${r.requiredCompleted} / ${r.required}`,
    },
    {
      id: "late",
      label: "Retard",
      cell: (r) =>
        r.lateTasks ? (
          <span className="text-danger">
            {r.lateTasks} tâche(s)
            {r.lateRequired ? " · checklist en retard" : " · facultatives"}
          </span>
        ) : (
          "À jour"
        ),
    },
  ];
  return (
    <DataTable
      rows={result.rows}
      total={result.total}
      columns={columns}
      label="Checklists"
      query={{ ...result.query, sort: "createdAt", order: "desc", columns: "" }}
      mobileCard={(r) => (
        <div className="space-y-3">
          <Link
            className="font-semibold text-primary"
            href={`/checklists/${r.id}`}
          >
            {r.title}
          </Link>
          <p className="text-sm">
            {r.firstName} {r.lastName}
          </p>
          <p className="text-xs text-muted-foreground">
            {checklistTypeLabels[r.type]} · {checklistStatusLabels[r.status]}
          </p>
          <p className="text-sm">
            {r.requiredCompleted} / {r.required} tâches obligatoires
          </p>
          {r.lateTasks > 0 && (
            <p className="text-sm text-danger">
              {r.lateTasks} tâche(s) en retard
            </p>
          )}
        </div>
      )}
    />
  );
}
