import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { civilWindow } from "@/lib/date-only";

export function withinDaysSql(column: Prisma.Sql, today: string, days: number) {
  const { from, to } = civilWindow(today, days);
  return Prisma.sql`${column} BETWEEN ${from}::date AND ${to}::date`;
}
export function withinDaysWhere(today: string, days: number) {
  const { from, to } = civilWindow(today, days);
  return { gte: new Date(from), lte: new Date(to) };
}
