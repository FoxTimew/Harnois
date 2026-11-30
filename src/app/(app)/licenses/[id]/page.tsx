import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { licenseDetail } from "@/server/services/licenses";
import { pageRecord } from "@/server/page-record";
import { MfaService } from "@/server/services/mfa";
import { PageHeading } from "@/components/layout/page-heading";
import { LicenseCards } from "@/components/software/entitlements";
import { LicenseKey } from "@/components/software/license-key";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params,
    { user, session } = await requirePageUser("/licenses/" + id);
  const actor = { userId: user.id, sessionId: session.id },
    r = await pageRecord(() => licenseDetail(getDb(), actor, id)),
    manage = user.role === "ADMIN" || user.role === "IT_MANAGER";
  return (
    <section className="max-w-4xl">
      <PageHeading title={r.software.name} description={r.planName} />
      <LicenseCards
        rows={[r]}
        manage={manage}
        personal={user.role === "EMPLOYEE"}
      />
      {manage && (
        <div className="mt-6">
          <LicenseKey
            key={r.updatedAt}
            id={r.id}
            updatedAt={r.updatedAt}
            hasKey={Boolean(r.hasKey)}
            initialMfa={await new MfaService().status(actor)}
          />
        </div>
      )}
    </section>
  );
}
