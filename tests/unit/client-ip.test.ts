import { describe, expect, it } from "vitest";
import {
  clientIp,
  trustedIpHeader,
  withTrustedClientIp,
} from "@/server/auth/client-ip";
import { configuredAuthRateRules } from "@/server/auth/rate-limit";

describe("trusted client addresses", () => {
  it("ignores forged headers by default, including our internal header", () => {
    const request = new Request("https://example.invalid", {
      headers: {
        "x-real-ip": "192.0.2.1",
        "x-forwarded-for": "192.0.2.2",
        [trustedIpHeader]: "192.0.2.3",
      },
    });
    expect(clientIp(request.headers, "none")).toBeUndefined();
    expect(
      withTrustedClientIp(request, "none").headers.has(trustedIpHeader),
    ).toBe(false);
  });
  it("takes only the address appended by the single trusted proxy", () => {
    expect(
      clientIp(
        new Headers({ "x-forwarded-for": "forged, 192.0.2.9" }),
        "x-forwarded-for",
      ),
    ).toBe("192.0.2.9");
  });
  it.each(["192.0.2.1,", "192.0.2.1, invalid", "192.0.2.1, unknown"])(
    "does not fall back left for %s",
    (value) => {
      expect(
        clientIp(new Headers({ "x-forwarded-for": value }), "x-forwarded-for"),
      ).toBeUndefined();
    },
  );
  it.each(["", "unknown", "192.0.2.1, 192.0.2.2", "192.0.2.1:1234"])(
    "rejects malformed single-address header %s",
    (value) => {
      expect(
        clientIp(new Headers({ "x-real-ip": value }), "x-real-ip"),
      ).toBeUndefined();
    },
  );
  it("canonicalizes IPv6 and returns no address when the header is absent", () => {
    expect(
      clientIp(
        new Headers({ "x-real-ip": "2001:0db8:0:0:0:0:0:1" }),
        "x-real-ip",
      ),
    ).toBe("2001:db8::1");
    expect(clientIp(new Headers(), "x-real-ip")).toBeUndefined();
  });
  it("uses the high shared fallback even when a configured proxy omits the header", () => {
    const rules = configuredAuthRateRules();
    expect(
      rules["/sign-in/email"](new Request("https://example.invalid")),
    ).toEqual({ max: 300, window: 60 });
    expect(
      rules["/sign-in/email"](
        new Request("https://example.invalid", {
          headers: { [trustedIpHeader]: "192.0.2.1" },
        }),
      ),
    ).toEqual({ max: 10, window: 60 });
  });
});
