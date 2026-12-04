import "server-only";
import {
  Prisma,
  type PrismaClient,
  type ChecklistStatus,
  type ChecklistType,
} from "@/generated/prisma/client";
import { checklistQuerySchema } from "@/lib/checklist-validation";
import { serviceAccess, type Actor } from "@/server/auth/service-access";
import { checklistFactsSql } from "@/server/checklists/query";
export type ChecklistListRow = {
  id: string;
  title: string;
  type: ChecklistType;
  status: ChecklistStatus;
  version: number;
  employeeId: string;
  firstName: string;
  lastName: string;
  referenceDate: Date | null;
  total: number;
  completed: number;
  required: number;
  requiredCompleted: number;
  lateTasks: number;
  lateRequired: number;
};
export async function listChecklists(
  db: PrismaClient,
  actor: Actor,
  input: unknown = {},
) {
  const query = checklistQuerySchema.parse(input);
  await serviceAccess(db, actor, { action: "read", resource: "checklists" });
  const where: Prisma.Sql[] = [Prisma.sql`true`];
  if (query.status === "ACTIVE")
    where.push(Prisma.sql`f.status IN ('PENDING','IN_PROGRESS')`);
  else where.push(Prisma.sql`f.status=${query.status}::"ChecklistStatus"`);
  if (query.type) where.push(Prisma.sql`f.type=${query.type}::"ChecklistType"`);
  if (query.organizationId)
    where.push(Prisma.sql`f."organizationId"=${query.organizationId}`);
  if (query.employeeId)
    where.push(Prisma.sql`f."employeeId"=${query.employeeId}`);
  if (query.late) where.push(Prisma.sql`f."lateRequired">0`);
  if (query.taskLate) where.push(Prisma.sql`f."lateTasks">0`);
  const assignee = query.mine ? actor.userId : query.assigneeId;
  if (assignee)
    where.push(
      Prisma.sql`EXISTS(SELECT 1 FROM task_state t WHERE t."checklistId"=f.id AND t."assigneeId"=${assignee} AND NOT t.done)`,
    );
  const filter = Prisma.join(where, " AND ");
  return db.$transaction(
    async (tx) => {
      const [{ total }] = await tx.$queryRaw<{ total: number }[]>(
        Prisma.sql`${checklistFactsSql()} SELECT count(*)::int AS total FROM facts f WHERE ${filter}`,
      );
      const rows = await tx.$queryRaw<ChecklistListRow[]>(
        Prisma.sql`${checklistFactsSql()} SELECT f.* FROM facts f WHERE ${filter} ORDER BY f."lateRequired" DESC, f."createdAt" DESC,f.id LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`,
      );
      return { rows, total, query };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
export type ChecklistMetrics = { lateChecklists: number; lateTasks: number };
export async function checklistMetrics(
  db: Pick<PrismaClient, "$queryRaw">,
  organizationId?: string,
  today?: string,
  now?: Date,
): Promise<ChecklistMetrics> {
  return (
    await db.$queryRaw<ChecklistMetrics[]>(
      Prisma.sql`${checklistFactsSql(today, now)} SELECT count(*) FILTER(WHERE "lateRequired">0)::int AS "lateChecklists",COALESCE(sum("lateTasks"),0)::int AS "lateTasks" FROM facts WHERE ${organizationId ? Prisma.sql`"organizationId"=${organizationId}` : Prisma.sql`true`}`,
    )
  )[0];
}
