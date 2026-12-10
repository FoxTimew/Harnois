import { verifyBrowserFixtureSession } from "../fixtures/browser-session";
import { randomUUID, createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
import { test, expect, type Page } from "../fixtures/browser-security";
import { hashPassword } from "better-auth/crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type UserRole } from "../../src/generated/prisma/client";
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  log: [],
});
let batch: string,
  supplierId: string,
  categoryId: string,
  equipmentId: string,
  otherEquipmentId: string,
  employeeId: string,
  softwareId: string,
  invoiceId: string,
  adminCookie: string;
const users: string[] = [],
  ips: string[] = [];
const photo = readFileSync("tests/fixtures/files/laptop-gps.jpg");
const pdf = readFileSync("docs/examples/equipment-handover.pdf");
test.use({ actionTimeout: 15000 });
test.beforeEach(async ({ page }) => {
  batch = "p07-" + randomUUID().slice(0, 8);
  supplierId = (
    await db.supplier.create({
      data: {
        name: "Fournisseur fictif · " + batch,
        searchText: "atlas informatique · " + batch,
      },
    })
  ).id;
  categoryId = (
    await db.category.create({ data: { name: "Portables · " + batch } })
  ).id;
  equipmentId = (
    await db.equipment.create({
      data: {
        name: "Ordinateur portable — Atelier",
        status: "ASSIGNED",
        assetTag: "DEMO-" + batch,
        categoryId,
        searchText: "ordinateur portable atelier",
        brand: "Démonstration",
        model: "Bureau 14",
        purchasePrice: "1299.90",
      },
    })
  ).id;
  otherEquipmentId = (
    await db.equipment.create({
      data: {
        name: "Matériel non attribué",
        assetTag: "OTHER-" + batch,
        categoryId,
        searchText: "materiel non attribue",
      },
    })
  ).id;
  employeeId = (
    await db.employee.create({
      data: {
        email: `camille@${batch}.invalid`,
        firstName: "Camille",
        lastName: "Martin",
        searchText: "camille martin",
        status: "ACTIVE",
      },
    })
  ).id;
  await db.equipmentAssignment.create({ data: { equipmentId, employeeId } });
  softwareId = (
    await db.software.create({
      data: {
        name: "Atelier Suite · " + batch,
        searchText: "atelier suite · " + batch + " editeur demonstration",
        vendor: "Éditeur Démonstration",
        category: "Collaboration",
        description: "Un espace de travail partagé pour l’équipe.",
      },
    })
  ).id;
  invoiceId = (
    await db.invoice.create({
      data: {
        number: "DEMO-2026-07 · " + batch,
        searchText: "demo-2026-07 · " + batch,
        supplierId,
        issueDate: new Date("2026-01-15"),
        dueDate: new Date("2026-02-15"),
        amountExclTax: "1299.90",
        taxAmount: "259.98",
        amountInclTax: "1559.88",
        notes: "Facture de démonstration. Les documents joints sont fictifs.",
        equipments: { connect: { id: equipmentId } },
      },
    })
  ).id;
  mkdirSync("docs/screenshots/phase07", { recursive: true });
  mkdirSync("docs/examples/phase07", { recursive: true });
  await signIn(page, "ADMIN");
  adminCookie = (await page.context().cookies())
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
});
async function signIn(page: Page, role: UserRole) {
  await page.context().clearCookies();
  const email = `${role.toLowerCase()}-${users.length}@${batch}.invalid`,
    password = "Invoices-browser-password-42";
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
  const ip = `198.24.${Math.floor(Math.random() * 200)}.${1 + Math.floor(Math.random() * 200)}`;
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
}
async function upload(
  page: Page,
  kind: string,
  parentId: string,
  bytes: Buffer,
  name: string,
) {
  const r = await page.request.post(
    `/api/attachments/upload/${kind}/${parentId}`,
    {
      data: bytes,
      headers: {
        origin: process.env.HARNOIS_E2E_ORIGIN ?? "http://localhost:3041",
        "Content-Type": "application/octet-stream",
        "X-File-Name": encodeURIComponent(name),
      },
    },
  );
  expect(r.status(), await r.text()).toBe(201);
  return (await r.json()) as { id: string; sizeBytes: number };
}
async function capture(page: Page, name: string, project: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.screenshot({
    path: `docs/screenshots/phase07/${name}-${project}.png`,
    fullPage: true,
  });
}
test.afterEach(async ({ page }) => {
  await page.goto("about:blank");
  const files = await db.attachment.findMany({
    where: {
      OR: [
        { invoice: { supplierId } },
        { equipmentId: { in: [equipmentId, otherEquipmentId] } },
        { softwareId },
      ],
    },
    select: { id: true, storageKey: true },
  });
  for (const file of files) {
    const r = await page.request.delete(`/api/attachments/${file.id}`, {
      headers: {
        cookie: adminCookie,
        origin: process.env.HARNOIS_E2E_ORIGIN ?? "http://localhost:3041",
      },
    });
    expect(r.status()).toBe(204);
    expect(
      await db.attachment.findUnique({ where: { id: file.id } }),
    ).toBeNull();
    expect(
      await db.auditLog.count({
        where: { entityId: file.id, action: "ATTACHMENT_DELETED" },
      }),
    ).toBe(1);
  }
  if (files.length) {
    // Verify real object deletion through the private container, never publish S3.
    const code = `import {S3Client,HeadObjectCommand} from '@aws-sdk/client-s3';
      const client=new S3Client({endpoint:process.env.S3_ENDPOINT,region:process.env.S3_REGION,forcePathStyle:true,credentials:{accessKeyId:process.env.S3_ACCESS_KEY,secretAccessKey:process.env.S3_SECRET_KEY}});
      for(const key of ${JSON.stringify(files.map((f) => f.storageKey))}) {
        try {await client.send(new HeadObjectCommand({Bucket:process.env.S3_BUCKET,Key:key}));process.exit(1)}
        catch(e){if(e.$metadata?.httpStatusCode!==404)process.exit(2)}
      }`;
    execFileSync(
      "docker",
      [
        "exec",
        "-i",
        process.env.HARNOIS_E2E_CONTAINER ?? "harnois-e2e-app-1",
        "node",
        "--input-type=module",
      ],
      { input: code, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
    );
  }
  const identities = await db.user.findMany({
    where: { id: { in: users } },
    select: { email: true },
  });
  await db.auditLog.deleteMany({ where: { userId: { in: users } } });
  await db.invoice.deleteMany({ where: { supplierId } });
  await db.equipmentAssignment.deleteMany({
    where: { equipmentId: { in: [equipmentId, otherEquipmentId] } },
  });
  await db.equipment.deleteMany({
    where: { id: { in: [equipmentId, otherEquipmentId] } },
  });
  await db.category.delete({ where: { id: categoryId } });
  await db.supplier.delete({ where: { id: supplierId } });
  await db.software.delete({ where: { id: softwareId } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.employee.delete({ where: { id: employeeId } });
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
test("ADMIN: VAT form, invoice list totals, files, payments and equipment links", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/invoices/new");
  await page
    .getByLabel("Numéro de facture", { exact: false })
    .fill("DEMO-NEW · " + batch);
  await page
    .getByLabel("Fournisseur", { exact: false })
    .selectOption(supplierId);
  await page.getByLabel("Date d’émission", { exact: false }).fill("2026-01-20");
  await page.getByLabel("Montant HT (€)", { exact: true }).fill("1299.90");
  await page.getByRole("button", { name: "Calculer la TVA et le TTC" }).click();
  await expect(page.getByLabel("TVA (€)", { exact: true })).toHaveValue(
    "259.98",
  );
  await expect(page.getByLabel("Montant TTC (€)", { exact: true })).toHaveValue(
    "1559.88",
  );
  await capture(page, "invoice-form", info.project.name);
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page).toHaveURL(/\/invoices\/[^/]+$/);
  await page.goto(`/invoices/${invoiceId}`);
  await page.getByLabel("Fichier joint", { exact: true }).setInputFiles({
    name: "facture-demonstration.pdf",
    mimeType: "application/pdf",
    buffer: pdf,
  });
  await expect(
    page.getByText("facture-demonstration.pdf", { exact: true }),
  ).toBeVisible();
  const image = await upload(
    page,
    "invoice",
    invoiceId,
    photo,
    "photo-gps-test.jpg",
  );
  await page.reload();
  await expect(page.getByAltText("photo-gps-test.jpg")).toBeVisible();
  await capture(page, "invoice-detail", info.project.name);
  const pdfRow = await db.attachment.findFirstOrThrow({
    where: { invoiceId, mimeType: "application/pdf" },
  });
  for (const [id, type] of [
    [pdfRow.id, "pdf"],
    [image.id, "image"],
  ]) {
    const r = await page.request.get(`/api/attachments/${id}`);
    expect(r.status()).toBe(200);
    const h = r.headers();
    expect(h["cache-control"]).toBe("private, no-store");
    expect(h["content-security-policy"]).toBe(
      "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox",
    );
    expect(h["x-content-type-options"]).toBe("nosniff");
    if (info.project.name === "desktop") {
      writeFileSync(
        `docs/examples/phase07/${type}-headers.txt`,
        "HTTP/1.1 200 OK\n" +
          Object.entries(h)
            .map(([k, v]) => `${k}: ${v}`)
            .join("\n") +
          "\n",
      );
      if (type === "image")
        writeFileSync("docs/examples/phase07/photo-clean.jpg", await r.body());
    }
    expect((await page.request.head(`/api/attachments/${id}`)).status()).toBe(
      200,
    );
  }
  await page.goto(
    `/invoices?supplierId=${supplierId}&from=2026-01-01&to=2026-12-31`,
  );
  await expect(
    page.getByText("Total HT de la sélection", { exact: true }),
  ).toBeVisible();
  await capture(page, "invoice-list", info.project.name);
  const csv = await page.request.get(
    `/api/invoices/export?supplierId=${supplierId}&from=2026-01-01&to=2026-12-31`,
  );
  expect(csv.ok()).toBe(true);
  expect(await csv.text()).toContain("montant_ttc_eur");
  await page.goto(`/equipment/${equipmentId}`);
  await expect(
    page.getByRole("heading", { name: "Factures rattachées" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Détacher" }).click();
  await expect(page.getByText("Aucune facture rattachée.")).toBeVisible();
  await page.getByLabel("Rattacher une facture").selectOption(invoiceId);
  await page.getByRole("button", { name: "Rattacher", exact: true }).click();
  await expect(page.getByRole("link", { name: /DEMO-2026-07/ })).toBeVisible();
  await page.goto(`/invoices/${invoiceId}`);
  await page.getByLabel("Date de paiement", { exact: true }).fill("2026-02-01");
  await page.getByRole("button", { name: "Marquer comme payée" }).click();
  await expect(
    page.getByRole("button", { name: "Corriger le paiement" }),
  ).toBeVisible();
  await page.goto(`/invoices/${invoiceId}/edit`);
  await page
    .getByLabel("Notes", { exact: true })
    .fill("Note ajoutée après paiement.");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/invoices/${invoiceId}$`));
  await expect(
    page.getByText("Note ajoutée après paiement.", { exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
test("IT_MANAGER: equipment photos and software logo remain private", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  await signIn(page, "IT_MANAGER");
  await page.goto(`/equipment/${equipmentId}`);
  await page.getByLabel("Fichier photo", { exact: true }).setInputFiles({
    name: "ordinateur-atelier.jpg",
    mimeType: "image/jpeg",
    buffer: photo,
  });
  await expect(page.getByAltText("ordinateur-atelier.jpg")).toBeVisible();
  await capture(page, "equipment-photos", info.project.name);
  await page.goto(`/software/${softwareId}`);
  await page.getByLabel("Fichier du logo", { exact: true }).setInputFiles({
    name: "atelier-logo.png",
    mimeType: "image/png",
    buffer: readFileSync("tests/fixtures/files/software-logo.png"),
  });
  await expect(
    page
      .getByAltText("Logo Atelier Suite · " + batch)
      .filter({ visible: true }),
  ).toBeVisible();
  await page.goto(`/software?q=${batch}`);
  await expect(
    page
      .getByAltText("Logo Atelier Suite · " + batch)
      .filter({ visible: true }),
  ).toBeVisible();
  await capture(page, "software-logos", info.project.name);
  const response = await page.request.post(
    `/api/attachments/upload/software/${softwareId}`,
    {
      data: Buffer.alloc(512001),
      headers: {
        origin: process.env.HARNOIS_E2E_ORIGIN ?? "http://localhost:3041",
        "X-File-Name": "too-big.jpg",
      },
    },
  );
  expect(response.status()).toBe(413);
});
test("TECHNICIAN: invoice, export and direct attachment URLs are denied", async ({
  page,
}) => {
  const file = await upload(page, "invoice", invoiceId, pdf, "private.pdf");
  await signIn(page, "TECHNICIAN");
  await page.goto(`/invoices/${invoiceId}`);
  await expect(page).toHaveURL(/\/forbidden$/);
  expect((await page.request.get(`/api/attachments/${file.id}`)).status()).toBe(
    403,
  );
  expect(
    (await page.request.head(`/api/attachments/${file.id}`)).status(),
  ).toBe(403);
  expect(
    (
      await page.request.get(
        "/api/invoices/export?from=2026-01-01&to=2026-12-31",
      )
    ).status(),
  ).toBe(403);
  await upload(page, "equipment", equipmentId, photo, "technician-photo.jpg");
});
test("EMPLOYEE: own photos only, inaccessible after return", async ({
  page,
}, info) => {
  const own = await upload(
      page,
      "equipment",
      equipmentId,
      photo,
      "ordinateur-personnel.jpg",
    ),
    other = await upload(
      page,
      "equipment",
      otherEquipmentId,
      photo,
      "autre.jpg",
    );
  await signIn(page, "EMPLOYEE");
  await page.goto("/my-equipment");
  await expect(
    page.getByAltText("Photo de Ordinateur portable — Atelier"),
  ).toBeVisible();
  await capture(page, "my-equipment", info.project.name);
  expect((await page.request.get(`/api/attachments/${own.id}`)).status()).toBe(
    200,
  );
  expect(
    (await page.request.get(`/api/attachments/${other.id}`)).status(),
  ).toBe(403);
  await db.equipmentAssignment.updateMany({
    where: { equipmentId, returnedAt: null },
    data: { returnedAt: new Date() },
  });
  expect((await page.request.get(`/api/attachments/${own.id}`)).status()).toBe(
    403,
  );
  await page.reload();
  await expect(page.getByRole("img")).toHaveCount(0);
});

test("real storage: binary validation, HEIC guidance and cross-origin denial", async ({
  page,
}) => {
  const cases: [string, Buffer, number][] = [
    ["renamed.pdf", Buffer.from([0x4d, 0x5a, ...new Array(100).fill(0)]), 415],
    [
      "image.png",
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      415,
    ],
    ["photo.jpg", Buffer.from("<!doctype html><html>unsafe</html>"), 415],
    [
      "iphone.heic",
      Buffer.from("00000018667479706865696300000000686569636d696631", "hex"),
      415,
    ],
    ["large.pdf", Buffer.alloc(10000001), 413],
  ];
  for (const [name, data, status] of cases) {
    const r = await page.request.post(
      `/api/attachments/upload/invoice/${invoiceId}`,
      {
        data,
        headers: {
          origin: process.env.HARNOIS_E2E_ORIGIN ?? "http://localhost:3041",
          "Content-Type": "image/jpeg",
          "X-File-Name": name,
        },
      },
    );
    expect(r.status(), name).toBe(status);
    if (name.endsWith("heic"))
      expect((await r.json()).message).toContain("JPEG");
  }
  expect(
    (
      await page.request.post(`/api/attachments/upload/invoice/${invoiceId}`, {
        data: pdf,
        headers: {
          origin: "https://example.invalid",
          "X-File-Name": "test.pdf",
        },
      })
    ).status(),
  ).toBe(403);
  expect(await db.attachment.count({ where: { invoiceId } })).toBe(0);
  await page.goto(`/equipment/${equipmentId}`);
  await expect(
    page.getByLabel("Fichier photo", { exact: true }),
  ).toHaveAttribute("accept", "image/jpeg,image/png,image/webp");
  await db.session.updateMany({
    where: { userId: users[0] },
    data: { mfaVerifiedAt: null, mfaMethod: null },
  });
  const incomplete = await page.request.get("/api/attachments/unknown-file");
  expect(incomplete.status()).toBe(403);
  expect((await incomplete.json()).code).toBe("MFA_REQUIRED");
  await page.context().clearCookies();
  expect(
    (await page.request.get("/api/attachments/unknown-file")).status(),
  ).toBe(401);
});

test("production memory: two concurrent 40-megapixel uploads", async ({
  page,
}, info) => {
  test.skip(
    process.env.HARNOIS_STORAGE_BENCHMARK !== "true" ||
      info.project.name !== "desktop",
    "Explicit local production benchmark, excluded from routine runs",
  );
  test.setTimeout(120000);
  const image = await sharp(photo)
    .resize(8000, 5000, { fit: "fill" })
    .jpeg({ quality: 95 })
    .toBuffer();
  expect(image.length).toBeLessThan(10000000);
  const memory = () => {
    const raw = execFileSync(
      "docker",
      [
        "exec",
        process.env.HARNOIS_E2E_CONTAINER ?? "harnois-e2e-app-1",
        "sh",
        "-c",
        'cat /sys/fs/cgroup/memory.current /sys/fs/cgroup/memory.peak; grep -E "VmRSS|VmHWM" /proc/1/status; df -B1 /tmp/harnois-uploads',
      ],
      { encoding: "utf8", windowsHide: true },
    );
    return raw;
  };
  const before = memory(),
    start = performance.now();
  const results = await Promise.all([
    upload(page, "equipment", equipmentId, image, "benchmark-one.jpg"),
    upload(page, "equipment", equipmentId, image, "benchmark-two.jpg"),
  ]);
  const elapsedMs = Math.round(performance.now() - start),
    after = memory();
  writeFileSync(
    "docs/examples/phase07/memory.json",
    JSON.stringify(
      {
        date: new Date().toISOString(),
        productionImage: execFileSync(
          "docker",
          [
            "inspect",
            process.env.HARNOIS_E2E_CONTAINER ?? "harnois-e2e-app-1",
            "--format",
            "{{.Image}}",
          ],
          { encoding: "utf8", windowsHide: true },
        ).trim(),
        image: "8000 × 5000 JPEG, 40,000,000 pixels each",
        inputBytesEach: image.length,
        concurrentUploads: 2,
        outputBytes: results.map((r) => r.sizeBytes),
        elapsedMs,
        before,
        after,
        method:
          "Freshly restarted production app; cgroup memory.peak includes all container memory, VmHWM is process 1 peak RSS; sh/cat measurement adds a small transient overhead.",
      },
      null,
      2,
    ) + "\n",
  );
});
