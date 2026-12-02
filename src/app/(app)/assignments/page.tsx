import { connection } from "next/server";
import { requirePageUser } from "@/server/auth/require-page-user";
import { can } from "@/server/auth/permissions";
import { getDb } from "@/server/db";
import {
  listAssignments,
  assignmentOptions,
} from "@/server/services/assignments";
import { AssignmentsTable } from "@/components/assignments/table";
import { PageHeading } from "@/components/layout/page-heading";
import type { SearchParams } from "@/lib/table-query";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await connection();
  const { user, session } = await requirePageUser("/assignments", {
      permission: { action: "assignments:overview", resource: "assignments" },
    }),
    actor = { userId: user.id, sessionId: session.id },
    db = getDb();
  const result = await listAssignments(db, actor, await searchParams),
    options = await assignmentOptions(db, actor);
  return (
    <section>
      <PageHeading
        eyebrow="VUE D’ENSEMBLE"
        title="Assignations"
        description="Un employé, tous ses accès. Consultez le matériel, les licences et les comptes encore attribués."
      />
      <AssignmentsTable
        result={result}
        options={options}
        canExport={can(user, "assignments:export", "assignments")}
      />
    </section>
  );
}
