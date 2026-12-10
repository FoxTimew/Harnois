import { verifyBrowserFixtureSession } from "../fixtures/browser-session";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { test, expect, type Page } from "../fixtures/browser-security";
import { hashPassword } from "better-auth/crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  PrismaClient,
  type NotificationStatus,
  type UserRole,
} from "../../src/generated/prisma/client";
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  log: [],
});
const password = "Notifications-browser-fixture-42";
let userId: string, batch: string;
const ids: string[] = [];
test.use({ actionTimeout: 10000 });
test.beforeAll(() =>
  mkdirSync("docs/screenshots/phase11", { recursive: true }),
);
test.afterEach(async () => {
  await db.auditLog.deleteMany({
    where: { OR: [{ userId }, { entityId: { in: ids } }] },
  });
  await db.notification.deleteMany({ where: { id: { in: ids } } });
  if (userId) await db.user.delete({ where: { id: userId } });
  ids.length = 0;
});
test.afterAll(() => db.$disconnect());
async function signIn(page: Page, role: UserRole) {
  batch = "p11-browser-" + randomUUID();
  const user = await db.user.create({
    data: {
      name: "Alex Martin (démo)",
      email: batch + "@example.invalid",
      role,
      emailVerified: true,
    },
  });
  userId = user.id;
  await db.account.create({
    data: {
      userId,
      accountId: userId,
      providerId: "credential",
      password: await hashPassword(password),
    },
  });
  if (role !== "EMPLOYEE")
    await db.totpFactor.create({
      data: { userId, secretEncrypted: "fixture", confirmedAt: new Date() },
    });
  await page.addInitScript(() => localStorage.setItem("theme", "light"));
  const origin = test.info().project.use.baseURL!;
  const response = await page.request.post("/api/auth/sign-in/email", {
    data: { email: user.email, password },
    headers: { origin },
  });
  expect(response.status()).toBe(200);
  if (role !== "EMPLOYEE") await verifyBrowserFixtureSession(db, userId);
}
async function notification(
  status: NotificationStatus,
  channel: "IN_APP" | "EMAIL",
  event = "FACTOR_ADDED",
  error: string | null = null,
) {
  const id = randomUUID();
  ids.push(id);
  return db.notification.create({
    data: {
      id,
      dedupeKey: batch + id,
      userId,
      event,
      channel,
      status,
      body: "Texte historique sensible à ne jamais afficher",
      error,
      payload: { event, at: new Date().toISOString() },
      sentAt: status === "SENT" ? new Date() : null,
      scheduledAt: new Date(Date.now() + 86400000),
    },
  });
}
async function shot(page: Page, name: string) {
  await page.evaluate(() =>
    window.scrollTo({ top: 0, left: 0, behavior: "instant" }),
  );
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.screenshot({
    path: `docs/screenshots/phase11/${name}-${test.info().project.name}.png`,
    fullPage: !["bell", "retry-confirmation"].includes(name),
  });
}
test("bell, preferences, admin history and protected retry", async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await signIn(page, "ADMIN");
  await notification("SENT", "IN_APP");
  await notification("SENT", "IN_APP", "RECOVERY_USED");
  await notification(
    "FAILED",
    "EMAIL",
    "FACTOR_REMOVED",
    "SMTP_NOT_CONFIGURED",
  );
  const uncertain = await notification(
    "UNCERTAIN",
    "EMAIL",
    "MFA_RESET",
    "SMTP_UNCERTAIN",
  );
  await page.goto("/notifications");
  await expect(
    page.getByRole("heading", { name: "Notifications", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Texte historique sensible", { exact: false }),
  ).toHaveCount(0);
  await shot(page, "notifications");
  await page.getByRole("button", { name: /^Notifications,/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await shot(page, "bell");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Tout marquer comme lu" }).click();
  await expect
    .poll(() =>
      db.notification.count({
        where: { userId, channel: "IN_APP", readAt: null },
      }),
    )
    .toBe(0);
  await page.goto("/profile/notifications");
  await expect(page.getByText("SMS", { exact: false })).toHaveCount(0);
  await page.getByLabel("Emails des tickets créés").selectOption("ALL");
  await page
    .getByRole("button", { name: "Enregistrer mes préférences" })
    .click();
  await expect(
    page.getByText("Préférences enregistrées.", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Emails des tickets créés")).toHaveValue("ALL");
  await shot(page, "preferences");
  await page.goto("/admin/notifications");
  await expect(
    page.getByRole("heading", { name: "État du worker" }),
  ).toBeVisible();
  await shot(page, "admin-history");
  await page.getByRole("combobox", { name: /^État/ }).selectOption("FAILED");
  await page.getByRole("button", { name: "Filtrer", exact: true }).click();
  await expect(page.getByText("SMTP_NOT_CONFIGURED").first()).toBeVisible();
  await shot(page, "admin-failures");
  await page.goto("/admin/notifications?status=UNCERTAIN");
  await shot(page, "admin-uncertain");
  await db.$executeRaw`UPDATE "Session" SET "mfaVerifiedAt"=clock_timestamp()-interval '11 minutes' WHERE "userId"=${userId}`;
  const origin = test.info().project.use.baseURL!;
  const denied = await page.request.post("/api/notifications", {
    headers: { origin },
    data: {
      operation: "retry",
      data: {
        id: uncertain.id,
        version: uncertain.updatedAt.toISOString(),
        confirm: true,
      },
    },
  });
  expect(denied.status()).toBe(403);
  await verifyBrowserFixtureSession(db, userId);
  await page.getByRole("button", { name: "Renvoyer", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await shot(page, "retry-confirmation");
  await page
    .getByRole("button", { name: "Je confirme le risque de doublon" })
    .click();
  await expect
    .poll(
      async () =>
        (
          await db.notification.findUniqueOrThrow({
            where: { id: uncertain.id },
          })
        ).retryCycle,
    )
    .toBe(1);
  await page.goto("/dashboard");
  await shot(page, "banners");
  expect(errors).toEqual([]);
});
test("employee sees only personal notifications and cannot administer", async ({
  page,
}) => {
  await signIn(page, "EMPLOYEE");
  await notification("SENT", "IN_APP");
  await page.goto("/notifications");
  await expect(
    page.getByText("Facteur de sécurité ajouté", { exact: false }).first(),
  ).toBeVisible();
  expect((await page.request.get("/api/notifications/health")).status()).toBe(
    403,
  );
  await page.goto("/admin/notifications");
  await expect(page).toHaveURL(/\/forbidden/);
  await page.goto("/profile/notifications");
  await expect(page.getByText("SMS", { exact: false })).toHaveCount(0);
  await expect(page.getByLabel("Emails des tickets créés")).toHaveCount(0);
});
