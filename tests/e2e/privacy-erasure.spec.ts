/** Dedicated operations laboratory: never run against development data. */
import { mkdirSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";
import { test, expect, type Page } from "../fixtures/browser-security";
import { verifyBrowserFixtureSession } from "../fixtures/browser-session";
test.skip(
  process.env.HARNOIS_ERASURE_LAB !== "true",
  "Requires the dedicated erasure restoration laboratory",
);
const origin = process.env.HARNOIS_E2E_ORIGIN ?? "http://localhost:3052";
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  log: [],
});
test.beforeAll(() => {
  expect(new URL(process.env.DATABASE_URL!).pathname).toBe("/harnois_test");
  mkdirSync("docs/screenshots/phase12-06", { recursive: true });
});
test.afterAll(() => db.$disconnect());
async function login(page: Page, role = "ADMIN") {
  const response = await page.request.post("/api/auth/sign-in/email", {
    headers: { origin },
    data: {
      email: `${role.toLowerCase()}@operations.example.invalid`,
      password: "OperationsFixture!2026",
    },
  });
  expect(response.ok()).toBe(true);
  if (role !== "EMPLOYEE")
    await verifyBrowserFixtureSession(db, `operations-fixture-user-${role}`);
}
async function screenshot(page: Page, name: string, project: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(100);
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.screenshot({
    path: `docs/screenshots/phase12-06/${name}-${project}.png`,
    fullPage: true,
  });
}
test("ADMIN reviews an eligible dossier with explicit confirmation controls", async ({
  page,
}, info) => {
  const employee = await db.employee.create({
    data: {
      firstName: "Camille",
      lastName: "Revue fictive",
      email: `review-${info.project.name}@example.invalid`,
      searchText: "camille revue fictive",
      status: "LEFT",
      endDate: new Date("2023-01-15"),
    },
  });
  try {
    await login(page);
    await page.goto(`/employees/${employee.id}/privacy`);
    await page
      .getByRole("button", { name: "Préparer l’aperçu d’effacement" })
      .click();
    await expect(page.getByText("Textes et fichiers à examiner")).toBeVisible();
    await expect(page.getByText("Conditions non remplies")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Confirmer l’effacement irréversible" })
      .click();
    await expect(
      page.getByText(
        "Examinez le périmètre, cochez les deux confirmations et saisissez EFFACER.",
      ),
    ).toBeVisible();
    await screenshot(page, "review", info.project.name);
  } finally {
    await db.auditLog.deleteMany({ where: { entityId: employee.id } });
    await db.employee.delete({ where: { id: employee.id } });
  }
});
test("ADMIN examines blockers and cannot confirm an active employee", async ({
  page,
}, info) => {
  await login(page);
  await page.goto("/employees/operations-fixture-employee-EMPLOYEE/privacy");
  await page
    .getByRole("button", { name: "Préparer l’aperçu d’effacement" })
    .click();
  await expect(page.getByText("Conditions non remplies")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Confirmer l’effacement irréversible" }),
  ).toBeDisabled();
  await screenshot(page, "blocked", info.project.name);
});
test("ADMIN reads the completed status and restricted archive", async ({
  page,
}, info) => {
  await login(page);
  await page.goto("/admin/privacy");
  await screenshot(page, "administration", info.project.name);
  await page.goto("/employees/erasure-fixture-employee/privacy");
  await page.getByRole("button", { name: "Actualiser le traitement" }).click();
  await expect(
    page.getByText("Données identifiantes effacées", { exact: false }).last(),
  ).toBeVisible();
  await screenshot(page, "completed", info.project.name);
});
test("TECHNICIAN cannot open the privacy archive or call its API", async ({
  page,
}) => {
  await login(page, "TECHNICIAN");
  await page.goto("/employees/erasure-fixture-employee/privacy");
  await expect(page).toHaveURL(/forbidden/);
  const response = await page.request.post("/api/privacy/erasure/preview", {
    headers: { origin },
    data: { employeeId: "erasure-fixture-employee" },
  });
  expect(response.status()).toBe(403);
});
test("unauthenticated erasure API is refused", async ({ page }) => {
  const response = await page.request.post("/api/privacy/erasure/confirm", {
    headers: { origin },
    data: { employeeId: "erasure-fixture-employee" },
  });
  expect(response.status()).toBe(401);
});
test("ordinary bookmarks to erased dossiers show the stable access-denied page", async ({
  page,
}) => {
  await login(page);
  for (const path of [
    "/employees/erasure-fixture-employee",
    "/employees/erasure-fixture-employee/edit",
    "/admin/users/erasure-fixture-user",
    "/tickets/erasure-fixture-ticket",
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(/forbidden/);
  }
});
