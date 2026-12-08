import { describe, it, expect } from "vitest";
import {
  notificationEvents,
  notificationPayloadSchema,
  preferenceInputSchema,
  quietUntil,
  workerHealth,
} from "@/lib/notifications";
import { renderNotification } from "@/server/notifications/templates";
import { taskSlot, parisInstant } from "@/server/scheduler/schedule";
describe("closed notification templates", () => {
  it.each(notificationEvents)(
    "%s excludes arbitrary and sensitive content",
    (event) => {
      const payload = {
        event,
        at: "2026-12-08T07:00:00.000Z",
        entityId: "fixture-id",
        number: 1042,
      };
      expect(
        notificationPayloadSchema.safeParse({
          ...payload,
          description: "private",
          token: "secret",
          licenseKey: "key",
        }).success,
      ).toBe(false);
      const result = renderNotification(payload, "https://example.invalid");
      expect(result.html).toContain('lang="fr"');
      expect(result.text).toContain("/profile/notifications");
      expect(JSON.stringify(result)).not.toMatch(/private|secret|licenseKey/);
    },
  );
  it("rejects preferences for mandatory security and authentication events", () => {
    for (const event of [
      "MFA_RESET",
      "FACTOR_ADDED",
      "INVITATION",
      "PASSWORD_RESET",
    ])
      expect(
        preferenceInputSchema.safeParse({
          preferences: [{ event, channel: "EMAIL", enabled: false }],
          ticketCreatedEmail: "HIGH_URGENT",
          smsQuietEnabled: true,
          smsQuietStart: 1200,
          smsQuietEnd: 480,
        }).success,
      ).toBe(false);
  });
});
describe("Paris schedule and heartbeat", () => {
  it.each([
    ["2026-12-08T16:00:00Z", "2026-12-08"],
    ["2026-12-09T06:30:00Z", null],
    ["2026-12-09T07:30:00Z", "2026-12-09"],
  ])("daily digest catch-up at %s", (now, key) =>
    expect(taskSlot("daily-digest", new Date(now))?.key ?? null).toBe(key),
  );
  it("uses real Paris civil time across both DST transitions", () => {
    expect(parisInstant("2026-03-29", 480).toISOString()).toBe(
      "2026-03-29T06:00:00.000Z",
    );
    expect(parisInstant("2026-10-25", 480).toISOString()).toBe(
      "2026-10-25T07:00:00.000Z",
    );
    expect(
      taskSlot("close-tickets", new Date("2026-10-25T00:10:00Z"))!.key,
    ).not.toBe(
      taskSlot("close-tickets", new Date("2026-10-25T01:10:00Z"))!.key,
    );
  });
  it("defers quiet SMS to 08:00 and preserves daytime sends", () => {
    expect(quietUntil(new Date("2026-03-28T20:00:00Z")).toISOString()).toBe(
      "2026-03-29T06:00:00.000Z",
    );
    const noon = new Date("2026-12-08T11:00:00Z");
    expect(quietUntil(noon)).toEqual(noon);
  });
  it("distinguishes never, running, draining and stale/stopped", () => {
    const now = new Date();
    expect(workerHealth([], now)).toBe("never");
    expect(
      workerHealth(
        [{ state: "RUNNING", lastSeenAt: new Date(+now - 300000) }],
        now,
      ),
    ).toBe("running");
    expect(
      workerHealth(
        [{ state: "RUNNING", lastSeenAt: new Date(+now - 300001) }],
        now,
      ),
    ).toBe("stopped");
    expect(workerHealth([{ state: "DRAINING", lastSeenAt: now }], now)).toBe(
      "draining",
    );
    expect(workerHealth([{ state: "STOPPED", lastSeenAt: now }], now)).toBe(
      "stopped",
    );
  });
});
