import { cleanupBrowserNotifications } from "../fixtures/browser-notifications";
import { verifyBrowserFixtureSession } from "../fixtures/browser-session";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { test, expect, type Page } from "../fixtures/browser-security";
import { hashPassword } from "better-auth/crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type UserRole } from "../../src/generated/prisma/client";
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  log: [],
});
const origin = process.env.HARNOIS_E2E_ORIGIN ?? "http://localhost:3041",
  password = "Checklist-browser-password-42";
let employeeId: string,
  templateId: string,
  softwareId: string,
  planId: string,
  subscriptionId: string,
  accountId: string,
  equipmentId: string,
  categoryId: string,
  batch: string,
  hashed: string;
const users = new Map<UserRole, { id: string; email: string }>();
test.use({ actionTimeout: 10000 });
test.beforeAll(async () => {
  hashed = await hashPassword(password);
  mkdirSync("docs/screenshots/phase10", { recursive: true });
  mkdirSync("docs/examples", { recursive: true });
});
test.beforeEach(async ({ page }) => {
  batch = "p10-" + randomUUID();
  await page.setExtraHTTPHeaders({
    "x-real-ip": `198.26.${Math.floor(Math.random() * 200)}.${1 + Math.floor(Math.random() * 200)}`,
  });
  await page.addInitScript(() => localStorage.setItem("theme", "light"));
  employeeId = (
    await db.employee.create({
      data: {
        firstName: "Camille",
        lastName: "Martin (démo)",
        email: batch + "@example.invalid",
        searchText: "camille martin demo",
        status: "OFFBOARDING",
        endDate: new Date("2026-12-01"),
      },
    })
  ).id;
  templateId = (
    await db.checklistTemplate.create({
      data: {
        name: "Départ de démonstration " + batch.slice(-4),
        type: "OFFBOARDING",
        description:
          "Préparer une restitution complète et conserver les preuves de clôture.",
        items: {
          create: [
            {
              label: "Préparer le départ",
              position: 0,
              dueOffsetDays: -7,
              defaultAssigneeRole: "ADMIN",
            },
            {
              label: "Récupérer le matériel",
              position: 1,
              dueOffsetDays: 0,
              actionKey: "RETURN_ALL_EQUIPMENT",
              defaultAssigneeRole: "TECHNICIAN",
            },
            {
              label: "Retirer les licences",
              position: 2,
              dueOffsetDays: 0,
              actionKey: "REVOKE_ALL_LICENSES",
              defaultAssigneeRole: "IT_MANAGER",
            },
            {
              label: "Révoquer les accès",
              position: 3,
              dueOffsetDays: 0,
              actionKey: "REVOKE_ALL_ACCESSES",
              defaultAssigneeRole: "IT_MANAGER",
            },
            {
              label: "Désactiver Harnois",
              position: 4,
              dueOffsetDays: 0,
              actionKey: "DEACTIVATE_USER",
              defaultAssigneeRole: "ADMIN",
            },
          ],
        },
      },
    })
  ).id;
  categoryId = (await db.category.create({ data: { name: batch } })).id;
  equipmentId = (
    await db.equipment.create({
      data: {
        categoryId,
        name: "Portable professionnel de démonstration",
        assetTag: "DEMO-" + batch.slice(-8),
        searchText: "portable demonstration",
        status: "ASSIGNED",
      },
    })
  ).id;
  await db.equipmentAssignment.create({ data: { employeeId, equipmentId } });
  softwareId = (
    await db.software.create({
      data: {
        name: "Suite Boréale " + batch.slice(-4),
        searchText: "suite boreale",
      },
    })
  ).id;
  planId = (
    await db.softwarePlan.create({
      data: { softwareId, name: "Équipe", billingCycle: "MONTHLY" },
    })
  ).id;
  subscriptionId = (
    await db.subscription.create({
      data: {
        planId,
        seats: 5,
        unitPrice: "12.50",
        billingCycle: "MONTHLY",
        status: "ACTIVE",
        startDate: new Date("2026-01-01"),
      },
    })
  ).id;
  await db.license.create({ data: { employeeId, subscriptionId } });
  accountId = (
    await db.softwareAccount.create({
      data: {
        softwareId,
        identifier: "Espace collaboratif de démonstration",
        searchText: "espace collaboratif",
        status: "ACTIVE",
      },
    })
  ).id;
  await db.accountAccess.create({ data: { employeeId, accountId } });
});
async function signIn(page: Page, role: UserRole) {
  await page.context().clearCookies();
  let user = users.get(role);
  if (!user) {
    user = await db.user.create({
      data: {
        name:
          role === "ADMIN"
            ? "Alex · équipe IT"
            : role === "TECHNICIAN"
              ? "Sam · technicien"
              : "Camille · employée",
        email: role.toLowerCase() + "@" + batch + ".invalid",
        role,
        emailVerified: true,
        ...(role === "EMPLOYEE" ? { employeeId } : {}),
      },
    });
    users.set(role, user);
    await db.account.create({
      data: {
        userId: user.id,
        accountId: user.id,
        providerId: "credential",
        password: hashed,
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
  }
  expect(
    (
      await page.request.post("/api/auth/sign-in/email", {
        data: { email: user.email, password },
        headers: { origin },
      })
    ).ok(),
  ).toBe(true);
  if (role !== "EMPLOYEE") await verifyBrowserFixtureSession(db, user.id);
  return user;
}
async function shot(page: Page, name: string, project: string) {
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, {
    timeout: 10000,
  });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.screenshot({
    path: `docs/screenshots/phase10/${name}-${project}.png`,
    fullPage: true,
  });
}
async function confirm(page: Page) {
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Confirmer", exact: true })
    .click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
}
test("departure workflow, reminders, PDF and explicit employee transition", async ({
  page,
}, info) => {
  test.setTimeout(150000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const actor = await signIn(page, "ADMIN");
  await page.goto(`/checklists/new?employeeId=${employeeId}&type=OFFBOARDING`);
  await expect(page).toHaveURL(/\/checklists\/new/);
  await page
    .getByRole("combobox", { name: /^Modèle/ })
    .selectOption(templateId);
  await page
    .getByRole("button", { name: "Lancer la checklist", exact: true })
    .click();
  await expect(page).toHaveURL(/\/checklists\/c[a-z0-9]+$/);
  const id = page.url().split("/").at(-1)!;
  await db.checklistItem.updateMany({
    where: { checklistId: id },
    data: { assigneeId: actor.id },
  });
  await page.goto(`/checklists?mine=true&employeeId=${employeeId}&late=true`);
  await expect(
    page
      .getByText("Camille Martin (démo)", { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  await shot(page, "list-mine-overdue", info.project.name);
  await page.goto("/dashboard");
  await expect(
    page.getByRole("heading", { name: "Arrivées et départs", exact: true }),
  ).toBeVisible();
  await shot(page, "dashboard-checklists", info.project.name);
  await page.goto(`/checklists/templates/${templateId}/edit`);
  await expect(
    page.getByRole("heading", { name: "Ordre des tâches" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Réordonner les tâches", exact: true })
    .click();
  const first = page.getByTestId("template-item").first();
  await first.getByRole("button", { name: "Descendre la tâche 1" }).focus();
  await page.keyboard.press("Enter");
  await expect(
    page
      .getByTestId("template-item")
      .nth(1)
      .getByLabel("Libellé", { exact: true }),
  ).toHaveValue("Préparer le départ");
  await page
    .getByTestId("template-item")
    .nth(1)
    .getByRole("button", { name: "Déplacer la tâche 2" })
    .dragTo(
      page
        .getByTestId("template-item")
        .first()
        .getByRole("button", { name: "Déplacer la tâche 1" }),
      { sourcePosition: { x: 6, y: 6 }, targetPosition: { x: 6, y: 6 } },
    );
  await expect(
    page
      .getByTestId("template-item")
      .first()
      .getByLabel("Libellé", { exact: true }),
  ).toHaveValue("Préparer le départ");
  await shot(page, "template-editor", info.project.name);
  await page
    .getByRole("button", { name: "Enregistrer le modèle", exact: true })
    .click();
  await expect(page).toHaveURL(/\/checklists\/templates$/);
  await page.goto(`/checklists/${id}`);
  for (const name of ["Retirer les licences", "Révoquer les accès"]) {
    const card = page
      .getByTestId("checklist-task")
      .filter({ has: page.getByRole("heading", { name, exact: true }) });
    await card
      .locator("summary")
      .filter({
        hasText:
          name === "Retirer les licences"
            ? "Retirer toutes les licences"
            : "Révoquer tous les accès",
      })
      .click();
    await card
      .getByRole("button", { name: "Exécuter l’action", exact: true })
      .click();
    await confirm(page);
    await expect(card.getByText("Validée", { exact: true })).toBeVisible();
  }
  await expect(
    page.getByRole("heading", { name: /Libérer .* chez l’éditeur/ }),
  ).toHaveCount(2);
  await shot(page, "departure-actions-reminders", info.project.name);
  const card = page.getByTestId("checklist-task").filter({
    has: page.getByRole("heading", {
      name: "Récupérer le matériel",
      exact: true,
    }),
  });
  await card
    .locator("summary")
    .filter({ hasText: "Récupérer tout le matériel" })
    .click();
  await card
    .getByLabel("État constaté (requis pour une restitution)")
    .selectOption("GOOD");
  await card
    .getByRole("button", { name: "Exécuter l’action", exact: true })
    .click();
  await confirm(page);
  await expect(card.getByText("Validée", { exact: true })).toBeVisible();
  const userCard = page.getByTestId("checklist-task").filter({
    has: page.getByRole("heading", {
      name: "Désactiver Harnois",
      exact: true,
    }),
  });
  await userCard
    .getByRole("button", { name: "Vérifier et valider", exact: true })
    .click();
  await confirm(page);
  await expect(userCard.getByText("Validée", { exact: true })).toBeVisible();
  const manuals = await db.checklistItem.findMany({
    where: { checklistId: id, actionKey: null },
    orderBy: { position: "asc" },
  });
  for (const item of manuals) {
    const c = page.getByTestId("checklist-task").filter({
      has: page.getByRole("heading", { name: item.label, exact: true }),
    });
    await c
      .getByRole("button", { name: "Valider la tâche", exact: true })
      .click();
    await confirm(page);
    await expect(c.getByText("Validée", { exact: true })).toBeVisible();
  }
  await expect(page.getByTestId("status-proposal")).toBeVisible();
  await shot(page, "status-proposal", info.project.name);
  const pdf = await page.request.get(`/api/checklists/${id}/export`);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  if (info.project.name === "desktop")
    writeFileSync("docs/examples/checklist-departure.pdf", await pdf.body());
  await page
    .getByRole("button", { name: "Passer l’employé en Parti", exact: true })
    .click();
  await confirm(page);
  await expect(page.getByTestId("status-proposal")).toHaveCount(0);
  expect(
    (await db.employee.findUniqueOrThrow({ where: { id: employeeId } })).status,
  ).toBe("LEFT");
  await page.goto("/dashboard");
  await expect(
    page.getByRole("heading", { name: "Arrivées et départs", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
test("technician limits and employee denial on pages and PDF", async ({
  page,
}) => {
  await signIn(page, "TECHNICIAN");
  await page.goto(`/checklists/new?employeeId=${employeeId}`);
  await expect(page).toHaveURL(/\/checklists\/new/);
  await page
    .getByRole("combobox", { name: /^Modèle/ })
    .selectOption(templateId);
  await page
    .getByRole("button", { name: "Lancer la checklist", exact: true })
    .click();
  await expect(page).toHaveURL(/\/checklists\/c[a-z0-9]+$/);
  const id = page.url().split("/").at(-1)!;
  const adminTask = page.getByTestId("checklist-task").filter({
    has: page.getByRole("heading", {
      name: "Désactiver Harnois",
      exact: true,
    }),
  });
  await expect(
    adminTask.getByRole("button", { name: "Exécuter l’action" }),
  ).toHaveCount(0);
  await page.goto("/checklists/templates");
  await expect(page).toHaveURL(/\/forbidden$/);
  await signIn(page, "EMPLOYEE");
  for (const route of [
    "/checklists",
    `/checklists/${id}`,
    "/checklists/new",
    `/employees/${employeeId}?tab=checklists`,
  ]) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/forbidden$/);
  }
  expect(
    (await page.request.get(`/api/checklists/${id}/export`)).status(),
  ).toBe(403);
});
test.afterEach(async () => {
  const userIds = [...users.values()].map((u) => u.id),
    lists = (
      await db.checklist.findMany({
        where: { employeeId },
        select: { id: true },
      })
    ).map((c) => c.id);
  await db.auditLog.deleteMany({
    where: { OR: [{ userId: { in: userIds } }, { entityId: { in: lists } }] },
  });
  await db.checklistEvent.deleteMany({ where: { checklistId: { in: lists } } });
  await db.checklistItem.deleteMany({ where: { checklistId: { in: lists } } });
  await db.checklist.deleteMany({ where: { id: { in: lists } } });
  await db.checklistTemplateItem.deleteMany({ where: { templateId } });
  await db.checklistTemplate.deleteMany({ where: { id: templateId } });
  await db.equipmentAssignment.deleteMany({ where: { equipmentId } });
  await db.equipment.deleteMany({ where: { id: equipmentId } });
  await db.category.deleteMany({ where: { id: categoryId } });
  await db.license.deleteMany({ where: { subscriptionId } });
  await db.accountAccess.deleteMany({ where: { accountId } });
  await db.softwareAccount.deleteMany({ where: { id: accountId } });
  await db.subscription.deleteMany({ where: { id: subscriptionId } });
  await db.softwarePlan.deleteMany({ where: { id: planId } });
  await db.software.deleteMany({ where: { id: softwareId } });
  await cleanupBrowserNotifications(db, userIds);
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.employee.deleteMany({ where: { id: employeeId } });
  users.clear();
});
test.afterAll(async () => {
  await db.$disconnect();
});
