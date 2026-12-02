import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { softwareOptions } from "@/server/services/software";
import { DomainEditor } from "@/components/software/domain-editor";
import { PageHeading } from "@/components/layout/page-heading";
export default async function Page() {
  const { user, session } = await requirePageUser("/accounts/new", {
    permission: { action: "create", resource: "accounts" },
  });
  const options = await softwareOptions(getDb(), {
    userId: user.id,
    sessionId: session.id,
  });
  return (
    <section className="max-w-4xl">
      <PageHeading
        title="Ajouter un compte"
        description="Référencer un accès à une plateforme."
      />
      <DomainEditor
        kind="account"
        initial={{
          softwareId: options.software[0]?.id ?? "",
          identifier: "",
          isShared: false,
          status: "ACTIVE",
          mfaEnabled: false,
          url: null,
          notes: null,
          passwordManagerLocation: null,
        }}
        options={options}
      />
    </section>
  );
}
