import { it, expect } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";
import { withinDaysSql } from "@/server/civil-window";
import { addCivilDays, isWithinDays } from "@/lib/date-only";

it.each(["2026-03-28", "2026-10-24"])(
  "SQL and pure inclusive windows agree across DST at %s",
  async (today) => {
    for (const days of [30, 60]) {
      const dates = [-1, 0, days, days + 1].map((n) => addCivilDays(today, n));
      const rows = await getDb().$queryRaw<
        { day: string; inside: boolean }[]
      >(Prisma.sql`
      SELECT day::text, ${withinDaysSql(Prisma.sql`day`, today, days)} AS inside
      FROM unnest(ARRAY[${Prisma.join(dates)}]::date[]) AS day ORDER BY day`);
      expect(rows.map((r) => r.inside)).toEqual(
        dates.map((d) => isWithinDays(d, today, days)),
      );
    }
  },
);

it("keeps all four partial uniqueness indexes and the attachment parent CHECK", async () => {
  const rows = await getDb().$queryRaw<{ indexname: string }[]>`
    SELECT indexname FROM pg_indexes WHERE schemaname='public' AND indexdef LIKE 'CREATE UNIQUE INDEX%' AND indexdef LIKE '% WHERE %'`;
  expect(rows).toHaveLength(4);
  const checks = await getDb().$queryRaw<{ definition: string }[]>`
    SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
    WHERE conrelid='"Attachment"'::regclass AND conname='Attachment_exactly_one_parent_check' AND convalidated`;
  expect(checks).toHaveLength(1);
  expect(checks[0].definition).toContain("num_nonnulls");
});
