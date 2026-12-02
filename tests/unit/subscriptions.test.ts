import { describe, it, expect } from "vitest";
import { todayInParis } from "@/lib/date-only";
import {
  effectiveSubscriptionStatus,
  nextRenewalDate,
  subscriptionIndicators,
  type SubscriptionDates,
} from "@/lib/subscription-status";
import {
  subscriptionCosts,
  totalSubscriptionCosts,
  formatCost,
} from "@/lib/subscription-costs";
import {
  accountFieldsSchema,
  accountIdentifierSchema,
  subscriptionFieldsSchema,
} from "@/lib/software-validation";
const base: SubscriptionDates = {
  status: "ACTIVE",
  billingCycle: "MONTHLY",
  startDate: "2024-01-31",
  renewalDate: "2024-01-31",
  endDate: null,
  autoRenew: true,
};
it("expires at Paris midnight across both summer and winter offsets", () => {
  const s = { ...base, endDate: "2026-06-30" };
  expect(
    effectiveSubscriptionStatus(
      s,
      todayInParis(new Date("2026-06-30T21:59:59Z")),
    ),
  ).toBe("ACTIVE");
  expect(
    effectiveSubscriptionStatus(
      s,
      todayInParis(new Date("2026-06-30T22:00:00Z")),
    ),
  ).toBe("EXPIRED");
  expect(
    effectiveSubscriptionStatus(
      { ...s, endDate: "2026-11-30" },
      todayInParis(new Date("2026-11-30T23:00:00Z")),
    ),
  ).toBe("EXPIRED");
});
it("does not overflow the supported four-digit civil calendar", () => {
  expect(
    nextRenewalDate(
      { ...base, startDate: "9999-12-31", renewalDate: null },
      "9999-12-31",
    ),
  ).toBeNull();
});
describe("single subscription calendar policy", () => {
  it.each([
    ["2024-02-01", "2024-02-29"],
    ["2024-03-01", "2024-03-31"],
    ["2025-02-01", "2025-02-28"],
    ["2024-01-31", "2024-01-31"],
  ])("clamps monthly day 31 at %s without losing anchor", (today, expected) =>
    expect(nextRenewalDate(base, today)).toBe(expected),
  );
  it.each([
    ["2025-02-01", "2025-02-28"],
    ["2028-02-01", "2028-02-29"],
  ])("clamps yearly leap day at %s", (today, expected) =>
    expect(
      nextRenewalDate(
        { ...base, billingCycle: "YEARLY", renewalDate: "2024-02-29" },
        today,
      ),
    ).toBe(expected),
  );
  it("derives missing renewal from start plus one cycle and preserves day anchor", () => {
    expect(nextRenewalDate({ ...base, renewalDate: null }, "2024-01-31")).toBe(
      "2024-02-29",
    );
    expect(nextRenewalDate({ ...base, renewalDate: null }, "2024-03-01")).toBe(
      "2024-03-31",
    );
  });
  it("keeps end date inclusive, upcoming distinct, and cancellation dominant", () => {
    expect(
      effectiveSubscriptionStatus(
        { ...base, endDate: "2024-02-29" },
        "2024-02-29",
      ),
    ).toBe("ACTIVE");
    expect(
      effectiveSubscriptionStatus(
        { ...base, endDate: "2024-02-29" },
        "2024-03-01",
      ),
    ).toBe("EXPIRED");
    expect(effectiveSubscriptionStatus(base, "2024-01-01")).toBe("UPCOMING");
    expect(
      effectiveSubscriptionStatus(
        { ...base, status: "CANCELLED" },
        "2024-01-01",
      ),
    ).toBe("CANCELLED");
  });
  it("uses Paris day and performs no mutation", () => {
    const s = Object.freeze({ ...base, endDate: "2000-01-01" });
    expect(effectiveSubscriptionStatus(s)).toBe("EXPIRED");
    expect(s.status).toBe("ACTIVE");
  });
  it("includes today in the 30-day indicator, excludes day 30", () => {
    expect(subscriptionIndicators(base, "2024-01-31").renewalSoon).toBe(true);
    expect(
      subscriptionIndicators(
        { ...base, renewalDate: "2024-03-30" },
        "2024-02-29",
      ).renewalSoon,
    ).toBe(false);
  });
  it("does not renew one-time, inactive or beyond the final date", () => {
    expect(
      nextRenewalDate({ ...base, billingCycle: "ONE_TIME" }, "2024-02-01"),
    ).toBeNull();
    expect(
      nextRenewalDate({ ...base, endDate: "2024-02-15" }, "2024-02-01"),
    ).toBeNull();
    expect(
      nextRenewalDate({ ...base, status: "CANCELLED" }, "2024-02-01"),
    ).toBeNull();
  });
});
describe("exact subscription costs", () => {
  it.each([
    ["MONTHLY", 7, "19.99", "139.93", "1679.16", "0"],
    ["YEARLY", 3, "100.10", "25.025", "300.3", "0"],
    ["ONE_TIME", 4, "249.90", "0", "0", "999.6"],
  ] as const)(
    "calculates %s without floating-point amounts",
    (billingCycle, seats, unitPrice, monthly, annual, oneTime) => {
      const c = subscriptionCosts(
        { ...base, billingCycle, seats, unitPrice },
        "2024-02-01",
      );
      expect(c.monthly.toString()).toBe(monthly);
      expect(c.annual.toString()).toBe(annual);
      expect(c.oneTime.toString()).toBe(oneTime);
    },
  );
  it("aggregates annual values before dividing and rounds half up only for display", () => {
    const s = {
      ...base,
      billingCycle: "YEARLY" as const,
      seats: 1,
      unitPrice: "100.10",
    };
    expect(
      formatCost(totalSubscriptionCosts([s, s, s], "2024-02-01").monthly),
    ).toBe("25,03\u00a0€");
    expect(formatCost(subscriptionCosts(s, "2024-02-01").monthly)).toBe(
      "8,34\u00a0€",
    );
  });
  it("keeps a free trial at zero, prices departed seats and excludes inactive recurring amounts", () => {
    expect(
      subscriptionCosts(
        { ...base, status: "TRIAL", seats: 8, unitPrice: "0" },
        "2024-02-01",
      ).annual.isZero(),
    ).toBe(true);
    expect(
      subscriptionCosts(
        { ...base, seats: 8, unitPrice: "19.99" },
        "2024-02-01",
        2,
      ).monthly.toString(),
    ).toBe("39.98");
    expect(
      subscriptionCosts(
        { ...base, status: "CANCELLED", seats: 8, unitPrice: "19.99" },
        "2024-02-01",
      ).annual.isZero(),
    ).toBe(true);
  });
  it("normalizes email identifiers and refuses a password field", () => {
    expect(accountIdentifierSchema.parse("  CELINE@EXAMPLE.INVALID ")).toBe(
      "celine@example.invalid",
    );
    expect(accountIdentifierSchema.parse(" LoginCase ")).toBe("LoginCase");
    expect(
      accountFieldsSchema.safeParse({
        softwareId: "x",
        identifier: "x",
        isShared: false,
        status: "ACTIVE",
        mfaEnabled: false,
        password: "forbidden",
      }).success,
    ).toBe(false);
  });
  it("accepts only euros and consistent dates", () => {
    const fields = {
      planId: "x",
      seats: 1,
      unitPrice: "0",
      billingCycle: "MONTHLY",
      autoRenew: true,
      startDate: "2024-01-01",
    };
    expect(
      subscriptionFieldsSchema.safeParse({ ...fields, currency: "USD" })
        .success,
    ).toBe(false);
    expect(
      subscriptionFieldsSchema.safeParse({ ...fields, endDate: "2023-12-31" })
        .success,
    ).toBe(false);
  });
});
