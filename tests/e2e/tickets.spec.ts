import { verifyBrowserFixtureSession } from "../fixtures/browser-session";
import { randomUUID, createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { test, expect, type Page } from "../fixtures/browser-security";
import { hashPassword } from "better-auth/crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type UserRole } from "../../src/generated/prisma/client";
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  log: [],
});
const origin = process.env.HARNOIS_E2E_ORIGIN ?? "http://localhost:3041",
  password = "Ticket-browser-password-42";
const users = new Map<string, { id: string; email: string }>();
let employeeId: string,
  otherId: string,
  equipmentId: string,
  categoryId: string,
  batch: string,
  ip: string,
  hashed: string;
const pdf = readFileSync("docs/examples/equipment-handover.pdf");
test.use({ actionTimeout: 15000 });
test.beforeAll(async () => {
  hashed = await hashPassword(password);
});
test.beforeEach(async ({ page }) => {
  batch = "p09-" + randomUUID();
  ip =
    "198.25." +
    Math.floor(Math.random() * 200) +
    "." +
    (1 + Math.floor(Math.random() * 200));
  await page.setExtraHTTPHeaders({ "x-real-ip": ip });
  await page.addInitScript(() => localStorage.setItem("theme", "light"));
  const employee = async (name: string) =>
    (
      await db.employee.create({
        data: {
          firstName: name,
          lastName: "Fictif",
          email: randomUUID() + "@example.invalid",
          searchText: name.toLowerCase() + " fictif",
          status: "ACTIVE",
        },
      })
    ).id;
  employeeId = await employee("Camille");
  otherId = await employee("Alex");
  categoryId = (await db.category.create({ data: { name: batch } })).id;
  equipmentId = (
    await db.equipment.create({
      data: {
        categoryId,
        name: "Portable de démonstration",
        assetTag: "DEMO-" + batch.slice(-8),
        searchText: "portable demonstration",
        status: "ASSIGNED",
      },
    })
  ).id;
  await db.equipmentAssignment.create({ data: { employeeId, equipmentId } });
  mkdirSync("docs/screenshots/phase09", { recursive: true });
});
async function signIn(page: Page, role: UserRole, other = false) {
  await page.context().clearCookies();
  const key = role + (other ? "other" : "");
  let user = users.get(key);
  if (!user) {
    user = await db.user.create({
      data: {
        name: role === "EMPLOYEE" ? "Camille Fictif" : "Équipe IT · démo",
        email: key.toLowerCase() + "@" + batch + ".invalid",
        role,
        emailVerified: true,
        ...(role === "EMPLOYEE"
          ? { employeeId: other ? otherId : employeeId }
          : {}),
      },
    });
    users.set(key, user);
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
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.screenshot({
    path: `docs/screenshots/phase09/${name}-${project}.png`,
    fullPage: true,
  });
}
const fields = {
  title: "Écran externe sans signal",
  description: "Le second écran reste noir.\nLe câble a été vérifié.",
  type: "INCIDENT",
  priority: "HIGH",
};
test("ticket lifecycle, private files and application integrations", async ({
  page,
}, info) => {
  test.skip(
    process.env.HARNOIS_E2E_IP_MODE === "none",
    "Separate fallback deployment check",
  );
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await signIn(page, "EMPLOYEE");
  await page.goto("/my-space");
  await page.getByRole("link", { name: "Nouveau ticket" }).click();
  await page.getByLabel("Titre", { exact: true }).fill(fields.title);
  await page
    .getByLabel("Description", { exact: true })
    .fill(fields.description);
  await page.getByRole("combobox", { name: /^Priorité/ }).selectOption("HIGH");
  await page.getByLabel("Équipement concerné").selectOption(equipmentId);
  await page.getByLabel("Pièces jointes", { exact: true }).setInputFiles({
    name: "diagnostic-public.pdf",
    mimeType: "application/pdf",
    buffer: pdf,
  });
  await shot(page, "creation-employee", info.project.name);
  await page
    .getByRole("button", { name: "Créer le ticket", exact: true })
    .click();
  await expect(page).toHaveURL(/\/tickets\/c[a-z0-9]+$/);
  const id = page.url().split("/").at(-1)!;
  await expect(
    page.getByText("diagnostic-public.pdf", { exact: true }),
  ).toBeVisible();
  await signIn(page, "TECHNICIAN");
  await page.goto("/tickets/" + id);
  await page
    .getByRole("button", { name: "Prendre en charge", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Remettre dans la file" }),
  ).toBeVisible();
  await page
    .getByLabel("Note interne — visible uniquement de l’équipe IT")
    .check();
  await page
    .getByLabel("Commentaire", { exact: true })
    .fill("Diagnostic réservé : adaptateur à remplacer.");
  await page
    .getByLabel("Fichiers du commentaire", { exact: true })
    .setInputFiles({
      name: "diagnostic-interne.pdf",
      mimeType: "application/pdf",
      buffer: pdf,
    });
  await page.getByRole("button", { name: "Publier le commentaire" }).click();
  await expect(
    page.getByText("diagnostic-interne.pdf", { exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Commentaire public de suivi")
    .fill("Pouvez-vous tester un autre câble ?");
  await page
    .getByRole("button", { name: "Mettre en attente", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Reprendre", exact: true }),
  ).toBeVisible();
  await shot(page, "detail-it", info.project.name);
  const internal = await db.attachment.findFirstOrThrow({
    where: { ticketComment: { ticketId: id, isInternal: true } },
  });
  expect((await page.request.get("/api/attachments/" + internal.id)).ok()).toBe(
    true,
  );
  await db.ticket.update({
    where: { id },
    data: { dueAt: new Date(Date.now() - 3600000) },
  });
  await page.goto("/tickets?overdue=true&priority=HIGH");
  await expect(
    page.getByRole("link", { name: new RegExp(fields.title) }),
  ).toBeVisible();
  await shot(page, "liste-it", info.project.name);
  await page.goto("/dashboard");
  await expect(
    page.getByRole("region", { name: "Indicateurs des tickets" }),
  ).toContainText("Tickets en retard");
  await shot(page, "dashboard", info.project.name);
  await page.goto("/employees/" + employeeId + "?tab=tickets");
  await expect(
    page.getByRole("link", { name: new RegExp(fields.title) }),
  ).toBeVisible();
  await page.goto("/equipment/" + equipmentId + "?tab=tickets");
  await expect(
    page.getByRole("link", { name: new RegExp(fields.title) }),
  ).toBeVisible();
  await signIn(page, "EMPLOYEE");
  await page.goto("/tickets/" + id);
  await expect(
    page.getByText("Pouvez-vous tester un autre câble ?", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Diagnostic réservé : adaptateur à remplacer.", {
      exact: true,
    }),
  ).toHaveCount(0);
  const html = await (await page.request.get("/tickets/" + id)).text();
  expect(html).not.toContain(internal.id);
  expect(html).not.toContain(internal.fileName);
  expect(html).not.toContain("Diagnostic réservé");
  expect(
    (await page.request.get("/api/attachments/" + internal.id)).status(),
  ).toBe(404);
  expect(
    (await page.request.head("/api/attachments/" + internal.id)).status(),
  ).toBe(404);
  await shot(page, "detail-demandeur", info.project.name);
  await page
    .getByLabel("Commentaire", { exact: true })
    .fill("Le problème persiste.\n<script>window.ticketInjected=true</script>");
  await page.getByRole("button", { name: "Publier le commentaire" }).click();
  await expect(page.getByText(/Le problème persiste\./)).toBeVisible();
  expect(
    await page.evaluate(() => Reflect.get(window, "ticketInjected")),
  ).toBeUndefined();
  expect((await db.ticket.findUniqueOrThrow({ where: { id } })).status).toBe(
    "IN_PROGRESS",
  );
  await signIn(page, "TECHNICIAN");
  await page.goto("/tickets/" + id);
  await page
    .getByLabel("Commentaire public de suivi")
    .fill("Adaptateur remplacé, affichage rétabli.");
  await page.getByRole("button", { name: "Proposer une résolution" }).click();
  await expect(
    page.getByRole("button", { name: "Confirmer la résolution" }),
  ).toBeVisible();
  await signIn(page, "EMPLOYEE");
  await page.goto("/tickets/" + id);
  await page.getByRole("button", { name: "Confirmer la résolution" }).click();
  await expect(
    page.getByText("Ce ticket est fermé. Seule l’équipe IT peut le rouvrir.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Publier le commentaire" }),
  ).toHaveCount(0);
  expect(errors).toEqual([]);
});
test("ticket HTTP boundaries reject spoofing, missing MFA, cross-origin and oversized bodies", async ({
  page,
}) => {
  test.skip(
    process.env.HARNOIS_E2E_IP_MODE === "none",
    "Separate fallback deployment check",
  );
  await signIn(page, "EMPLOYEE");
  const post = (data: unknown, from = origin) =>
    page.request.post("/api/tickets", { data, headers: { origin: from } });
  expect((await post({ ...fields, requesterId: otherId })).status()).toBe(403);
  expect((await post(fields, "https://untrusted.invalid")).status()).toBe(403);
  expect(
    (await post({ ...fields, description: "x".repeat(70000) })).status(),
  ).toBe(400);
  const response = await post(fields);
  expect(response.ok()).toBe(true);
  const { id } = await response.json();
  await signIn(page, "EMPLOYEE", true);
  expect((await page.request.get("/api/tickets/" + id)).status()).toBe(404);
  expect(
    (
      await page.request.post(`/api/tickets/${id}/comments`, {
        data: { body: "Refus" },
        headers: { origin },
      })
    ).status(),
  ).toBe(404);
  const admin = await signIn(page, "ADMIN");
  await db.session.updateMany({
    where: { userId: admin.id },
    data: { mfaVerifiedAt: null },
  });
  expect((await page.request.get("/api/tickets")).status()).toBe(403);
  await page.context().clearCookies();
  expect((await page.request.get("/api/tickets")).status()).toBe(401);
});
test("none mode warns administrators on dashboard and administration only", async ({
  page,
}, info) => {
  test.skip(
    process.env.HARNOIS_E2E_IP_MODE !== "none",
    "Requires the none-mode deployment",
  );
  await signIn(page, "ADMIN");
  await page.goto("/dashboard");
  const warning =
    "Adresse IP des visiteurs non configurée : la limitation de débit est globale. Voir docs/SELF-HOSTING.md.";
  await expect(page.getByText(warning, { exact: true })).toBeVisible();
  await shot(page, "bandeau-none", info.project.name);
  await page.goto("/admin/users");
  await expect(page.getByText(warning, { exact: true })).toBeVisible();
  await signIn(page, "TECHNICIAN");
  await page.goto("/dashboard");
  await expect(page.getByText(warning, { exact: true })).toHaveCount(0);
  const started = Date.now();
  let lastEmail = "";
  for (let i = 0; i < 50; i++) {
    const user = await db.user.create({
      data: {
        name: "Compte fictif",
        email: `traffic-${i}@${batch}.invalid`,
        role: "EMPLOYEE",
        emailVerified: true,
      },
    });
    users.set("traffic-" + i, user);
    await db.account.create({
      data: {
        userId: user.id,
        accountId: user.id,
        providerId: "credential",
        password: hashed,
      },
    });
    expect(
      (
        await page.request.post("/api/auth/sign-in/email", {
          data: { email: user.email, password },
          headers: { origin, "x-real-ip": `192.0.2.${i + 1}` },
        })
      ).status(),
    ).toBe(200);
    lastEmail = user.email;
  }
  expect(Date.now() - started).toBeLessThan(60000);
  for (let i = 0; i < 11; i++)
    expect(
      (
        await page.request.post("/api/auth/sign-in/email", {
          data: { email: lastEmail, password: "incorrect-password" },
          headers: { origin, "x-real-ip": `198.51.100.${i + 1}` },
        })
      ).status(),
    ).toBe(401);
  expect(
    (
      await page.request.post("/api/auth/sign-in/email", {
        data: { email: lastEmail, password },
        headers: { origin },
      })
    ).status(),
  ).toBe(401);
});
test.afterEach(async ({ page }) => {
  await page.goto("about:blank");
  const ticketIds = (
    await db.ticket.findMany({
      where: { requesterId: { in: [employeeId, otherId] } },
      select: { id: true },
    })
  ).map((t) => t.id);
  const files = await db.attachment.findMany({
    where: {
      OR: [
        { ticketId: { in: ticketIds } },
        { ticketComment: { ticketId: { in: ticketIds } } },
      ],
    },
    select: { id: true, storageKey: true },
  });
  if (files.length) {
    // Test-owned objects only; credentials remain inside the private application container.
    const script = `import {S3Client,DeleteObjectCommand} from '@aws-sdk/client-s3';
      const client=new S3Client({endpoint:process.env.S3_ENDPOINT,region:process.env.S3_REGION,forcePathStyle:true,credentials:{accessKeyId:process.env.S3_ACCESS_KEY,secretAccessKey:process.env.S3_SECRET_KEY}});
      for(const Key of ${JSON.stringify(files.map((f) => f.storageKey))}) await client.send(new DeleteObjectCommand({Bucket:process.env.S3_BUCKET,Key}));`;
    execFileSync(
      "docker",
      [
        "exec",
        "-i",
        process.env.HARNOIS_E2E_CONTAINER ?? "harnois-e2e-app-1",
        "node",
        "--input-type=module",
      ],
      { input: script, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
    );
  }
  await db.attachment.deleteMany({
    where: { id: { in: files.map((f) => f.id) } },
  });
  await db.ticketEvent.deleteMany({ where: { ticketId: { in: ticketIds } } });
  await db.ticketComment.deleteMany({ where: { ticketId: { in: ticketIds } } });
  await db.ticket.deleteMany({ where: { id: { in: ticketIds } } });
  await db.auditLog.deleteMany({
    where: { userId: { in: [...users.values()].map((u) => u.id) } },
  });
  await db.equipmentAssignment.deleteMany({ where: { equipmentId } });
  await db.equipment.delete({ where: { id: equipmentId } });
  await db.category.delete({ where: { id: categoryId } });
  await db.user.deleteMany({
    where: { id: { in: [...users.values()].map((u) => u.id) } },
  });
  await db.employee.deleteMany({
    where: { id: { in: [employeeId, otherId] } },
  });
  await db.rateLimit.deleteMany({
    where: {
      OR: [
        { key: { startsWith: ip + "|" } },
        {
          key: {
            in: [...users.values()].map((u) =>
              createHash("sha256").update(u.email).digest("hex"),
            ),
          },
        },
      ],
    },
  });
  users.clear();
});
test.afterAll(async () => {
  await db.$disconnect();
});
