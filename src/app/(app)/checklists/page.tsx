import Link from "next/link";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { listChecklists } from "@/server/services/checklist-list";
import {
  checklistTypes,
  checklistStatuses,
  checklistTypeLabels,
  checklistStatusLabels,
} from "@/lib/checklist-validation";
import type { SearchParams } from "@/lib/table-query";
import { PageHeading } from "@/components/layout/page-heading";
import { Button, buttonVariants } from "@/components/ui/button";
import { ChecklistTable } from "@/components/checklists/table";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, session } = await requirePageUser("/checklists", {
      permission: { action: "read", resource: "checklists" },
    }),
    db = getDb(),
    actor = { userId: user.id, sessionId: session.id };
  const params = Object.fromEntries(
    Object.entries(await searchParams).filter(
      ([, v]) => v !== "" && v !== undefined,
    ),
  );
  const result = await listChecklists(db, actor, params);
  const organizations = await db.organization.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    assignees = await db.user.findMany({
      where: {
        isActive: true,
        role: { in: ["ADMIN", "IT_MANAGER", "TECHNICIAN"] },
      },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
  const select =
    "mt-2 w-full rounded-lg border bg-background px-3 py-2 text-sm";
  return (
    <>
      <PageHeading
        eyebrow="ARRIVÉES ET DÉPARTS"
        title="Checklists"
        description="Coordonner les actions, vérifier leur état réel et conserver les preuves de réalisation."
      />
      <div className="mb-6 flex flex-wrap gap-3">
        <Link className={buttonVariants()} href="/checklists/new">
          Lancer une checklist
        </Link>
        {user.role !== "TECHNICIAN" && (
          <Link
            className={buttonVariants({ variant: "outline" })}
            href="/checklists/templates"
          >
            Gérer les modèles
          </Link>
        )}
        <Link
          className={buttonVariants({
            variant: result.query.mine ? "default" : "outline",
          })}
          href="/checklists?mine=true"
        >
          Mes tâches
        </Link>
        <Link
          className={buttonVariants({ variant: "outline" })}
          href="/checklists"
        >
          Toutes les checklists actives
        </Link>
      </div>
      <form
        className="mb-6 grid items-end gap-4 rounded-2xl border bg-card p-5 sm:grid-cols-3 lg:grid-cols-6"
        action="/checklists"
      >
        <label className="text-sm">
          Type
          <select
            name="type"
            defaultValue={result.query.type ?? ""}
            className={select}
          >
            <option value="">Tous</option>
            {checklistTypes.map((t) => (
              <option key={t} value={t}>
                {checklistTypeLabels[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Statut
          <select
            name="status"
            defaultValue={result.query.status}
            className={select}
          >
            <option value="ACTIVE">Actives</option>
            {checklistStatuses.map((s) => (
              <option key={s} value={s}>
                {checklistStatusLabels[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Responsable
          <select
            name="assigneeId"
            defaultValue={result.query.assigneeId ?? ""}
            className={select}
          >
            <option value="">Tous</option>
            {assignees.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Organisation
          <select
            name="organizationId"
            defaultValue={result.query.organizationId ?? ""}
            className={select}
          >
            <option value="">Toutes</option>
            {organizations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <div className="space-y-3 text-sm">
          <label className="block">
            <input
              type="checkbox"
              name="mine"
              value="true"
              defaultChecked={Boolean(result.query.mine)}
            />{" "}
            Mes tâches
          </label>
          <label className="block">
            <input
              type="checkbox"
              name="late"
              value="true"
              defaultChecked={Boolean(result.query.late)}
            />{" "}
            Checklists en retard
          </label>
        </div>
        {result.query.employeeId && (
          <input
            type="hidden"
            name="employeeId"
            value={result.query.employeeId}
          />
        )}
        {result.query.taskLate && (
          <input type="hidden" name="taskLate" value="true" />
        )}
        <Button>Appliquer les filtres</Button>
      </form>
      <p className="mb-4 text-xs text-muted-foreground">
        Une checklist est en retard si une tâche obligatoire est échue. Le
        nombre de tâches en retard inclut les tâches facultatives.
      </p>
      <ChecklistTable result={result} />
    </>
  );
}
