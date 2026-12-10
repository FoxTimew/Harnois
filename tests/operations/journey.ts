/** Real HTTP and worker journey against the disposable installation only. No cookie/token output. */
import assert from "node:assert/strict";
import { getDb } from "../../src/server/db";
const db = getDb();
const base = "http://app:3000";
const origin = process.env.BETTER_AUTH_URL!;
assert.ok(origin.includes("localhost:305"));
const report: unknown[] = [];
try {
  for (const route of ["/api/health", "/api/health/ready"]) {
    const response = await fetch(base + route);
    report.push({
      kind: "anonymous",
      route,
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.json(),
    });
    assert.equal(response.status, route.endsWith("ready") ? 401 : 200);
  }
  for (const role of ["ADMIN", "IT_MANAGER", "TECHNICIAN", "EMPLOYEE"]) {
    const response = await fetch(base + "/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
        "X-Real-IP": `192.0.2.${10 + report.length}`,
      },
      body: JSON.stringify({
        email: `${role.toLowerCase()}@operations.example.invalid`,
        password: "OperationsFixture!2026",
      }),
    });
    assert.equal(response.status, 200, "Fixture sign-in failed");
    const cookie = response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    assert.ok(cookie);
    await db.session.updateMany({
      where: { userId: `operations-fixture-user-${role}` },
      data: { mfaVerifiedAt: new Date(Date.now() - 1000) },
    });
    const health = await fetch(base + "/api/health/ready", {
      headers: { Cookie: cookie },
    });
    report.push({
      kind: role,
      route: "/api/health/ready",
      status: health.status,
      headers: Object.fromEntries(health.headers),
      body: await health.json(),
    });
    assert.equal(health.status, role === "ADMIN" ? 200 : 403);
    if (role === "EMPLOYEE") {
      const ticket = await fetch(base + "/api/tickets", {
        method: "POST",
        headers: {
          Cookie: cookie,
          Origin: origin,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "PII-MARKER Camille Démonstration",
          description:
            "Adresse privée employee@operations.example.invalid, téléphone +33612345678, PII-MARKER-TICKET",
          type: "INCIDENT",
          priority: "HIGH",
        }),
      });
      assert.equal(ticket.status, 200, "Fixture ticket creation failed");
      report.push({
        journey: "employee-ticket-with-personal-data",
        status: ticket.status,
      });
    }
  }
  for (let attempt = 0; attempt < 30; attempt++) {
    const delivered = await db.notification.count({
      where: { channel: "EMAIL", status: "SENT" },
    });
    if (delivered > 0) {
      report.push({ workerEmailsSent: delivered });
      break;
    }
    assert.ok(attempt < 29, "Worker did not deliver the fixture email");
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
} finally {
  await db.$disconnect();
}
