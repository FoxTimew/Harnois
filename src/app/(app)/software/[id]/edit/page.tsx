import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { softwareDetail, softwareOptions } from "@/server/services/software";
import { pageRecord } from "@/server/page-record";
import { DomainEditor } from "@/components/software/domain-editor";
import { PageHeading } from "@/components/layout/page-heading";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params,
    { user, session } = await requirePageUser("/software/" + id + "/edit", {
      permission: { action: "update", resource: "software" },
    });
  const actor = { userId: user.id, sessionId: session.id },
    r = await pageRecord(() => softwareDetail(getDb(), actor, id)),
    options = await softwareOptions(getDb(), actor);
  return (
    <section className="max-w-4xl">
      <PageHeading title="Modifier le logiciel" description={r.name} />
      <DomainEditor
        kind="software"
        id={id}
        updatedAt={r.updatedAt}
        initial={{
          name: r.name,
          vendor: r.vendor,
          category: r.category,
          website: r.website,
          description: r.description,
          supplierId: r.supplierId,
        }}
        options={options}
      />
    </section>
  );
}
