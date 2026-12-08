import Link from "next/link";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { listChecklistTemplates } from "@/server/services/checklist-templates";
import { checklistTypeLabels } from "@/lib/checklist-validation";
import { PageHeading } from "@/components/layout/page-heading";
import { buttonVariants } from "@/components/ui/button";
export default async function Page() {
  const { user, session } = await requirePageUser("/checklists/templates", {
      permission: { action: "read", resource: "checklistTemplates" },
    }),
    rows = await listChecklistTemplates(getDb(), {
      userId: user.id,
      sessionId: session.id,
    });
  return (
    <>
      <PageHeading
        title="Modèles de checklist"
        description="Les modifications s’appliquent aux futurs lancements. Archivez un modèle en le désactivant."
      >
        <Link className={buttonVariants()} href="/checklists/templates/new">
          Créer un modèle
        </Link>
      </PageHeading>
      <div className="grid gap-4 sm:grid-cols-2">
        {rows.map((r) => (
          <article key={r.id} className="rounded-2xl border bg-card p-6">
            <p className="text-xs text-muted-foreground">
              {checklistTypeLabels[r.type]} · Version {r.version} ·{" "}
              {r.isActive ? "Actif" : "Archivé"}
            </p>
            <h2 className="mt-3 text-lg font-semibold">{r.name}</h2>
            <p className="mt-3 text-sm text-muted-foreground">
              {r.description}
            </p>
            <p className="mt-3 text-xs">
              {r._count.checklists} checklist(s) lancée(s)
            </p>
            <Link
              className="mt-5 inline-block text-sm text-primary hover:underline"
              href={`/checklists/templates/${r.id}/edit`}
            >
              Modifier le modèle →
            </Link>
          </article>
        ))}
      </div>
      {!rows.length && (
        <p>
          Aucun modèle. Créez-en un ou lancez le seed des modèles par défaut.
        </p>
      )}
    </>
  );
}
