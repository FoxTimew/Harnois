/** Synthetic, disposable installation only. Never run on an existing database. */
import assert from "node:assert/strict";
import { createCipheriv, createHash } from "node:crypto";
import { Readable } from "node:stream";
import { readFile } from "node:fs/promises";
import { hashPassword } from "better-auth/crypto";
import { getDb } from "../../src/server/db";
import { getStorage } from "../../src/server/storage";
import { getServerEnv } from "../../src/server/env";
import { encryptSecret } from "../../src/server/crypto";
import { employeeSearchText } from "../../src/server/services/employee-invariants";
import { taskNames } from "../../src/server/scheduler/schedule";
const db = getDb(),
  env = getServerEnv();
const id = (name: string) => `operations-fixture-${name}`;
assert.equal(new URL(env.DATABASE_URL).pathname, "/harnois_test");
assert.equal(await db.user.count(), 0, "Fixture requires a fresh installation");
function legacy(value: string, context: string) {
  const iv = Buffer.alloc(12, 7),
    cipher = createCipheriv(
      "aes-256-gcm",
      Buffer.from("cd".repeat(32), "hex"),
      iv,
    );
  cipher.setAAD(Buffer.from(`harnois:v1:${context}`));
  const encrypted = Buffer.concat([cipher.update(value), cipher.final()]);
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    encrypted.toString("base64url"),
  ].join(":");
}
try {
  const organization = await db.organization.create({
    data: { name: "Organisation fictive de restauration" },
  });
  const location = await db.location.create({ data: { name: "Site fictif" } });
  const category = await db.category.create({
    data: { name: "Matériel fictif" },
  });
  const supplier = await db.supplier.create({
    data: { name: "Fournisseur fictif", searchText: "fournisseur fictif" },
  });
  for (const role of [
    "ADMIN",
    "IT_MANAGER",
    "TECHNICIAN",
    "EMPLOYEE",
  ] as const) {
    const fields = {
      email: `${role.toLowerCase()}@operations.example.invalid`,
      firstName: "Camille",
      lastName: `Démonstration ${role}`,
    };
    const employee = await db.employee.create({
      data: {
        id: id(`employee-${role}`),
        ...fields,
        organizationId: organization.id,
        locationId: location.id,
        phone: "+33612345678",
        status: "ACTIVE",
        searchText: employeeSearchText(fields),
      },
    });
    const user = await db.user.create({
      data: {
        id: id(`user-${role}`),
        role,
        name: `${fields.firstName} ${fields.lastName}`,
        email: fields.email,
        emailVerified: true,
        employeeId: employee.id,
      },
    });
    await db.account.create({
      data: {
        userId: user.id,
        providerId: "credential",
        accountId: user.id,
        password: await hashPassword("OperationsFixture!2026"),
      },
    });
    if (role !== "EMPLOYEE")
      await db.totpFactor.create({
        data: {
          userId: user.id,
          confirmedAt: new Date(),
          secretEncrypted: legacy("JBSWY3DPEHPK3PXP", `totp:${user.id}`),
        },
      });
  }
  const equipment = await db.equipment.create({
    data: {
      id: id("equipment"),
      assetTag: "OPS-000001",
      name: "Ordinateur fictif",
      searchText: "ordinateur fictif",
      categoryId: category.id,
      supplierId: supplier.id,
      locationId: location.id,
      purchasePrice: "1234.56",
      purchaseDate: new Date("2026-01-31"),
      status: "ASSIGNED",
    },
  });
  await db.equipmentAssignment.create({
    data: { equipmentId: equipment.id, employeeId: id("employee-EMPLOYEE") },
  });
  const software = await db.software.create({
    data: {
      id: id("software"),
      name: "Logiciel fictif",
      searchText: "logiciel fictif",
    },
  });
  const plan = await db.softwarePlan.create({
    data: { softwareId: software.id, name: "Offre fictive" },
  });
  const subscription = await db.subscription.create({
    data: {
      planId: plan.id,
      unitPrice: "19.99",
      seats: 5,
      startDate: new Date("2026-01-01"),
      organizationId: organization.id,
    },
  });
  await db.license.create({
    data: {
      id: id("license"),
      subscriptionId: subscription.id,
      employeeId: id("employee-EMPLOYEE"),
      licenseKey: encryptSecret(
        "LICENSE-PRIVATE-FIXTURE",
        env,
        `license:${id("license")}`,
      ),
    },
  });
  for (let i = 0; i < 10; i++)
    await db.invoice.create({
      data: {
        number: `RESTORE-${i}`,
        supplierId: supplier.id,
        searchText: `restore ${i}`,
        issueDate: new Date("2026-12-01"),
        amountExclTax: "1234.56",
        taxAmount: "246.91",
        amountInclTax: "1481.47",
      },
    });
  const storage = getStorage();
  const buffers = [
    await readFile("tests/fixtures/files/laptop-gps.jpg"),
    Buffer.from("%PDF-1.4\nSynthetic backup fixture only\n%%EOF\n"),
    Buffer.alloc(1024 * 1024, 97),
  ];
  for (const [index, buffer] of buffers.entries()) {
    const key = `operations-fixture/object-${index}`;
    await storage.put(
      key,
      Readable.from(buffer),
      buffer.length,
      index === 0 ? "image/jpeg" : "application/octet-stream",
    );
    await db.attachment.create({
      data: {
        storageKey: key,
        fileName: `fichier-fictif-${index}`,
        mimeType: index === 0 ? "image/jpeg" : "application/octet-stream",
        equipmentId: equipment.id,
        sizeBytes: buffer.length,
        sha256: createHash("sha256").update(buffer).digest("hex"),
      },
    });
  }
  const abandoned = Buffer.from("abandoned fixture upload");
  await storage.put(
    "operations-fixture/abandoned",
    Readable.from(abandoned),
    abandoned.length,
    "application/octet-stream",
  );
  await db.storageCleanup.create({
    data: {
      storageKey: "operations-fixture/abandoned",
      notBefore: new Date(Date.now() + 86400000),
    },
  });
  await db.notification.create({
    data: {
      id: id("notification-secret"),
      channel: "EMAIL",
      event: "PASSWORD_RESET",
      recipient: "admin@operations.example.invalid",
      body: "Message fictif différé",
      dedupeKey: id("pending-email"),
      scheduledAt: new Date("2030-01-01"),
    },
  });
  await db.notificationSecret.create({
    data: {
      notificationId: id("notification-secret"),
      expiresAt: new Date("2030-01-02"),
      ciphertext: encryptSecret(
        "https://example.invalid/reset?token=PRIVATE-FIXTURE-TOKEN",
        "cd".repeat(32),
        `notification:${id("notification-secret")}`,
      ),
    },
  });
  await db.notification.create({
    data: {
      id: id("pending-sms"),
      channel: "SMS",
      recipient: "+33612345678",
      body: "Message fictif différé",
      dedupeKey: id("pending-sms"),
      scheduledAt: new Date("2030-01-01"),
    },
  });
  // Keep the synthetic business data stable between snapshots. Heartbeats still progress normally.
  for (const task of taskNames)
    await db.scheduledTask.upsert({
      where: { key: task },
      create: {
        key: task,
        slotKey: "fixture",
        nextRunAt: new Date("2030-01-01"),
        status: "SUCCEEDED",
      },
      update: { nextRunAt: new Date("2030-01-01"), status: "SUCCEEDED" },
    });
  process.stdout.write('{"fixture":"operations","created":true}\n');
} finally {
  await db.$disconnect();
}
