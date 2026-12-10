import { requirePageUser } from "@/server/auth/require-page-user";
import { privacyPermission } from "@/server/services/privacy-export";
import { PageHeading } from "@/components/layout/page-heading";
import { ExportReview } from "@/components/privacy/export-review";
import { MfaService } from "@/server/services/mfa";
import { ErasureReview } from "@/components/privacy/erasure-review";
export default async function EmployeePrivacyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { user, session } = await requirePageUser(`/employees/${id}/privacy`, {
    permission: privacyPermission,
  });
  const initialMfa = await new MfaService().status({
    userId: user.id,
    sessionId: session.id,
  });
  return (
    <section className="max-w-4xl">
      <PageHeading
        eyebrow="CONFIDENTIALITÉ · ADMINISTRATION"
        title="Exporter les données personnelles"
        description="Une copie JSON et un PDF issus du même périmètre revu."
      />
      <ExportReview employeeId={id} initialMfa={initialMfa} />
      <ErasureReview employeeId={id} initialMfa={initialMfa} />
    </section>
  );
}
