import { verifyBrowserFixtureSession } from "../fixtures/browser-session";
import { randomUUID, createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { test, expect, type Page } from "../fixtures/browser-security";
import { hashPassword } from "better-auth/crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type UserRole } from "../../src/generated/prisma/client";
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  log: [],
});
let batch: string,
  softwareId: string,
  planId: string,
  subscriptionId: string,
  accountId: string,
  employeeId: string,
  otherId: string,
  leftId: string,
  licenseId: string;
const users: string[] = [],
  ips: string[] = [];
test.use({ actionTimeout: 15000 });
test.beforeEach(async () => {
  batch = "p06-" + randomUUID().slice(0, 8);
  const software = await db.software.create({
    data: {
      name: "Atelier Suite " + batch,
      searchText: "atelier suite editeur demonstration " + batch,
      vendor: "Éditeur Démonstration",
      category: "Collaboration",
      description:
        "Suite de travail fictive pour la validation des logiciels et des accès.",
    },
  });
  softwareId = software.id;
  const plan = await db.softwarePlan.create({
    data: {
      softwareId,
      name: "Équipe",
      billingCycle: "YEARLY",
      listPrice: "120.00",
    },
  });
  planId = plan.id;
  const sub = await db.subscription.create({
    data: {
      planId,
      seats: 5,
      unitPrice: "100.10",
      billingCycle: "YEARLY",
      startDate: new Date("2026-01-01"),
      renewalDate: new Date("2026-12-15"),
      status: "ACTIVE",
      autoRenew: true,
    },
  });
  subscriptionId = sub.id;
  const employees = [];
  for (const [firstName, lastName, status] of [
    ["Céline", "Lefèvre", "ACTIVE"],
    ["Amine", "Perrin", "ACTIVE"],
    ["Noémie", "Roux", "LEFT"],
  ] as const)
    employees.push(
      await db.employee.create({
        data: {
          firstName,
          lastName,
          status,
          email: firstName.toLowerCase() + "@" + batch + ".invalid",
          searchText: firstName.toLowerCase() + " " + lastName.toLowerCase(),
        },
      }),
    );
  [employeeId, otherId, leftId] = employees.map((e) => e.id);
  const license = await db.license.create({
    data: { subscriptionId, employeeId },
  });
  licenseId = license.id;
  await db.license.create({ data: { subscriptionId, employeeId: leftId } });
  const account = await db.softwareAccount.create({
    data: {
      softwareId,
      identifier: "marketing@demonstration.invalid",
      searchText: "marketing@demonstration.invalid",
      isShared: true,
      mfaEnabled: false,
      passwordManagerLocation: "Bitwarden › Démonstration › Collaboration",
      notes: "Compte fictif. Aucun mot de passe conservé.",
    },
  });
  accountId = account.id;
  for (const id of [employeeId, leftId])
    await db.accountAccess.create({
      data: { accountId, employeeId: id, role: "Éditeur" },
    });
  mkdirSync("docs/screenshots/phase06", { recursive: true });
});
async function signIn(page: Page, role: UserRole) {
  const email = "test-" + users.length + "@" + batch + ".invalid",
    password = "Software-browser-password-42";
  const user = await db.user.create({
    data: {
      name: "Camille Martin",
      email,
      emailVerified: true,
      role,
      ...(role === "EMPLOYEE" ? { employeeId } : {}),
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
    "198.22." +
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
async function capture(page: Page, name: string, project: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.screenshot({
    path: `docs/screenshots/phase06/${name}-${project}.png`,
    fullPage: true,
  });
}
test.afterEach(async ({ page }) => {
  await page.goto("about:blank");
  const identities = await db.user.findMany({
    where: { id: { in: users } },
    select: { email: true },
  });
  await db.auditLog.deleteMany({ where: { userId: { in: users } } });
  await db.accountAccess.deleteMany({ where: { account: { softwareId } } });
  await db.license.deleteMany({
    where: { subscription: { plan: { softwareId } } },
  });
  await db.softwareAccount.deleteMany({ where: { softwareId } });
  await db.subscription.deleteMany({ where: { plan: { softwareId } } });
  await db.softwarePlan.deleteMany({ where: { softwareId } });
  await db.software.delete({ where: { id: softwareId } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.employee.deleteMany({
    where: { id: { in: [employeeId, otherId, leftId] } },
  });
  await db.rateLimit.deleteMany({
    where: {
      OR: [
        ...ips.map((ip) => ({ key: { startsWith: ip + "|" } })),
        {
          key: {
            in: identities.map((u) =>
              createHash("sha256").update(u.email).digest("hex"),
            ),
          },
        },
      ],
    },
  });
  users.length = 0;
  ips.length = 0;
});
test.afterAll(async () => db.$disconnect());
test("ADMIN: catalog, subscription, bulk grant, review and departure checklist", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  await signIn(page, "ADMIN");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/software?q=" + batch);
  await expect(
    page.getByRole("heading", { name: "Logiciels", exact: true }),
  ).toBeVisible();
  await capture(page, "catalog", info.project.name);
  await page.goto("/subscriptions/" + subscriptionId);
  await expect(
    page.getByText("Sièges d’employés partis", { exact: true }),
  ).toBeVisible();
  await capture(page, "subscription", info.project.name);
  await page.getByLabel("Amine Perrin").check();
  await capture(page, "bulk-assignment", info.project.name);
  await page.getByRole("button", { name: "Attribuer la sélection" }).click();
  await expect
    .poll(() =>
      db.license.count({
        where: { subscriptionId, employeeId: otherId, revokedAt: null },
      }),
    )
    .toBe(1);
  await page.goto("/accounts/review?softwareId=" + softwareId);
  await expect(
    page.locator("li:visible").filter({ hasText: /^Employé parti$/ }),
  ).toBeVisible();
  await capture(page, "access-review", info.project.name);
  await page.getByRole("button", { name: "Marquer comme revu" }).click();
  await expect(
    page.locator("li:visible").filter({ hasText: /^Employé parti$/ }),
  ).toBeVisible();
  await expect(
    page
      .locator("li:visible")
      .filter({ hasText: /^Revue de plus de 90 jours ou absente$/ }),
  ).toHaveCount(0);
  await page.goto("/employees/" + employeeId + "/edit");
  await expect(
    page.getByRole("heading", {
      name: "Logiciels et accès à clôturer au départ",
    }),
  ).toBeVisible();
  await capture(page, "departure", info.project.name);
  // Another administrator updates the account after this page's initial read.
  await db.softwareAccount.update({
    where: { id: accountId },
    data: { identifier: "updated-after-page-load@demonstration.invalid" },
  });
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Tout retirer dans Harnois" }).click();
  await expect(
    page.getByRole("heading", {
      name: "Liste de contrôle chez les fournisseurs",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("listitem").filter({
      hasText: /Accès · .*updated-after-page-load@demonstration.invalid/,
    }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Retiré dans Harnois. Pensez à libérer la licence chez l’éditeur.",
      { exact: true },
    ),
  ).toBeVisible();
  expect(
    await db.license.count({ where: { employeeId, revokedAt: null } }),
  ).toBe(0);
  expect(
    await db.accountAccess.count({ where: { employeeId, revokedAt: null } }),
  ).toBe(0);
  expect(errors).toEqual([]);
});
test("ADMIN: encrypted key, explicit reveal, expiry, visibility and protected HTTP route", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const user = await signIn(page, "ADMIN");
  await page.goto("/licenses/" + licenseId);
  await page
    .getByLabel("Clé facultative", { exact: true })
    .fill("FICTIVE-ONLY-PHASE06-KEY");
  await page
    .getByRole("button", { name: "Enregistrer la clé", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Afficher la clé", exact: true }),
  ).toBeVisible();
  await capture(page, "key-masked", info.project.name);
  const encrypted = (
    await db.license.findUniqueOrThrow({ where: { id: licenseId } })
  ).licenseKey!;
  expect(encrypted).toMatch(/^v2:primary:/);
  expect(encrypted).not.toContain("FICTIVE-ONLY");
  const bad = await page.request.post(`/api/licenses/${licenseId}/reveal-key`, {
    headers: { origin: "https://evil.invalid" },
  });
  expect(bad.status()).toBe(403);
  await page
    .getByRole("button", { name: "Afficher la clé", exact: true })
    .click();
  await expect(page.getByLabel("Clé de licence", { exact: true })).toHaveText(
    "FICTIVE-ONLY-PHASE06-KEY",
  );
  await capture(page, "key-revealed", info.project.name);
  await expect(page.getByLabel("Clé de licence", { exact: true })).toHaveText(
    "•••• •••• •••• ••••",
    { timeout: 25000 },
  );
  await page
    .getByRole("button", { name: "Afficher la clé", exact: true })
    .click();
  await expect(page.getByLabel("Clé de licence", { exact: true })).toHaveText(
    "FICTIVE-ONLY-PHASE06-KEY",
  );
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByLabel("Clé de licence", { exact: true })).toHaveText(
    "•••• •••• •••• ••••",
  );
  await db.session.updateMany({
    where: { userId: user.id },
    data: { mfaVerifiedAt: new Date(Date.now() - 11 * 60000) },
  });
  const stale = await page.request.post(
    `/api/licenses/${licenseId}/reveal-key`,
    {
      headers: {
        origin: process.env.HARNOIS_E2E_ORIGIN ?? "http://localhost:3041",
      },
    },
  );
  expect(stale.status()).toBe(403);
  expect(await stale.text()).not.toContain("FICTIVE-ONLY");
  expect(
    await db.auditLog.count({
      where: { entityId: licenseId, action: "LICENSE_KEY_REVEALED" },
    }),
  ).toBe(2);
});
test("EMPLOYEE: own software and accounts, no financial or key data", async ({
  page,
}, info) => {
  await signIn(page, "EMPLOYEE");
  await page.goto("/my-software");
  await expect(
    page.getByRole("heading", { name: "Mes logiciels", exact: true }),
  ).toBeVisible();
  await capture(page, "my-software", info.project.name);
  await expect(page.getByText("Noémie")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Afficher la clé" }),
  ).toHaveCount(0);
  await page.goto("/my-accounts");
  await expect(
    page.getByRole("heading", { name: "Mes comptes", exact: true }),
  ).toBeVisible();
  await capture(page, "my-accounts", info.project.name);
  await expect(page.getByText("Bitwarden", { exact: false })).toHaveCount(0);
  await page.goto("/subscriptions");
  await expect(page).toHaveURL(/\/forbidden/);
  expect((await page.request.get("/api/licenses/export")).status()).toBe(403);
});
test("ADMIN: editors persist catalogue, offers, subscriptions and account grants", async ({
  page,
}) => {
  test.setTimeout(90000);
  await signIn(page, "ADMIN");
  await page.goto(`/software/${softwareId}/edit`);
  await page.getByLabel("Éditeur", { exact: true }).fill("Éditeur modifié");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/software/${softwareId}$`));
  expect(
    (await db.software.findUniqueOrThrow({ where: { id: softwareId } })).vendor,
  ).toBe("Éditeur modifié");
  await page.goto(`/software/${softwareId}/plans/new`);
  await page
    .getByLabel("Nom de l’offre", { exact: false })
    .fill("Offre navigateur");
  await page
    .getByLabel("Prix catalogue par siège HT (€)", { exact: true })
    .fill("49,90");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/software/${softwareId}$`));
  expect(
    (
      await db.softwarePlan.findFirstOrThrow({
        where: { softwareId, name: "Offre navigateur" },
      })
    ).listPrice?.toString(),
  ).toBe("49.9");
  await page.goto("/subscriptions/new?trial=true");
  await page.getByLabel("Offre", { exact: false }).selectOption(planId);
  await page.getByLabel("Sièges achetés", { exact: false }).fill("8");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page).toHaveURL(/\/subscriptions\/[^/]+$/);
  await expect(page).not.toHaveURL(/\/subscriptions\/new/);
  expect(
    await db.subscription.count({
      where: { planId, status: "TRIAL", seats: 8, unitPrice: "0" },
    }),
  ).toBe(1);
  await page.goto(`/accounts/${accountId}/edit`);
  await expect(
    page.getByText("Ne saisissez jamais de mot de passe ici.", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("MFA activée sur la plateforme").check();
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/accounts/${accountId}$`));
  await page.getByLabel("Amine Perrin").check();
  await page
    .getByLabel("Rôle sur la plateforme", { exact: true })
    .fill("Lecteur");
  await page.getByRole("button", { name: "Attribuer la sélection" }).click();
  await expect
    .poll(() =>
      db.accountAccess.count({
        where: {
          accountId,
          employeeId: otherId,
          role: "Lecteur",
          revokedAt: null,
        },
      }),
    )
    .toBe(1);
});
test("TECHNICIAN: read access without finances, mutation UI or key endpoint", async ({
  page,
}) => {
  await signIn(page, "TECHNICIAN");
  await page.goto("/software/" + softwareId);
  await expect(
    page.getByRole("heading", { name: "Offres catalogue" }),
  ).toBeVisible();
  await expect(page.getByText("120,00", { exact: false })).toHaveCount(0);
  await page.goto("/licenses/" + licenseId);
  await expect(
    page.getByRole("button", { name: "Afficher la clé" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Retirer la licence" }),
  ).toHaveCount(0);
  expect(
    (
      await page.request.post(`/api/licenses/${licenseId}/reveal-key`, {
        headers: {
          origin: process.env.HARNOIS_E2E_ORIGIN ?? "http://localhost:3041",
        },
      })
    ).status(),
  ).toBe(403);
  await page.goto("/accounts/" + accountId);
  await expect(
    page.getByRole("heading", {
      name: "marketing@demonstration.invalid",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Marquer comme revu" }),
  ).toHaveCount(0);
  expect((await page.request.get("/api/accounts/export")).status()).toBe(403);
});
