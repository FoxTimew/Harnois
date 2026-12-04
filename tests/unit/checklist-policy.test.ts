import { expect, it } from "vitest";
import {
  itemDeadline,
  itemOverdue,
  effectiveItemDone,
  actionRoles,
} from "@/server/checklists/policy";
import { todayInParis } from "@/lib/date-only";
it("calculates civil deadlines across DST and leaves missing references unplanned", () => {
  expect(itemDeadline(null, -7)).toBeNull();
  expect(itemDeadline("2027-03-31", -3)).toBe("2027-03-28");
  expect(itemDeadline("2027-01-25", 1)).toBe("2027-01-26");
  expect(itemDeadline("2026-12-14", -7)).toBe("2026-12-07");
  expect(
    itemOverdue(
      "2027-03-28",
      false,
      "IN_PROGRESS",
      todayInParis(new Date("2027-03-28T21:59:59Z")),
    ),
  ).toBe(false);
  expect(
    itemOverdue(
      "2027-03-28",
      false,
      "IN_PROGRESS",
      todayInParis(new Date("2027-03-28T22:00:00Z")),
    ),
  ).toBe(true);
});
it.each(["DONE", "CANCELLED"] as const)(
  "freezes historical completion in %s",
  (status) => {
    expect(
      effectiveItemDone(
        { isDone: true, actionKey: "REVOKE_ALL_LICENSES" },
        false,
        status,
      ),
    ).toBe(true);
    expect(itemOverdue("2020-01-01", false, status)).toBe(false);
  },
);
it("requires a fresh real condition while active and never grants account deactivation to technicians", () => {
  expect(
    effectiveItemDone(
      { isDone: true, actionKey: "REVOKE_ALL_LICENSES" },
      false,
      "IN_PROGRESS",
    ),
  ).toBe(false);
  expect(actionRoles("DEACTIVATE_USER")).toEqual(["ADMIN"]);
  expect(actionRoles(null)).toContain("TECHNICIAN");
  expect(actionRoles("GRANT_LICENSES")).not.toContain("TECHNICIAN");
});
