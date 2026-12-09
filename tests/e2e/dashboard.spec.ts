import { verifyBrowserFixtureSession } from "../fixtures/browser-session";
import { randomUUID, createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { test, expect, type Page } from "../fixtures/browser-security";
import { hashPassword } from "better-auth/crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type UserRole } from "../../src/generated/prisma/client";
import { createDashboardScenario } from "../fixtures/dashboard-data";
import { todayInParis } from "../../src/lib/date-only";
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  log: [],
});
let scenario: Awaited<ReturnType<typeof createDashboardScenario>>,
  batch: string;
const users: string[] = [],
  emails: string[] = [],
  ips: string[] = [];
test.use({ actionTimeout: 15000 });
test.beforeEach(async () => {
  batch = "p08-" + randomUUID().slice(0, 8);
  scenario = await db.$transaction((tx) =>
    createDashboardScenario(
      tx as unknown as PrismaClient,
      "Démo " + batch,
      todayInParis(),
      () => randomUUID() + "@example.invalid",
    ),
  );
  await db.employee.update({
    where: { id: scenario.emp.id },
    data: { lastName: "Lefèvre", searchText: "celine lefevre demonstration" },
  });
  await db.employee.update({
    where: { id: scenario.other.id },
    data: { lastName: "Martin", searchText: "anais martin demonstration" },
  });
  await db.software.update({
    where: { id: scenario.software.id },
    data: {
      name: "Atelier Suite · " + batch,
      searchText: "atelier suite demonstration " + batch,
    },
  });
  await db.equipment.update({
    where: { id: scenario.loan.id },
    data: {
      name: "Portable de mobilité",
      assetTag: "DEMO-008-" + batch,
      searchText: "portable mobilite demonstration " + batch,
    },
  });
  await db.equipment.update({
    where: { id: scenario.equipment.id },
    data: {
      name: "Poste de travail",
      assetTag: "DEMO-009-" + batch,
      searchText: "poste travail demonstration " + batch,
    },
  });
  await db.softwareAccount.update({
    where: { id: scenario.account.id },
    data: {
      identifier: "atelier@demonstration.invalid",
      searchText: "atelier@demonstration.invalid",
    },
  });
  mkdirSync("docs/screenshots/phase08", { recursive: true });
});
async function signIn(page: Page, role: UserRole) {
  await page.context().clearCookies();
  const email = `${role.toLowerCase()}@${batch}.invalid`,
    password = "Dashboard-browser-password-42";
  emails.push(email);
  const user = await db.user.create({
    data: {
      name: "Céline Lefèvre",
      email,
      emailVerified: true,
      role,
      ...(role === "EMPLOYEE" ? { employeeId: scenario.emp.id } : {}),
    },
  });
  users.push(user.id);
  await db.account.create({
    data: {
      userId: user.id,
      accountId: user.id,
      providerId: "credential",
      password: await hashPassword(password),
    },
  });
  if (role !== "EMPLOYEE")
    await db.totpFactor.create({
      data: {
        userId: user.id,
        secretEncrypted: "fixture",
        confirmedAt: new Date(),
      },
    });
  const ip =
    "198.24." +
    Math.floor(Math.random() * 200) +
    "." +
    (1 + Math.floor(Math.random() * 200));
  ips.push(ip);
  await page.setExtraHTTPHeaders({ "x-real-ip": ip });
  expect(
    (
      await page.request.post("/api/auth/sign-in/email", {
        data: { email, password },
        headers: {
          origin: process.env.HARNOIS_E2E_ORIGIN ?? "http://localhost:3041",
          "x-real-ip": ip,
        },
      })
    ).ok(),
  ).toBe(true);
  if (role !== "EMPLOYEE") await verifyBrowserFixtureSession(db, user.id);
  return user;
}
async function capture(
  page: Page,
  name: string,
  project: string,
  theme: string,
) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.screenshot({
    path: `docs/screenshots/phase08/${name}-${project}-${theme}.png`,
    fullPage: true,
  });
}
for (const theme of ["light", "dark"])
  test(`dashboard, assignments, search and personal home in ${theme}`, async ({
    page,
  }, info) => {
    test.setTimeout(120000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(
      (value) => localStorage.setItem("theme", value),
      theme,
    );
    await signIn(page, "ADMIN");
    await page.goto("/");
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(
      page.getByRole("heading", { name: "Tableau de bord", exact: true }),
    ).toBeVisible();
    await expect(page.locator("html")).toHaveClass(new RegExp(theme));
    await capture(page, "dashboard-admin", info.project.name, theme);
    await page.goto("/assignments?organizationId=" + scenario.org.id);
    await page
      .getByRole("button", {
        name: "Matériel de Céline Lefèvre : 1",
        exact: true,
      })
      .click();
    await expect(page.getByRole("dialog")).toContainText(
      "Portable de mobilité",
    );
    await capture(page, "assignments-preview", info.project.name, theme);
    await page.getByRole("button", { name: "Fermer le panneau" }).click();
    await page.goto("/dashboard");
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog")).toBeVisible();
    const searchRequest = page.waitForRequest(
      (r) => r.url().endsWith("/api/search") && r.method() === "POST",
    );
    await page
      .getByRole("searchbox", { name: "Rechercher dans Harnois" })
      .fill("demonstration");
    await searchRequest;
    await expect(
      page.getByRole("dialog").getByRole("link", { name: /Céline Lefèvre/ }),
    ).toBeVisible();
    expect(page.url()).not.toContain("demonstration");
    await capture(page, "search", info.project.name, theme);
    await page
      .getByRole("searchbox", { name: "Rechercher dans Harnois" })
      .fill("DEMO-008-" + batch);
    await expect(
      page
        .getByRole("dialog")
        .getByRole("link", { name: /Portable de mobilité/ }),
    ).toBeVisible();
    await page
      .getByRole("searchbox", { name: "Rechercher dans Harnois" })
      .press("Enter");
    await expect(page).toHaveURL(
      new RegExp("/equipment/" + scenario.loan.id + "$"),
    );
    await signIn(page, "TECHNICIAN");
    await page.goto("/");
    await expect(page).toHaveURL(/\/dashboard$/);
    expect(await page.locator("main").innerText()).not.toMatch(
      /€|Finances|Factures en retard|Valeur nette|HT\/mois/,
    );
    const techResponse = await page.request.get("/dashboard");
    expect(await techResponse.text()).not.toMatch(
      /"unitPrice"|"purchasePrice"|"amountExclTax"/,
    );
    await capture(page, "dashboard-technician", info.project.name, theme);
    await page.goto("/subscriptions/" + scenario.sub.id);
    await expect(
      page.getByRole("heading", { name: /Atelier Suite/ }),
    ).toBeVisible();
    expect(await page.locator("main").innerText()).not.toContain("€");
    await page.goto("/subscriptions/" + scenario.sub.id + "/edit");
    await expect(page).toHaveURL(/\/forbidden$/);
    await signIn(page, "EMPLOYEE");
    await page.goto("/");
    await expect(page).toHaveURL(/\/my-space$/);
    await expect(
      page.getByRole("heading", { name: "Mon espace", exact: true }),
    ).toBeVisible();
    await expect(page.locator("main")).toContainText("Portable de mobilité");
    expect(await page.locator("main").innerText()).not.toContain(
      "Poste de travail",
    );
    await capture(page, "my-space", info.project.name, theme);
    await page.goto("/assignments");
    await expect(page).toHaveURL(/\/forbidden$/);
    expect(
      (
        await page.request.get(
          "/api/assignments?employeeId=" + scenario.emp.id + "&kind=equipment",
        )
      ).status(),
    ).toBe(403);
    expect((await page.request.get("/api/assignments/export")).status()).toBe(
      403,
    );
    await page.goto("/my-space");
    await page.keyboard.press("Meta+k");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page
      .getByRole("searchbox", { name: "Rechercher dans Harnois" })
      .fill("demonstration");
    await expect(
      page
        .getByRole("dialog")
        .getByRole("link", { name: /Portable de mobilité/ }),
    ).toBeVisible();
    expect(await page.getByRole("dialog").innerText()).not.toContain(
      "Poste de travail",
    );
    expect(errors).toEqual([]);
  });
test("refreshes after browser back and enforces search HTTP/session boundaries", async ({
  page,
}) => {
  const user = await signIn(page, "ADMIN");
  await page.goto("/dashboard");
  const overdue = page.locator('a[href="/invoices?overdue=true"]');
  await expect(overdue).toContainText("1 facture(s)");
  await page
    .getByRole("link", { name: "Voir les assignations", exact: true })
    .click();
  await expect(page).toHaveURL(/\/assignments$/);
  await expect(
    page.getByRole("heading", { name: "Assignations", exact: true }),
  ).toBeVisible();
  await db.invoice.update({
    where: { id: scenario.invoice.id },
    data: { status: "PAID", paidAt: new Date() },
  });
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(overdue).toContainText("0 facture(s)");
  const headers = {
    origin: process.env.HARNOIS_E2E_ORIGIN ?? "http://localhost:3041",
  };
  expect((await page.request.get("/api/search")).status()).toBe(405);
  expect(
    (
      await page.request.post("/api/search", {
        headers: { origin: "https://external.invalid" },
        data: { q: "demo" },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await page.request.post("/api/search", { headers, data: { q: "a" } })
    ).status(),
  ).toBe(400);
  expect(
    (
      await page.request.post("/api/search", {
        headers,
        data: { q: "a".repeat(2500) },
      })
    ).status(),
  ).toBe(400);
  const valid = await page.request.post("/api/search", {
    headers,
    data: { q: "demo" },
  });
  expect(valid.ok()).toBe(true);
  expect(valid.headers()["cache-control"]).toContain("no-store");
  await db.session.updateMany({
    where: { userId: user.id },
    data: { mfaVerifiedAt: null },
  });
  expect(
    (
      await page.request.post("/api/search", { headers, data: { q: "demo" } })
    ).status(),
  ).toBe(403);
  await db.user.update({ where: { id: user.id }, data: { isActive: false } });
  expect(
    (
      await page.request.post("/api/search", { headers, data: { q: "demo" } })
    ).status(),
  ).toBe(401);
});
test.afterEach(async ({ page }) => {
  await page.goto("about:blank");
  if (!scenario) return;
  await db.auditLog.deleteMany({ where: { userId: { in: users } } });
  await db.invoice.deleteMany({ where: { supplierId: scenario.supplier.id } });
  await db.accountAccess.deleteMany({
    where: { accountId: scenario.account.id },
  });
  await db.softwareAccount.delete({ where: { id: scenario.account.id } });
  await db.license.deleteMany({
    where: { subscription: { planId: scenario.plan.id } },
  });
  await db.subscription.deleteMany({ where: { planId: scenario.plan.id } });
  await db.softwarePlan.delete({ where: { id: scenario.plan.id } });
  await db.software.delete({ where: { id: scenario.software.id } });
  await db.equipmentAssignment.deleteMany({
    where: { equipmentId: { in: [scenario.equipment.id, scenario.loan.id] } },
  });
  await db.equipment.deleteMany({
    where: { categoryId: scenario.category.id },
  });
  await db.category.delete({ where: { id: scenario.category.id } });
  await db.supplier.delete({ where: { id: scenario.supplier.id } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.employee.deleteMany({
    where: {
      id: { in: [scenario.emp.id, scenario.left.id, scenario.other.id] },
    },
  });
  await db.department.delete({ where: { id: scenario.department.id } });
  await db.location.delete({ where: { id: scenario.location.id } });
  await db.organization.deleteMany({
    where: { id: { in: [scenario.org.id, scenario.otherOrg.id] } },
  });
  await db.rateLimit.deleteMany({
    where: {
      OR: [
        ...ips.map((ip) => ({ key: { startsWith: ip + "|" } })),
        {
          key: {
            in: [
              ...emails.map((e) =>
                createHash("sha256").update(e).digest("hex"),
              ),
              ...users.map(
                (id) =>
                  "global-search:" +
                  createHash("sha256").update(id).digest("hex"),
              ),
            ],
          },
        },
      ],
    },
  });
  users.length = 0;
  emails.length = 0;
  ips.length = 0;
});
test.afterAll(async () => db.$disconnect());
