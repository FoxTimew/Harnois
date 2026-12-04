import "server-only";
import { checklistMetrics, type ChecklistMetrics } from "./checklist-list";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { todayInParis, addCivilDays } from "@/lib/date-only";
import { dashboardQuerySchema } from "@/lib/dashboard-validation";
import { serviceAccess, type Actor } from "@/server/auth/service-access";
import { can } from "@/server/auth/permissions";
import { boundedQueries } from "@/server/query-budget";
import { withinDaysSql } from "@/server/civil-window";
import { equipmentValuation } from "./equipment-valuation";
import { accountReviewSql } from "./account-review";
import { subscriptionOverview } from "./subscription-overview";
import { ticketStatusSql } from "@/server/tickets/query";
import { openTicketStatuses } from "@/server/tickets/policy";
import type { TicketPriority } from "@/generated/prisma/client";
export type TicketMetrics = {
  priorities: { priority: TicketPriority; count: number }[];
  overdue: number;
};

export type ParkMetrics = {
  statuses: { status: string; count: number }[];
  categories: { id: string; name: string; count: number }[];
  warranty: number;
  total: number;
};
export type AssignmentMetrics = { departed: number; lateLoans: number };
export type ReviewMetrics = {
  total: number;
  departed: number;
  shared: number;
  overdue: number;
};
export type ValuationMetrics = {
  count: number;
  notEvaluable: number;
  purchase: string;
  net: string;
};
export type InvoiceMetrics = {
  months: { month: string; amount: string; count: number }[];
  overdueCount: number;
  overdueTtc: string;
};

