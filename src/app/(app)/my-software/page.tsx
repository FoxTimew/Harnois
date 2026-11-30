import { redirect } from "next/navigation";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { employeeLicenses } from "@/server/services/licenses";
import { LicenseCards } from "@/components/software/entitlements";
import { PageHeading } from "@/components/layout/page-heading";
export default async function Page() {
  const { user, session } = await requirePageUser("/my-software");
  if (!user.employeeId) redirect("/forbidden");
  const rows = await employeeLicenses(
    getDb(),
    { userId: user.id, sessionId: session.id },
    user.employeeId,
  );
  return (
    <section>
      <PageHeading
        eyebrow="MON ESPACE"
        title="Mes logiciels"
        description="Les licences qui vous sont attribuées et leur historique."
      />
      <LicenseCards rows={rows} personal />
    </section>
  );
}
