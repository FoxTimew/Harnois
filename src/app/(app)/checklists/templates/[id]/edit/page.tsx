import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { checklistTemplateDetail } from "@/server/services/checklist-templates";
import { ServiceError } from "@/server/services/errors";
import { PageHeading } from "@/components/layout/page-heading";
import { TemplateEditor } from "@/components/checklists/template-editor";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params,
    { user, session } = await requirePageUser(
      `/checklists/templates/${id}/edit`,
      { permission: { action: "update", resource: "checklistTemplates" } },
    );
  let row;
  try {
    row = await checklistTemplateDetail(
      getDb(),
      { userId: user.id, sessionId: session.id },
      id,
    );
  } catch (e) {
    if (e instanceof ServiceError && e.status === 404) notFound();
    throw e;
  }
  return (
    <>
      <PageHeading
        title="Modifier le modèle"
        description="Réordonnez et adaptez les tâches pour les prochains lancements."
      />
      <TemplateEditor
        initial={{
          id: row.id,
          version: row.version,
          name: row.name,
          type: row.type,
          description: row.description ?? "",
          isActive: row.isActive,
          items: row.items.map((i) => ({
            id: i.id,
            label: i.label,
            description: i.description ?? "",
            isRequired: i.isRequired,
            isActive: i.isActive,
            dueOffsetDays: i.dueOffsetDays,
            actionKey: i.actionKey,
            defaultAssigneeRole:
              i.defaultAssigneeRole === "EMPLOYEE"
                ? null
                : i.defaultAssigneeRole,
          })),
        }}
      />
    </>
  );
}
