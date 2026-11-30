import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { softwareOptions } from "@/server/services/software";
import { softwareAccountDetail } from "@/server/services/software-accounts";
import { pageRecord } from "@/server/page-record";
import { DomainEditor } from "@/components/software/domain-editor";
import { PageHeading } from "@/components/layout/page-heading";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params,
    { user, session } = await requirePageUser("/accounts/" + id + "/edit", {
      permission: { action: "update", resource: "accounts" },
    });
  const actor = { userId: user.id, sessionId: session.id },
    r = await pageRecord(() => softwareAccountDetail(getDb(), actor, id)),
    options = await softwareOptions(getDb(), actor);
  return (
    <section className="max-w-4xl">
      <PageHeading title="Modifier le compte" description={r.software.name} />
      <DomainEditor
        kind="account"
        id={id}
        updatedAt={r.updatedAt}
        initial={{
          softwareId: r.softwareId,
          identifier: r.identifier,
          isShared: r.isShared,
          status: r.status,
          mfaEnabled: r.mfaEnabled,
          url: r.url,
          notes: r.notes,
          passwordManagerLocation: r.passwordManagerLocation,
        }}
        options={options}
      />
    </section>
  );
}
