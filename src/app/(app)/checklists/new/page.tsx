import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { checklistLaunchOptions } from "@/server/services/checklists";
import { LaunchForm } from "@/components/checklists/launch-form";
import { PageHeading } from "@/components/layout/page-heading";
import type { SearchParams } from "@/lib/table-query";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, session } = await requirePageUser("/checklists/new", {
      permission: { action: "create", resource: "checklists" },
    }),
    params = await searchParams;
  return (
    <>
      <PageHeading
        title="Lancer une checklist"
        description="Choisissez un modèle : ses tâches seront copiées pour cet employé."
      />
      <LaunchForm
        options={await checklistLaunchOptions(getDb(), {
          userId: user.id,
          sessionId: session.id,
        })}
        employeeId={
          typeof params.employeeId === "string" ? params.employeeId : undefined
        }
        type={typeof params.type === "string" ? params.type : undefined}
      />
    </>
  );
}
