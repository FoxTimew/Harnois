/** Real S3 + restored installation fixture. Dedicated harnois_test database only. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { getDb } from "../../src/server/db";
import { getStorage } from "../../src/server/storage";
import { getServerEnv } from "../../src/server/env";
import { encryptSecret, decryptSecret } from "../../src/server/crypto";
import {
  previewErasure,
  confirmErasure,
} from "../../src/server/services/privacy-erasure";
import { verifiedLedger } from "../../src/server/privacy/ledger";
const db = getDb(),
  env = getServerEnv(),
  storage = getStorage();
assert.equal(new URL(env.DATABASE_URL).pathname, "/harnois_test");
const id = (v: string) => `erasure-fixture-${v}`;
const key = "erasure-fixture/private-object";
const marker = "HARNOIS_ERASURE_PHYSICAL_FIXTURE_6757f1be";
const actor = {
  userId: "operations-fixture-user-ADMIN",
  sessionId: id("admin-session"),
};
try {
  if (process.argv[2] === "seed") {
    await db.employee.create({
      data: {
        id: id("employee"),
        firstName: "Camille",
        lastName: "Effacement fictif",
        email: "camille.erasure@example.invalid",
        phone: "+33698765432",
        jobTitle: "Poste fictif",
        searchText: "camille effacement fictif",
        status: "LEFT",
        endDate: new Date("2023-01-15"),
      },
    });
    await db.user.create({
      data: {
        id: id("user"),
        employeeId: id("employee"),
        name: "Camille Effacement fictif",
        email: "camille.erasure@example.invalid",
        isActive: false,
      },
    });
    await db.account.create({
      data: {
        userId: id("user"),
        providerId: "credential",
        accountId: id("user"),
        password: "fixture-only-hash",
      },
    });
    await db.totpFactor.create({
      data: {
        userId: id("user"),
        confirmedAt: new Date(),
        secretEncrypted: encryptSecret(
          "JBSWY3DPEHPK3PXP",
          env,
          `totp:${id("user")}`,
        ),
      },
    });
    const subscription = await db.subscription.findFirstOrThrow();
    await db.license.create({
      data: {
        id: id("license"),
        subscriptionId: subscription.id,
        employeeId: id("employee"),
        revokedAt: new Date("2023-01-15"),
        licenseKey: encryptSecret(
          "ERASURE-LICENSE-FIXTURE",
          env,
          `license:${id("license")}`,
        ),
      },
    });
    await db.ticket.create({
      data: {
        id: id("ticket"),
        requesterId: id("employee"),
        title: "Restitution — Camille (fictif)",
        description: "Texte personnel fictif à effacer",
        searchText: "camille restitution",
        cycleStartedAt: new Date("2023-01-01"),
        status: "CLOSED",
        closedAt: new Date("2023-01-15"),
      },
    });
    await db.ticketComment.create({
      data: {
        ticketId: id("ticket"),
        authorId: id("user"),
        body: "Commentaire personnel fictif",
      },
    });
    const bytes = Buffer.from(marker.repeat(1000));
    await storage.put(
      key,
      Readable.from(bytes),
      bytes.length,
      "application/pdf",
    );
    await db.attachment.create({
      data: {
        id: id("file"),
        ticketId: id("ticket"),
        uploadedById: id("user"),
        storageKey: key,
        fileName: "dossier-camille-fictif.pdf",
        mimeType: "application/pdf",
        sizeBytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      },
    });
    await db.session.create({
      data: {
        id: actor.sessionId,
        userId: actor.userId,
        token: id("admin-token"),
        expiresAt: new Date(Date.now() + 86400000),
        mfaVerifiedAt: new Date(),
        mfaMethod: "TOTP",
      },
    });
    process.stdout.write(
      JSON.stringify({
        fixture: "erasure",
        created: true,
        objectBytes: bytes.length,
      }) + "\n",
    );
  } else if (process.argv[2] === "confirm") {
    await db.session.update({
      where: { id: actor.sessionId },
      data: { mfaVerifiedAt: new Date(), mfaMethod: "TOTP" },
    });
    const p = await previewErasure(db, actor, { employeeId: id("employee") });
    assert.deepEqual(p.blockers, []);
    const operation = await confirmErasure(db, actor, {
      employeeId: id("employee"),
      proof: p.proof,
      confirmation: "EFFACER",
      reviewedElsewhere: true,
      reviewedSharedAccounts: true,
    });
    process.stdout.write(
      JSON.stringify({ confirmed: true, status: operation.status }) + "\n",
    );
  } else if (process.argv[2] === "verify") {
    const employee = await db.employee.findUniqueOrThrow({
      where: { id: id("employee") },
    });
    assert.equal(employee.privacyState, "ERASED");
    assert.equal(employee.searchText, "");
    assert.equal(employee.phone, null);
    assert.equal(await db.account.count({ where: { userId: id("user") } }), 0);
    assert.equal(
      await db.totpFactor.count({ where: { userId: id("user") } }),
      0,
    );
    assert.equal(
      (await db.license.findUniqueOrThrow({ where: { id: id("license") } }))
        .licenseKey,
      null,
    );
    assert.equal(await db.attachment.count({ where: { id: id("file") } }), 0);
    assert.equal(await storage.exists(key), false);
    const license = await db.license.findUniqueOrThrow({
      where: { id: "operations-fixture-license" },
    });
    assert.equal(
      decryptSecret(license.licenseKey!, env, `license:${license.id}`),
      "LICENSE-PRIVATE-FIXTURE",
    );
    assert.equal(await storage.exists("operations-fixture/object-0"), true);
    const ledger = await verifiedLedger();
    assert.equal(ledger.head.count, 1);
    process.stdout.write(
      JSON.stringify({
        erased: true,
        authenticationRemoved: true,
        s3Absent: true,
        unrelatedObjectPresent: true,
        unrelatedSecretDecrypts: true,
        ledgerRecords: ledger.head.count,
        operation: (
          await db.privacyOperation.findUniqueOrThrow({
            where: { employeeId: employee.id },
          })
        ).status,
      }) + "\n",
    );
  } else throw Error("Unknown fixture command");
} finally {
  await db.$disconnect();
}
