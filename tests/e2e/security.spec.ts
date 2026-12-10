import { test, expect } from "../fixtures/browser-security";
import { randomUUID, createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { hashPassword } from "better-auth/crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";
import { verifyBrowserFixtureSession } from "../fixtures/browser-session";
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  log: [],
});
const origin = process.env.HARNOIS_E2E_ORIGIN ?? "http://localhost:3041";
test.afterAll(async () => {
  await db.$disconnect();
});

test("security: every page, response policies, nonce renewal, camera documents and theme", async ({
  page,
  context,
}, info) => {
  test.setTimeout(240000);
  const batch = randomUUID(),
    id = (name: string) => `${batch}-${name}`;
  const password = "Security-fixture-password-42",
    email = `${batch}@example.invalid`,
    ip = "198.19.250.12";
  const attachmentIds: string[] = [];
  const token = Buffer.from(randomUUID().replaceAll("-", "")).toString(
    "base64url",
  );
  const headers: Record<string, unknown> = {},
    visited: { route: string; finalPath: string; status: number }[] = [];
  try {
    await db.organization.create({
      data: { id: id("org"), name: `Organisation fictive ${batch}` },
    });
    await db.employee.create({
      data: {
        id: id("employee"),
        firstName: "Camille",
        lastName: "Fictive",
        email,
        searchText: "camille fictive",
        organizationId: id("org"),
        status: "ACTIVE",
      },
    });
    await db.user.create({
      data: {
        id: id("user"),
        email,
        name: "Camille Fictive",
        role: "ADMIN",
        emailVerified: true,
        employeeId: id("employee"),
      },
    });
    await db.account.create({
      data: {
        userId: id("user"),
        accountId: id("user"),
        providerId: "credential",
        password: await hashPassword(password),
      },
    });
    await db.totpFactor.create({
      data: {
        userId: id("user"),
        secretEncrypted: "fixture-not-decrypted",
        confirmedAt: new Date(),
      },
    });
    await db.supplier.create({
      data: {
        id: id("supplier"),
        name: `Fournisseur fictif ${batch}`,
        searchText: "fournisseur fictif",
      },
    });
    await db.category.create({
      data: { id: id("category"), name: `Catégorie fictive ${batch}` },
    });
    await db.equipment.create({
      data: {
        id: id("equipment"),
        name: "Ordinateur fictif",
        assetTag: `SEC-${batch}`,
        categoryId: id("category"),
        searchText: "ordinateur fictif",
        status: "ASSIGNED",
      },
    });
    await db.equipmentAssignment.create({
      data: {
        id: id("assignment"),
        equipmentId: id("equipment"),
        employeeId: id("employee"),
      },
    });
    await db.software.create({
      data: {
        id: id("software"),
        name: `Logiciel fictif ${batch}`,
        searchText: "logiciel fictif",
      },
    });
    await db.softwarePlan.create({
      data: { id: id("plan"), softwareId: id("software"), name: "Standard" },
    });
    await db.subscription.create({
      data: {
        id: id("subscription"),
        planId: id("plan"),
        startDate: new Date("2026-01-01"),
        unitPrice: "10",
        seats: 2,
      },
    });
    await db.license.create({
      data: {
        id: id("license"),
        subscriptionId: id("subscription"),
        employeeId: id("employee"),
      },
    });
    await db.softwareAccount.create({
      data: {
        id: id("account"),
        softwareId: id("software"),
        identifier: "compte-fictif",
        searchText: "compte fictif",
      },
    });
    await db.invoice.create({
      data: {
        id: id("invoice"),
        supplierId: id("supplier"),
        number: "FACTURE-FICTIVE",
        searchText: "facture fictive",
        issueDate: new Date(),
        amountExclTax: "10",
        amountInclTax: "12",
        taxAmount: "2",
      },
    });
    await db.ticket.create({
      data: {
        id: id("ticket"),
        title: "Ticket fictif",
        searchText: "ticket fictif",
        description: "Dossier de test",
        requesterId: id("employee"),
        cycleStartedAt: new Date(),
      },
    });
    await db.checklistTemplate.create({
      data: {
        id: id("template"),
        name: `Modèle fictif ${batch}`,
        type: "OTHER",
      },
    });
    await db.checklist.create({
      data: {
        id: id("checklist"),
        title: "Checklist fictive",
        type: "OTHER",
        employeeId: id("employee"),
        templateId: id("template"),
      },
    });
    await db.auditLog.create({
      data: {
        id: id("audit"),
        userId: id("user"),
        action: "LOGIN_SUCCEEDED",
        entityType: "User",
        entityId: id("user"),
      },
    });
    await db.invitation.create({
      data: {
        id: id("invitation"),
        email: `invite-${email}`,
        role: "EMPLOYEE",
        tokenHash: createHash("sha256").update(token).digest("hex"),
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    await page.setExtraHTTPHeaders({ "x-real-ip": ip });
    const publicPaths = [
      "/",
      "/login",
      "/forgot-password",
      "/reset-password",
      "/verify-email",
      `/invitation/${token}`,
    ];
    for (const route of publicPaths) {
      const r = await page.goto(route);
      expect(r!.status()).toBe(200);
      visited.push({
        route: route.startsWith("/invitation/") ? "/invitation/[token]" : route,
        finalPath: new URL(page.url()).pathname.replace(token, "[token]"),
        status: r!.status(),
      });
    }
    const login = await page.request.post("/api/auth/sign-in/email", {
      data: { email, password },
      headers: { origin, "x-real-ip": ip },
    });
    expect(login.status()).toBe(200);
    await verifyBrowserFixtureSession(db, id("user"));
    const routes: string[] = [];
    function walk(dir: string, parts: string[]) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory())
          walk(
            join(dir, entry.name),
            entry.name.startsWith("(") ? parts : [...parts, entry.name],
          );
        else if (entry.name === "page.tsx") routes.push("/" + parts.join("/"));
      }
    }
    walk("src/app/(app)", []);
    function concrete(route: string) {
      const pairs = [
        ["/admin/users/[id]", "user"],
        ["/admin/audit/[id]", "audit"],
        ["/checklists/templates/[id]", "template"],
        ["/checklists/[id]", "checklist"],
        ["/employees/[id]", "employee"],
        ["/equipment/[id]", "equipment"],
        ["/software/[id]", "software"],
        ["/subscriptions/[id]", "subscription"],
        ["/licenses/[id]", "license"],
        ["/accounts/[id]", "account"],
        ["/invoices/[id]", "invoice"],
        ["/tickets/[id]", "ticket"],
      ];
      for (const [prefix, name] of pairs)
        route = route.replace(prefix, prefix.replace("[id]", id(name)));
      return route
        .replace("[planId]", id("plan"))
        .replace("[kind]", "organizations");
    }
    for (const route of routes) {
      const response = await page.goto(concrete(route));
      expect(response!.status(), route).toBe(200);
      await expect(page.locator("main")).toBeVisible();
      visited.push({
        route,
        finalPath: new URL(page.url()).pathname.replaceAll(batch, "fixture"),
        status: response!.status(),
      });
    }
    const first = await page.goto("/dashboard");
    headers.page = await first!.allHeaders();
    const nonce = (await first!.allHeaders())["content-security-policy"].match(
      /'nonce-([^']+)'/,
    )![1];
    expect(
      await page
        .locator("script[nonce]")
        .evaluateAll((scripts) =>
          scripts.every((s) => (s as HTMLScriptElement).nonce.length > 10),
        ),
    ).toBe(true);
    const forged = await page.request.get("/dashboard", {
      headers: {
        "x-nonce": "attacker",
        "content-security-policy": "default-src *",
      },
    });
    expect(forged.headers()["content-security-policy"]).not.toContain(
      "attacker",
    );
    expect(forged.headers()["content-security-policy"]).not.toContain(
      `'nonce-${nonce}'`,
    );
    headers.api = (await page.request.get("/api/assignments")).headers();
    for (const [kind, parent, bytes, name] of [
      [
        "invoice",
        id("invoice"),
        readFileSync("docs/examples/equipment-handover.pdf"),
        "facture-fictive.pdf",
      ],
      [
        "equipment",
        id("equipment"),
        readFileSync("tests/fixtures/files/laptop-gps.jpg"),
        "photo-fictive.jpg",
      ],
    ] as const) {
      const uploaded = await page.request.post(
        `/api/attachments/upload/${kind}/${parent}`,
        {
          data: bytes,
          headers: {
            origin,
            "Content-Type": "application/octet-stream",
            "X-File-Name": encodeURIComponent(name),
          },
        },
      );
      expect(uploaded.status()).toBe(201);
      const file = (await uploaded.json()) as { id: string };
      attachmentIds.push(file.id);
      const download = await page.request.get(`/api/attachments/${file.id}`);
      expect(download.status()).toBe(200);
      headers[kind === "invoice" ? "pdf" : "image"] = download.headers();
    }
    await page.goto("/equipment");
    const before = await page.evaluate(() => performance.timeOrigin);
    await page.getByRole("link", { name: "Scanner un QR" }).click();
    await expect(page).toHaveURL(/\/scan$/);
    expect(await page.evaluate(() => performance.timeOrigin)).not.toBe(before);
    expect(
      await page.evaluate(() =>
        (
          document as unknown as {
            featurePolicy: { allowsFeature(name: string): boolean };
          }
        ).featurePolicy.allowsFeature("camera"),
      ),
    ).toBe(true);
    await context.grantPermissions(["camera"]);
    await page.getByRole("button", { name: "Activer la caméra" }).click();
    await expect
      .poll(() =>
        page
          .locator("video")
          .evaluate((video) => (video as HTMLVideoElement).readyState),
      )
      .toBeGreaterThan(1);
    await page.getByRole("button", { name: "Arrêter", exact: true }).click();
    await page.screenshot({
      path: info.outputPath("scan.png"),
      fullPage: true,
    });
    const scanTime = await page.evaluate(() => performance.timeOrigin);
    await page.locator('a[href="/dashboard"]:visible').first().click();
    await expect(page).toHaveURL(/\/dashboard$/);
    expect(await page.evaluate(() => performance.timeOrigin)).not.toBe(
      scanTime,
    );
    expect(
      await page.evaluate(() =>
        (
          document as unknown as {
            featurePolicy: { allowsFeature(name: string): boolean };
          }
        ).featurePolicy.allowsFeature("camera"),
      ),
    ).toBe(false);
    for (const theme of ["Sombre", "Clair"]) {
      await page.getByRole("button", { name: "Menu utilisateur" }).click();
      await page
        .getByRole("menuitemradio", { name: theme, exact: true })
        .click();
      await expect(page.locator("html")).toHaveClass(
        theme === "Sombre" ? /dark/ : /light/,
      );
    }
    await info.attach("security-headers", {
      body: JSON.stringify(headers, null, 2),
      contentType: "application/json",
    });
    await info.attach("page-coverage", {
      body: JSON.stringify(visited, null, 2),
      contentType: "application/json",
    });
  } finally {
    for (const file of attachmentIds)
      await page.request.delete(`/api/attachments/${file}`, {
        headers: { origin },
      });
    await db.auditLog.deleteMany({ where: { userId: id("user") } });
    await db.invitation.deleteMany({ where: { id: id("invitation") } });
    await db.checklist.deleteMany({ where: { id: id("checklist") } });
    await db.checklistTemplate.deleteMany({ where: { id: id("template") } });
    await db.ticket.deleteMany({ where: { id: id("ticket") } });
    await db.invoice.deleteMany({ where: { id: id("invoice") } });
    await db.license.deleteMany({ where: { id: id("license") } });
    await db.subscription.deleteMany({ where: { id: id("subscription") } });
    await db.softwareAccount.deleteMany({ where: { id: id("account") } });
    await db.softwarePlan.deleteMany({ where: { id: id("plan") } });
    await db.software.deleteMany({ where: { id: id("software") } });
    await db.equipmentAssignment.deleteMany({
      where: { id: id("assignment") },
    });
    await db.equipment.deleteMany({ where: { id: id("equipment") } });
    await db.category.deleteMany({ where: { id: id("category") } });
    await db.supplier.deleteMany({ where: { id: id("supplier") } });
    await db.user.deleteMany({ where: { id: id("user") } });
    await db.employee.deleteMany({ where: { id: id("employee") } });
    await db.organization.deleteMany({ where: { id: id("org") } });
    await db.rateLimit.deleteMany({
      where: {
        OR: [
          { key: { startsWith: `${ip}|` } },
          { key: createHash("sha256").update(email).digest("hex") },
        ],
      },
    });
  }
});
