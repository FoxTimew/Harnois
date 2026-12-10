import { randomUUID, createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { hashPassword } from "better-auth/crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type UserRole } from "../../src/generated/prisma/client";
import { test, expect, type Page } from "../fixtures/browser-security";
import { verifyBrowserFixtureSession } from "../fixtures/browser-session";
import type {
  PrivacyProjection,
  PrivacyReview,
} from "../../src/lib/privacy-validation";
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  log: [],
});
const origin = process.env.HARNOIS_E2E_ORIGIN ?? "http://localhost:3041";
const password = "Privacy-browser-fixture-42";
let employeeId: string,
  ticketId: string,
  commentId: string,
  batch: string,
  hashed: string;
const identities: { id: string; email: string; role: UserRole }[] = [];
test.beforeAll(async () => {
  hashed = await hashPassword(password);
  mkdirSync("docs/screenshots/phase12-05", { recursive: true });
  mkdirSync("docs/examples/phase12-05", { recursive: true });
});
test.beforeEach(async () => {
  batch = randomUUID();
  employeeId = (
    await db.employee.create({
      data: {
        firstName: "Camille",
        lastName: "Exemple (fictif)",
        email: `${batch}@example.invalid`,
        searchText: "camille exemple fictif",
        status: "LEFT",
        endDate: new Date("2023-01-15"),
      },
    })
  ).id;
  ticketId = (
    await db.ticket.create({
      data: {
        requesterId: employeeId,
        title: "Restitution du portable de démonstration",
        description: "Le matériel a été restitué au service informatique.",
        searchText: "restitution portable",
        cycleStartedAt: new Date(),
      },
    })
  ).id;
  commentId = (
    await db.ticketComment.create({
      data: {
        ticketId,
        isInternal: true,
        body: "Restitution confirmée. Tiers fictif à retirer de la copie.",
      },
    })
  ).id;
});
async function login(page: Page, role: UserRole) {
  await page.context().clearCookies();
  const user = await db.user.create({
    data: {
      name:
        role === "ADMIN" ? "Alex · administration fictive" : "Personne fictive",
      email: `${role.toLowerCase()}-${randomUUID()}@example.invalid`,
      role,
      emailVerified: true,
    },
  });
  identities.push(user);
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
  const response = await page.request.post("/api/auth/sign-in/email", {
    headers: { origin },
    data: { email: user.email, password },
  });
  expect(response.ok()).toBe(true);
  if (role !== "EMPLOYEE") await verifyBrowserFixtureSession(db, user.id);
  return user;
}
async function screenshot(page: Page, name: string, project: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.screenshot({
    path: `docs/screenshots/phase12-05/${name}-${project}.png`,
    fullPage: true,
  });
}
test.afterEach(async () => {
  const ids = identities.map((u) => u.id);
  const files = await db.attachment.findMany({
    where: { OR: [{ ticketId }, { ticketCommentId: commentId }] },
    select: { storageKey: true },
  });
  for (const f of files)
    await db.storageCleanup.upsert({
      where: { storageKey: f.storageKey },
      create: { storageKey: f.storageKey, notBefore: new Date(0) },
      update: { notBefore: new Date(0) },
    });
  await db.attachment.deleteMany({
    where: { OR: [{ ticketId }, { ticketCommentId: commentId }] },
  });
  await db.ticketEvent.deleteMany({ where: { ticketId } });
  await db.ticketComment.deleteMany({ where: { ticketId } });
  await db.ticket.deleteMany({ where: { id: ticketId } });
  await db.retentionHold.deleteMany({
    where: { OR: [{ employeeId }, { decidedById: { in: ids } }] },
  });
  await db.auditLog.deleteMany({
    where: { OR: [{ userId: { in: ids } }, { entityId: employeeId }] },
  });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.rateLimit.deleteMany({
    where: {
      key: {
        in: identities.map((u) =>
          createHash("sha256").update(u.email).digest("hex"),
        ),
      },
    },
  });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.employee.deleteMany({ where: { id: employeeId } });
  identities.length = 0;
});
test.afterAll(async () => db.$disconnect());

