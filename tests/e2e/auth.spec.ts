import { cleanupBrowserNotifications } from "../fixtures/browser-notifications";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { expect, test } from "../fixtures/browser-security";
import { hashPassword } from "better-auth/crypto";
import { generate } from "otplib";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";

// playwright.config loads and validates harnois_test before this module runs.
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  log: [],
});
const password = "Browser-test-password-42";
let email: string;
let token: string;
let invitationId: string;
let ip: string;
test.beforeEach(async ({ page }) => {
  email = `e2e-${randomUUID()}@example.invalid`;
  ip = `198.18.${randomBytes(1)[0]}.${randomBytes(1)[0]}`;
  token = randomBytes(32).toString("base64url");
  const invitation = await db.invitation.create({
    data: {
      email,
      role: "EMPLOYEE",
      tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 600_000),
    },
  });
  invitationId = invitation.id;
  await page.setExtraHTTPHeaders({ "x-real-ip": ip });
});
test.afterEach(async () => {
  if (!email || !invitationId || !ip) return;
  const users = await db.user.findMany({
    where: { email },
    select: { id: true },
  });
  const ids = users.map((user) => user.id);
  await db.auditLog.deleteMany({
    where: { OR: [{ userId: { in: ids } }, { entityId: invitationId }] },
  });
  const createdInvitations = await db.invitation.findMany({
    where: { invitedById: { in: ids } },
    select: { id: true },
  });
  await cleanupBrowserNotifications(db, ids, [
    invitationId,
    ...createdInvitations.map((i) => i.id),
  ]);
  await db.auditLog.deleteMany({
    where: { entityId: { in: createdInvitations.map((i) => i.id) } },
  });
  await db.invitation.deleteMany({
    where: { id: { in: createdInvitations.map((i) => i.id) } },
  });
  await db.session.deleteMany({ where: { userId: { in: ids } } });
  await db.account.deleteMany({ where: { userId: { in: ids } } });
  await db.invitation.deleteMany({ where: { id: invitationId } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.rateLimit.deleteMany({
    where: {
      OR: [
        ...ids.map((id) => ({
          key: {
            startsWith: `mfa:${createHash("sha256").update(id).digest("hex")}:`,
          },
        })),
        { key: { startsWith: `${ip}|` } },
        { key: createHash("sha256").update(email).digest("hex") },
        {
          key: `invitation-prepare:${createHash("sha256").update(ip).digest("hex")}`,
        },
      ],
    },
  });
});
test.afterAll(async () => {
  await db.$disconnect();
});
test("invitation, login, security and logout work without overflow", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.name));
  const response = await page.goto(`/invitation/${token}`);
  expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(
    page.getByRole("heading", { name: "Bienvenue dans l’équipe." }),
  ).toBeVisible();
  await page.getByLabel("Votre nom").fill("Camille Démo");
  await page.getByLabel("Choisissez un mot de passe").fill(password);
  await page.getByRole("button", { name: "Activer mon accès" }).click();
  await expect(page).toHaveURL(/\/login\?registered=1$/);
  await page.screenshot({
    path: info.outputPath(`login-${info.project.name}.png`),
    fullPage: true,
  });
  await page.getByLabel("Adresse email").fill(email);
  await page.getByLabel("Mot de passe", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  await expect(page).toHaveURL(/\/my-space$/);
  await page.goto("/profile/security");
  await expect(
    page.getByRole("heading", { name: "Méthodes de connexion" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Délier" })).toBeDisabled();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath(`security-${info.project.name}.png`),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Menu utilisateur" }).click();
  await page.getByRole("menuitem", { name: "Déconnexion" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/profile/security");
  await expect(page).toHaveURL(/\/login$/);
  expect(errors).toEqual([]);
});
test("admin invitation form is protected by role and queues invitations without SMTP", async ({
  page,
}, info) => {
  const user = await db.user.create({
    data: { email, name: "Admin Démo", emailVerified: true, role: "ADMIN" },
  });
  await db.account.create({
    data: {
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: await hashPassword(password),
    },
  });
  await page.goto("/login");
  await page.getByLabel("Adresse email").fill(email);
  await page.getByLabel("Mot de passe", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  await expect(page).toHaveURL(/\/mfa\/setup/);
  const enrollment = await page.request.post("/api/mfa/totp/enroll", {
    data: {},
    headers: {
      origin: process.env.HARNOIS_E2E_ORIGIN ?? "http://localhost:3041",
    },
  });
  expect(enrollment.ok()).toBe(true);
  const { secret } = await enrollment.json();
  const confirmation = await page.request.post("/api/mfa/totp/confirm", {
    data: { code: await generate({ secret }) },
    headers: {
      origin: process.env.HARNOIS_E2E_ORIGIN ?? "http://localhost:3041",
    },
  });
  expect(confirmation.ok()).toBe(true);
  const { recoveryCodes } = await confirmation.json();
  await page.goto("/profile/security");
  await expect(page).toHaveURL(/\/profile\/security$/);
  if (info.project.name === "mobile")
    await page.getByRole("button", { name: "Plus", exact: true }).click();
  await page
    .getByRole("link", { name: "Administration", exact: true })
    .filter({ visible: true })
    .click();
  await page
    .getByRole("navigation", { name: "Administration", exact: true })
    .getByRole("link", { name: "Invitations", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Inviter une personne" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath(`invitations-${info.project.name}.png`),
    fullPage: true,
  });
  await page.getByLabel("Adresse email").fill(`invited-${email}`);
  await page.getByRole("button", { name: "Créer l’invitation" }).click();
  await expect(
    page.getByText(
      "Invitation créée ; envoi programmé. Le lien est valable 7 jours.",
    ),
  ).toBeVisible();
  await db.session.updateMany({
    where: { userId: user.id },
    data: { mfaVerifiedAt: null, mfaMethod: null },
  });
  await page.getByLabel("Adresse email").fill(`invited-${email}`);
  await page.getByRole("button", { name: "Créer l’invitation" }).click();
  await expect(
    page.getByText(
      "Terminez votre double authentification avant de continuer.",
    ),
  ).toBeVisible();
  expect(
    (
      await page.request.post("/api/mfa/recovery/verify", {
        data: { code: recoveryCodes[0] },
        headers: {
          origin: process.env.HARNOIS_E2E_ORIGIN ?? "http://localhost:3041",
        },
      })
    ).ok(),
  ).toBe(true);
  await db.user.update({ where: { id: user.id }, data: { role: "EMPLOYEE" } });
  await page.getByLabel("Adresse email").fill(`invited-${email}`);
  await page.getByRole("button", { name: "Créer l’invitation" }).click();
  await expect(
    page.getByText("Vous n’avez pas les droits nécessaires."),
  ).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/forbidden$/);
});
test("public recovery pages work and invalid invitations remain neutral", async ({
  page,
}) => {
  for (const route of [
    "/forgot-password",
    "/verify-email",
    "/reset-password",
    "/invitation/invalid",
  ]) {
    await page.goto(route);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(page.locator("h1")).toBeVisible();
  }
  await expect(
    page.getByText("Demandez une nouvelle invitation à votre administrateur."),
  ).toBeVisible();
});
