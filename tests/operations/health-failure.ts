import assert from "node:assert/strict";
import { getDb } from "../../src/server/db";
const db = getDb();
try {
  const response = await fetch("http://app:3000/api/auth/sign-in/email", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: process.env.BETTER_AUTH_URL!,
      "X-Real-IP": "192.0.2.90",
    },
    body: JSON.stringify({
      email: "admin@operations.example.invalid",
      password: "OperationsFixture!2026",
    }),
  });
  assert.equal(response.status, 200);
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  await db.session.updateMany({
    where: { userId: "operations-fixture-user-ADMIN" },
    data: { mfaVerifiedAt: new Date(Date.now() - 1000) },
  });
  const result = await fetch("http://app:3000/api/health/ready", {
    headers: { Cookie: cookie },
  });
  const body = await result.json();
  assert.equal(result.status, 503);
  assert.equal(body.status, "unavailable");
  assert.notEqual(body.checks[process.argv[2]], "ok");
  const live = await fetch("http://app:3000/api/health");
  assert.equal(live.status, 200);
  process.stdout.write(
    JSON.stringify({
      scenario: process.argv[2],
      status: result.status,
      body,
      livenessStatus: live.status,
    }) + "\n",
  );
} finally {
  await db.$disconnect();
}
