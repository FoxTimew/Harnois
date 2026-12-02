import "server-only";
import { Prisma } from "@/generated/prisma/client";

/** Expressions use the fixed Equipment alias e; never interpolate a client identifier. */
export function equipmentValuation(today: string) {
  const eligible = Prisma.sql`e.status <> 'RETIRED' AND e."purchasePrice" IS NOT NULL
    AND e."purchaseDate" IS NOT NULL AND e."purchaseDate" <= ${today}::date
    AND e."depreciationMonths" > 0`;
  const end = Prisma.sql`(e."purchaseDate" + make_interval(months => e."depreciationMonths"))::date`;
  const net = Prisma.sql`e."purchasePrice"::numeric(60,40)
    * GREATEST(0, ${end} - ${today}::date)::numeric
    / NULLIF(${end} - e."purchaseDate", 0)`;
  return { eligible, net };
}
