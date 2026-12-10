import { notFound, redirect } from "next/navigation";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { checklistDetail } from "@/server/services/checklists";
import { checklistActionOptions } from "@/server/checklists/actions";
import { ServiceError } from "@/server/services/errors";
import { MfaService } from "@/server/services/mfa";
import { ChecklistView } from "@/components/checklists/detail";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params,
    { user, session } = await requirePageUser("/checklists/" + id, {
      permission: { action: "read", resource: "checklists" },
    }),
    actor = { userId: user.id, sessionId: session.id };
  let data;
  try {
    data = await checklistDetail(getDb(), actor, id);
  } catch (e) {
    if (e instanceof ServiceError && e.status === 404) notFound();
    if (e instanceof ServiceError && e.status === 403) redirect("/forbidden");
    throw e;
  }
  const mfa = await new MfaService().status(actor);
  return (
    <ChecklistView
      key={`${data.id}:${data.version}:${mfa.recent}`}
      data={data}
      options={await checklistActionOptions(getDb(), actor)}
      initialMfa={mfa}
    />
  );
}
