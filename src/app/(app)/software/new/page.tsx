import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { softwareOptions } from "@/server/services/software";
import { softwareFieldsSchema } from "@/lib/software-validation";
import { DomainEditor } from "@/components/software/domain-editor";
import { PageHeading } from "@/components/layout/page-heading";
export default async function Page() {
  const { user, session } = await requirePageUser("/software/new", {
    permission: { action: "create", resource: "software" },
  });
  const options = await softwareOptions(getDb(), {
    userId: user.id,
    sessionId: session.id,
  });
  return (
    <section className="max-w-4xl">
      <PageHeading
        title="Ajouter un logiciel"
        description="Référencer un outil et son éditeur."
      />
      <DomainEditor
        kind="software"
        initial={softwareFieldsSchema.parse({ name: "Nouveau logiciel" })}
        options={options}
      />
    </section>
  );
}
