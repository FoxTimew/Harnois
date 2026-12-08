import { requirePageUser } from "@/server/auth/require-page-user";
import { PageHeading } from "@/components/layout/page-heading";
import { TemplateEditor } from "@/components/checklists/template-editor";
export default async function Page() {
  await requirePageUser("/checklists/templates/new", {
    permission: { action: "create", resource: "checklistTemplates" },
  });
  return (
    <>
      <PageHeading
        title="Nouveau modèle"
        description="Définissez les tâches, les responsables proposés et les échéances relatives."
      />
      <TemplateEditor />
    </>
  );
}
