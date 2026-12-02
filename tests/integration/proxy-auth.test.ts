import { afterEach, describe, expect, it } from "vitest";
import { hashPassword } from "better-auth/crypto";
import { authFixture, testPassword, type AuthFixture } from "../fixtures/auth";
import { passwordRateKey } from "@/server/auth/rate-limit";
let f: AuthFixture;
afterEach(async () => {
  if (f) await f.cleanup();
});
describe("proxy authentication policy", () => {
  it("allows fifty distinct accounts in one minute with no trusted IP", async () => {
    f = authFixture(undefined, false, "none");
    const password = await hashPassword(testPassword);
    const started = Date.now();
    for (let i = 0; i < 50; i++) {
      const user = await f.user("EMPLOYEE", false);
      await f.db.account.create({
        data: {
          userId: user.id,
          providerId: "credential",
          accountId: user.id,
          password,
        },
      });
      const response = await f.send("/sign-in/email", {
        email: user.email,
        password: testPassword,
      });
      expect(response.status, "login " + (i + 1)).toBe(200);
    }
    expect(Date.now() - started).toBeLessThan(60_000);
  }, 65_000);
  it("blocks an eleventh attempt on one account even with a correct password and rotating forged IPs", async () => {
    f = authFixture(undefined, false, "none");
    const user = await f.user();
    for (let i = 0; i < 10; i++) {
      const request = f.request("/sign-in/email", {
        email: user.email,
        password: "incorrect-password",
      });
      request.headers.set("x-real-ip", "192.0.2." + (i + 1));
      expect((await f.auth.handler(request)).status).toBe(401);
    }
    expect(
      (
        await f.send("/sign-in/email", {
          email: user.email,
          password: testPassword,
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await f.db.rateLimit.findUniqueOrThrow({
          where: { key: passwordRateKey(user.email) },
        })
      ).count,
    ).toBe(10);
    expect(await f.db.session.count({ where: { userId: user.id } })).toBe(0);
  });
  it("separates configured proxy IP counters", async () => {
    f = authFixture();
    for (let i = 0; i < 10; i++)
      expect(
        (
          await f.send("/sign-in/email", {
            email: f.email(),
            password: "incorrect-password",
          })
        ).status,
      ).toBe(401);
    expect(
      (
        await f.send("/sign-in/email", {
          email: f.email(),
          password: "incorrect-password",
        })
      ).status,
    ).toBe(429);
    const request = f.request("/sign-in/email", {
      email: f.email(),
      password: "incorrect-password",
    });
    request.headers.set("x-real-ip", "192.0.2.198");
    expect((await f.auth.handler(request)).status).toBe(401);
    // This address belongs only to this fixture.
    await f.db.rateLimit.deleteMany({
      where: { key: { startsWith: "192.0.2.198|" } },
    });
  });
});
