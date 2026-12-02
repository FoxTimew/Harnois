import { describe, it, expect } from "vitest";
import { addCivilDays, isWithinDays, todayInParis } from "@/lib/date-only";
import { withinDaysWhere } from "@/server/civil-window";
import {
  boundedQueries,
  databasePoolSize,
  dashboardConcurrency,
} from "@/server/query-budget";

describe.each([30, 60])("inclusive %i-day windows", (days) => {
  it.each(["2026-03-28", "2026-10-24", "2026-12-20"])(
    "keeps civil boundaries around %s",
    (today) => {
      expect(isWithinDays(today, today, days)).toBe(true);
      expect(isWithinDays(addCivilDays(today, days), today, days)).toBe(true);
      expect(isWithinDays(addCivilDays(today, days + 1), today, days)).toBe(
        false,
      );
      expect(isWithinDays(addCivilDays(today, -1), today, days)).toBe(false);
      expect(isWithinDays(null, today, days)).toBe(false);
      const sql = withinDaysWhere(today, days);
      expect(sql.gte.toISOString().slice(0, 10)).toBe(today);
      expect(sql.lte.toISOString().slice(0, 10)).toBe(
        addCivilDays(today, days),
      );
    },
  );
});
it("uses Paris midnight across both daylight-saving changes", () => {
  expect(todayInParis(new Date("2026-03-29T22:00:00Z"))).toBe("2026-03-30");
  expect(todayInParis(new Date("2026-10-25T22:59:59Z"))).toBe("2026-10-25");
  expect(todayInParis(new Date("2026-10-25T23:00:00Z"))).toBe("2026-10-26");
});
it("bounds simultaneous queries and preserves result ordering", async () => {
  let running = 0,
    maximum = 0;
  const rows = await boundedQueries(
    Array.from({ length: 9 }, (_, i) => async () => {
      running++;
      maximum = Math.max(maximum, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      return i;
    }),
  );
  expect(rows).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  expect(maximum).toBe(dashboardConcurrency);
  expect(maximum).toBeLessThanOrEqual(databasePoolSize / 2);
  await expect(boundedQueries([], 6)).rejects.toThrow();
});
