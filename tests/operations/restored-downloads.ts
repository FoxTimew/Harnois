import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { getDb } from "../../src/server/db";
const db = getDb();
try {
  const signedIn = await fetch("http://app:3000/api/auth/sign-in/email", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: process.env.BETTER_AUTH_URL!,
      "X-Real-IP": "192.0.2.120",
    },
    body: JSON.stringify({
      email: "employee@operations.example.invalid",
      password: "OperationsFixture!2026",
    }),
  });
  assert.equal(signedIn.status, 200);
  const cookie = signedIn.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  const files = await db.attachment.findMany({
    where: {
      equipmentId: "operations-fixture-equipment",
      mimeType: "image/jpeg",
    },
    select: { id: true, sha256: true, sizeBytes: true },
  });
  assert.equal(files.length, 1);
  for (const file of files) {
    const response = await fetch(`http://app:3000/api/attachments/${file.id}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(response.status, 200);
    const body = Buffer.from(await response.arrayBuffer());
    assert.equal(body.length, file.sizeBytes);
    assert.equal(createHash("sha256").update(body).digest("hex"), file.sha256);
  }
  process.stdout.write(
    '{"restoredSignIn":true,"authorizedPhotoDownloads":1,"httpSha256Matches":true}\n',
  );
} finally {
  await db.$disconnect();
}
