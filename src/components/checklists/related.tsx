import Link from "next/link";
import { getDb } from "@/server/db";
import type { Actor } from "@/server/auth/service-access";
import { listChecklists } from "@/server/services/checklist-list";
import { checklistStatusLabels } from "@/lib/checklist-validation";
export async function RelatedChecklists({
  actor,
  employeeId,
}: {
  actor: Actor;
  employeeId: string;
}) {
  const active = await listChecklists(getDb(), actor, {
      employeeId,
      pageSize: 10,
    }),
    done = await listChecklists(getDb(), actor, {
      employeeId,
      status: "DONE",
      pageSize: 10,
    }),
    cancelled = await listChecklists(getDb(), actor, {
      employeeId,
      status: "CANCELLED",
      pageSize: 10,
    });
  return (
    <section className="space-y-5 rounded-2xl border bg-card p-5 sm:p-8">
      <h2 className="text-lg font-semibold">Checklists de cet employé</h2>
      {[...active.rows, ...done.rows, ...cancelled.rows].map((r) => (
        <div key={r.id} className="border-b pb-3">
          <Link
            className="font-medium text-primary hover:underline"
            href={`/checklists/${r.id}`}
          >
            {r.title}
          </Link>
          <p className="mt-1 text-sm text-muted-foreground">
            {checklistStatusLabels[r.status]} · {r.requiredCompleted} /{" "}
            {r.required} obligatoires
            {r.lateTasks ? ` · ${r.lateTasks} tâche(s) en retard` : ""}
          </p>
        </div>
      ))}
      {active.total + done.total + cancelled.total === 0 && (
        <p className="text-sm text-muted-foreground">
          Aucune checklist pour cet employé.
        </p>
      )}
      <div className="flex flex-wrap gap-4 text-sm">
        <Link
          className="text-primary hover:underline"
          href={`/checklists/new?employeeId=${employeeId}`}
        >
          Lancer une checklist →
        </Link>
        <Link
          className="text-primary hover:underline"
          href={`/checklists?employeeId=${employeeId}`}
        >
          Voir les actives ({active.total})
        </Link>
        <Link
          className="text-primary hover:underline"
          href={`/checklists?employeeId=${employeeId}&status=DONE`}
        >
          Terminées ({done.total})
        </Link>
        <Link
          className="text-primary hover:underline"
          href={`/checklists?employeeId=${employeeId}&status=CANCELLED`}
        >
          Annulées ({cancelled.total})
        </Link>
      </div>
    </section>
  );
}
