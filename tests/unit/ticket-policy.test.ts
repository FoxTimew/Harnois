import { describe, expect, it } from "vitest";
import {
  effectiveTicketStatus,
  effectiveClosedAt,
  ticketDeadline,
  ticketOverdue,
  resolutionWindowMs,
} from "@/server/tickets/policy";
describe("ticket lifecycle clock", () => {
  const resolvedAt = new Date("2027-03-25T10:00:00Z");
  it.each([-1, 0, 1])("closes at exactly 168 hours (%s ms)", (offset) => {
    const now = new Date(resolvedAt.getTime() + resolutionWindowMs + offset);
    const row = { status: "RESOLVED" as const, resolvedAt, closedAt: null };
    expect(effectiveTicketStatus(row, now)).toBe(
      offset < 0 ? "RESOLVED" : "CLOSED",
    );
    expect(effectiveClosedAt(row, now)).toEqual(
      offset < 0 ? null : new Date(resolvedAt.getTime() + resolutionWindowMs),
    );
    expect(row.status).toBe("RESOLVED");
    expect(row.closedAt).toBeNull();
  });
  it.each([
    ["URGENT", 4],
    ["HIGH", 24],
    ["MEDIUM", 72],
    ["LOW", 168],
  ] as const)("sets %s in elapsed hours", (priority, hours) => {
    expect(
      ticketDeadline(resolvedAt, priority).getTime() - resolvedAt.getTime(),
    ).toBe(hours * 3_600_000);
  });
  it.each([
    ["2026-12-04T15:00:00Z", "HIGH", "2026-12-05T15:00:00Z"],
    ["2027-03-28T00:30:00Z", "URGENT", "2027-03-28T04:30:00Z"],
    ["2027-10-24T08:00:00Z", "LOW", "2027-10-31T08:00:00Z"],
  ] as const)(
    "handles weekends and clock changes from %s",
    (start, priority, end) => {
      expect(ticketDeadline(new Date(start), priority)).toEqual(new Date(end));
    },
  );
  it("counts WAITING as overdue, but not resolved or an exact deadline", () => {
    const row = {
      status: "WAITING" as const,
      dueAt: resolvedAt,
      resolvedAt: null,
    };
    expect(ticketOverdue(row, resolvedAt)).toBe(false);
    expect(ticketOverdue(row, new Date(resolvedAt.getTime() + 1))).toBe(true);
    expect(
      ticketOverdue(
        { ...row, status: "RESOLVED", resolvedAt },
        new Date(resolvedAt.getTime() + 1),
      ),
    ).toBe(false);
  });
});