export async function getDashboard(
  db: PrismaClient,
  actor: Actor,
  input: unknown = {},
  today = todayInParis(),
  now = new Date(),
) {
  const query = dashboardQuerySchema.parse(input);
  const { user } = await serviceAccess(db, actor, {
    action: "dashboard:read",
    resource: { type: "dashboard" },
  });
  const financial = can(user, "financials:read", { type: "financials" });
  const { organizationId } = query;
  const organization = organizationId
    ? Prisma.sql`AND e."organizationId"=${organizationId}`
    : Prisma.empty;
  const review = accountReviewSql(today, organizationId);
  const valuation = equipmentValuation(today);
  const json =
    <T>(sql: Prisma.Sql) =>
    async () =>
      (await db.$queryRaw<{ data: T }[]>(sql))[0].data;
  const tasks: (() => Promise<unknown>)[] = [
    json<ParkMetrics>(Prisma.sql`WITH counts AS (SELECT status,count(*)::int AS count FROM "Equipment" GROUP BY status),
      statuses AS (SELECT v.status::text AS status,COALESCE(c.count,0) AS count FROM unnest(enum_range(NULL::"EquipmentStatus")) v(status) LEFT JOIN counts c ON c.status=v.status),
      categories AS (SELECT c.id,c.name,count(*)::int AS count FROM "Equipment" e JOIN "Category" c ON c.id=e."categoryId" GROUP BY c.id,c.name)
      SELECT jsonb_build_object('statuses',COALESCE((SELECT jsonb_agg(statuses ORDER BY status) FROM statuses),'[]'),
      'categories',COALESCE((SELECT jsonb_agg(categories ORDER BY name,id) FROM categories),'[]'),
      'total',(SELECT count(*) FROM "Equipment"),
      'warranty',(SELECT count(*) FROM "Equipment" e WHERE e.status<>'RETIRED' AND ${withinDaysSql(Prisma.sql`e."warrantyEndDate"`, today, 60)})) AS data`),
    json<AssignmentMetrics>(Prisma.sql`SELECT jsonb_build_object(
      'departed',count(*) FILTER(WHERE e.status='LEFT'),
      'lateLoans',count(*) FILTER(WHERE a.kind='LOAN' AND a."expectedReturnDate"<${today}::date)) AS data
      FROM "EquipmentAssignment" a JOIN "Employee" e ON e.id=a."employeeId" WHERE a."returnedAt" IS NULL ${organization}`),
    json<ReviewMetrics>(Prisma.sql`SELECT jsonb_build_object('total',count(*) FILTER(WHERE ${review.any}),
      'departed',count(*) FILTER(WHERE ${review.departed}),'shared',count(*) FILTER(WHERE ${review.shared}),
      'overdue',count(*) FILTER(WHERE ${review.overdue})) AS data FROM "SoftwareAccount" a WHERE a.status<>'DELETED' AND ${review.scope}`),
    () => subscriptionOverview(db, today, organizationId, financial),
    () =>
      db.organization.findMany({
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
  ];
  if (financial)
    tasks.push(
      json<ValuationMetrics>(Prisma.sql`SELECT jsonb_build_object('count',count(*) FILTER(WHERE ${valuation.eligible}),
      'notEvaluable',count(*) FILTER(WHERE e.status<>'RETIRED' AND NOT COALESCE((${valuation.eligible}),false)),
      'purchase',COALESCE(sum(e."purchasePrice") FILTER(WHERE ${valuation.eligible}),0)::text,
      'net',COALESCE(sum(${valuation.net}) FILTER(WHERE ${valuation.eligible}),0)::text) AS data FROM "Equipment" e`),
      json<InvoiceMetrics>(Prisma.sql`WITH months AS (
      SELECT generate_series(date_trunc('month',${today}::date)-interval '11 months',date_trunc('month',${today}::date),interval '1 month')::date AS month
    ), totals AS (SELECT date_trunc('month',"issueDate")::date AS month,sum("amountExclTax") AS amount,count(*)::int AS count
      FROM "Invoice" WHERE status<>'CANCELLED' AND "issueDate">=date_trunc('month',${today}::date)-interval '11 months' AND "issueDate"<=${today}::date GROUP BY 1),
    series AS (SELECT m.month::text,COALESCE(t.amount,0)::text AS amount,COALESCE(t.count,0) AS count FROM months m LEFT JOIN totals t ON t.month=m.month)
    SELECT jsonb_build_object('months',(SELECT jsonb_agg(series ORDER BY month) FROM series),
      'overdueCount',count(*),'overdueTtc',COALESCE(sum("amountInclTax"),0)::text) AS data
      FROM "Invoice" WHERE status='PENDING' AND "dueDate"<${today}::date`),
    );
  const ticketIndex = tasks.length;
  tasks.push(
    json<TicketMetrics>(Prisma.sql`WITH active AS (
    SELECT t.priority,t."dueAt" FROM "Ticket" t JOIN "Employee" e ON e.id=t."requesterId"
    WHERE (${ticketStatusSql(now)})::text IN (${Prisma.join(openTicketStatuses)}) ${organization}
  ), priorities AS (SELECT v.priority::text AS priority,count(a.priority)::int AS count
    FROM unnest(enum_range(NULL::"TicketPriority")) v(priority) LEFT JOIN active a ON a.priority=v.priority GROUP BY v.priority)
  SELECT jsonb_build_object('priorities',(SELECT jsonb_agg(priorities) FROM priorities),
    'overdue',(SELECT count(*) FROM active WHERE "dueAt"<${now})) AS data`),
  );
  const checklistIndex = tasks.length;
  tasks.push(() => checklistMetrics(db, organizationId, today, now));
  const result = await boundedQueries(tasks);
  const subscriptions = result[3] as Awaited<
    ReturnType<typeof subscriptionOverview>
  >;
  return {
    today,
    query,
    organizations: result[4] as { id: string; name: string }[],
    park: result[0] as ParkMetrics,
    assignments: result[1] as AssignmentMetrics,
    review: result[2] as ReviewMetrics,
    subscriptions,
    tickets: result[ticketIndex] as TicketMetrics,
    checklists: result[checklistIndex] as ChecklistMetrics,
    ...(financial
      ? {
          financial: {
            valuation: result[5] as ValuationMetrics,
            invoices: result[6] as InvoiceMetrics,
            costs: subscriptions.costs!,
          },
        }
      : {}),
    windows: {
      warrantyTo: addCivilDays(today, 60),
      renewalTo: addCivilDays(today, 60),
    },
  };
}