test("privacy: ADMIN reviews internal text, downloads JSON/PDF and an authorized real attachment", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  const admin = await login(page, "ADMIN");
  await page.addInitScript(() => localStorage.setItem("theme", "light"));
  const pdfBytes = readFileSync("docs/examples/equipment-handover.pdf");
  const upload = await page.request.post(
    `/api/attachments/upload/ticket/${ticketId}`,
    {
      headers: {
        origin,
        "Content-Type": "application/octet-stream",
        "X-File-Name": "attestation-fictive.pdf",
      },
      data: pdfBytes,
    },
  );
  expect(upload.status()).toBe(201);
  await page.goto(`/employees/${employeeId}/privacy`);
  await page.getByRole("button", { name: "Préparer l’export" }).click();
  await expect(
    page.getByRole("heading", { name: "Revue des textes et fichiers" }),
  ).toBeVisible();
  for (const select of await page.getByLabel(/^Décision /).all())
    await select.selectOption("include");
  const internal = page
    .locator("fieldset")
    .filter({ hasText: "Tiers fictif à retirer" });
  await internal.getByLabel(/^Décision /).selectOption("replace");
  await internal.getByLabel("Texte à remettre").fill("Restitution confirmée.");
  await internal.getByLabel("Motif").selectOption("third-party");
  await page.getByRole("checkbox").check();
  await screenshot(page, "export-review", info.project.name);
  for (const format of ["JSON", "PDF"] as const) {
    const pending = page.waitForEvent("download");
    await page
      .getByRole("button", { name: `Télécharger le ${format}` })
      .click();
    const download = await pending;
    await download.saveAs(
      `docs/examples/phase12-05/export-${info.project.name}.${format.toLowerCase()}`,
    );
    if (format === "JSON") {
      const content = readFileSync(
        `docs/examples/phase12-05/export-${info.project.name}.json`,
        "utf8",
      );
      expect(content).toContain("Restitution confirmée.");
      expect(content).not.toContain("Tiers fictif à retirer");
    }
  }
  const copy = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Copie :/ }).click();
  const download = await copy;
  expect(download.suggestedFilename()).toBe("piece-jointe.pdf");
  const file = await download.path();
  expect(createHash("sha256").update(readFileSync(file!)).digest("hex")).toBe(
    createHash("sha256").update(pdfBytes).digest("hex"),
  );
  const previewResponse = await page.request.post(
    "/api/privacy/export/preview",
    { headers: { origin }, data: { employeeId } },
  );
  expect(previewResponse.status()).toBe(200);
  const p = (await previewResponse.json()) as PrivacyProjection & {
    proof: string;
  };
  const input: PrivacyReview = {
    employeeId,
    proof: p.proof,
    confirmed: true,
    reviews: p.reviewItems.map((i) => ({ key: i.key, decision: "include" })),
  };
  const json = await page.request.post("/api/privacy/export/download", {
    headers: { origin },
    data: { ...input, format: "json" },
  });
  expect(json.headers()["cache-control"]).toContain("no-store");
  const attachmentId = p.sections.find((s) => s.key === "files")!.records[0].id;
  const attachment = await page.request.post("/api/privacy/export/download", {
    headers: { origin },
    data: { ...input, format: "attachment", attachmentId },
  });
  expect(attachment.status()).toBe(200);
  expect(attachment.headers()["content-type"]).toBe("application/pdf");
  expect(attachment.headers()["cache-control"]).toContain("no-store");
  writeFileSync(
    `docs/examples/phase12-05/headers-${info.project.name}.json`,
    JSON.stringify(
      { json: json.headers(), attachment: attachment.headers() },
      null,
      2,
    ),
  );
  await db.session.updateMany({
    where: { userId: admin.id },
    data: { mfaVerifiedAt: new Date(Date.now() - 11 * 60000) },
  });
  const refused = await page.request.post("/api/privacy/export/download", {
    headers: { origin },
    data: { ...input, format: "json" },
  });
  expect(refused.status()).toBe(403);
  expect((await refused.json()).code).toBe("REAUTHENTICATION_REQUIRED");
});

test("privacy: notice, annual archive review and explicit preservation decision", async ({
  page,
}, info) => {
  await login(page, "ADMIN");
  await page.goto("/privacy");
  await expect(
    page.getByRole("alert").filter({ hasText: "Notice à configurer" }),
  ).toBeVisible();
  await screenshot(page, "notice", info.project.name);
  await page.goto("/admin/privacy");
  await expect(
    page.getByText("À examiner", { exact: false }).first(),
  ).toBeVisible();
  await page.getByLabel("Employé (page courante)").selectOption(employeeId);
  await page
    .getByRole("textbox", {
      name: "Justification (sans détail personnel inutile)",
      exact: true,
    })
    .fill(
      "Conservation nécessaire pour le contrôle annuel du matériel fictif.",
    );
  await page
    .getByLabel("Prochain examen", { exact: false })
    .fill(new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10));
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Enregistrer la décision" }).click();
  await expect(page.getByText("Revue à jour", { exact: false })).toBeVisible();
  await screenshot(page, "retention", info.project.name);
});

for (const role of ["IT_MANAGER", "TECHNICIAN", "EMPLOYEE"] as const)
  test(`privacy: ${role} reads the notice but cannot export or administer retention`, async ({
    page,
  }) => {
    await login(page, role);
    await page.goto("/privacy");
    await expect(
      page.getByRole("heading", { name: "Données personnelles", exact: true }),
    ).toBeVisible();
    for (const endpoint of ["export/preview", "export/download", "retention"]) {
      const response = await page.request.post(`/api/privacy/${endpoint}`, {
        headers: { origin },
        data: { employeeId },
      });
      expect(response.status()).toBe(403);
    }
    await page.goto(`/employees/${employeeId}/privacy`);
    await expect(page).toHaveURL(/\/forbidden$/);
  });
test("privacy: anonymous and forged origin requests are refused", async ({
  page,
}) => {
  const response = await page.request.post("/api/privacy/export/preview", {
    headers: { origin },
    data: { employeeId },
  });
  expect(response.status()).toBe(401);
  await login(page, "ADMIN");
  const forged = await page.request.post("/api/privacy/export/preview", {
    headers: { origin: "https://untrusted.invalid" },
    data: { employeeId },
  });
  expect(forged.status()).toBe(403);
});
