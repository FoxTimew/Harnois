import { randomUUID } from "node:crypto";
import { beforeEach, afterEach, it, expect } from "vitest";
import type { UserRole } from "@/generated/prisma/client";
import { authFixture, type AuthFixture } from "../fixtures/auth";
import { mutateSoftware, softwareDetail } from "@/server/services/software";
import { mutatePlan } from "@/server/services/software-plans";
import {
  mutateSubscription,
  subscriptionDetail,
  listSubscriptions,
  exportSubscriptions,
} from "@/server/services/subscriptions";
import {
  grantLicenses,
  revokeLicenses,
  saveLicenseKey,
  revealLicenseKey,
  listLicenses,
  exportLicenses,
} from "@/server/services/licenses";
import {
  mutateSoftwareAccount,
  reviewSoftwareAccount,
  listSoftwareAccounts,
  exportSoftwareAccounts,
} from "@/server/services/software-accounts";
import {
  grantAccountAccesses,
  revokeAccountAccesses,
  employeeAccounts,
} from "@/server/services/account-accesses";
import { revokeEmployeeEntitlements } from "@/server/services/employee-entitlements";
import { subscriptionFieldsSchema } from "@/lib/software-validation";
import { can } from "@/server/auth/permissions";
let f: AuthFixture;
beforeEach(() => {
  f = authFixture();
});
afterEach(async () => {
  await f.cleanup();
});
async function identity(role: UserRole = "ADMIN") {
  const user = await f.user(role, false);
  if (role !== "EMPLOYEE")
    await f.db.totpFactor.create({
      data: {
        userId: user.id,
        secretEncrypted: "fixture",
        confirmedAt: new Date(),
      },
    });
  const session = await f.db.session.create({
    data: {
      userId: user.id,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 3600000),
      mfaVerifiedAt: role !== "EMPLOYEE" ? new Date() : null,
    },
  });
  return { user, actor: { userId: user.id, sessionId: session.id } };
}
async function employee() {
  return f.db.employee.create({
    data: {
      email: f.email(),
      firstName: "Céline",
      lastName: "Fictive",
      searchText: "celine fictive",
      status: "ACTIVE",
    },
  });
}
async function setup(seats = 2) {
  const a = await identity(),
    software = await mutateSoftware(f.db, a.actor, {
      fields: { name: randomUUID() },
    });
  const plan = await mutatePlan(f.db, a.actor, {
    fields: {
      softwareId: software.id,
      name: "Standard",
      billingCycle: "MONTHLY",
      listPrice: "19.99",
    },
  });
  const fields = subscriptionFieldsSchema.parse({
    planId: plan.id,
    seats,
    unitPrice: "19.99",
    billingCycle: "MONTHLY",
    startDate: "2020-01-31",
    autoRenew: true,
  });
  const subscription = await mutateSubscription(f.db, a.actor, { fields });
  return { ...a, software, plan, subscription, fields };
}
async function account(s: Awaited<ReturnType<typeof setup>>, shared = false) {
  return mutateSoftwareAccount(f.db, s.actor, {
    fields: {
      softwareId: s.software.id,
      identifier: "  ACCOUNT@EXAMPLE.INVALID ",
      isShared: shared,
      status: "ACTIVE",
      mfaEnabled: false,
    },
  });
}
it("serializes concurrent grants at capacity and rejects an entire oversized batch", async () => {
  const s = await setup(1),
    a = await employee(),
    b = await employee();
  const result = await Promise.allSettled(
    [a, b].map((e) =>
      grantLicenses(f.db, s.actor, {
        subscriptionId: s.subscription.id,
        employeeIds: [e.id],
      }),
    ),
  );
  expect(result.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(
    await f.db.license.count({ where: { subscriptionId: s.subscription.id } }),
  ).toBe(1);
  const other = await setup(1);
  await expect(
    grantLicenses(f.db, other.actor, {
      subscriptionId: other.subscription.id,
      employeeIds: [a.id, b.id],
    }),
  ).rejects.toMatchObject({ code: "CAPACITY_EXCEEDED" });
  expect(
    await f.db.license.count({
      where: { subscriptionId: other.subscription.id },
    }),
  ).toBe(0);
});
it("refuses reduction below unrevoked seats and retains cancelled licenses", async () => {
  const s = await setup(),
    a = await employee(),
    b = await employee();
  await grantLicenses(f.db, s.actor, {
    subscriptionId: s.subscription.id,
    employeeIds: [a.id, b.id],
  });
  let row = await subscriptionDetail(f.db, s.actor, s.subscription.id);
  await expect(
    mutateSubscription(f.db, s.actor, {
      id: row.id,
      updatedAt: row.updatedAt,
      fields: { ...s.fields, seats: 1 },
    }),
  ).rejects.toMatchObject({ code: "SEATS_IN_USE" });
  await mutateSubscription(f.db, s.actor, {
    id: row.id,
    updatedAt: row.updatedAt,
    operation: "cancel",
    fields: s.fields,
  });
  row = await subscriptionDetail(f.db, s.actor, s.subscription.id);
  expect(row.used).toBe(2);
  expect(row.costs.monthly).toBe("0");
  await expect(
    grantLicenses(f.db, s.actor, {
      subscriptionId: row.id,
      employeeIds: [(await employee()).id],
    }),
  ).rejects.toMatchObject({ code: "SUBSCRIPTION_INACTIVE" });
  expect(
    (await listLicenses(f.db, s.actor)).rows
      .filter((l) => l.subscriptionId === row.id)
      .every((l) => !l.active && !l.revokedAt),
  ).toBe(true);
});
it.each(["ACTIVE", "EXPIRED"] as const)(
  "renews %s expiration explicitly without read writes",
  async (stored) => {
    const s = await setup();
    await f.db.subscription.update({
      where: { id: s.subscription.id },
      data: { status: stored, endDate: new Date("2020-12-31") },
    });
    const before = await f.db.subscription.findUniqueOrThrow({
      where: { id: s.subscription.id },
    });
    const read = await subscriptionDetail(f.db, s.actor, s.subscription.id);
    expect(read.status).toBe("EXPIRED");
    expect(
      await f.db.subscription.findUniqueOrThrow({
        where: { id: s.subscription.id },
      }),
    ).toEqual(before);
    await mutateSubscription(f.db, s.actor, {
      id: read.id,
      updatedAt: read.updatedAt,
      operation: "renew",
      fields: { ...s.fields, startDate: "2026-01-01", endDate: "2030-12-31" },
    });
    expect((await subscriptionDetail(f.db, s.actor, read.id)).status).toBe(
      "ACTIVE",
    );
    expect(
      (await f.db.subscription.findUniqueOrThrow({ where: { id: read.id } }))
        .status,
    ).toBe("ACTIVE");
  },
);
it("encrypts keys, requires recent proof and audits every reveal without leaking key material", async () => {
  const s = await setup(),
    e = await employee();
  const { ids } = await grantLicenses(f.db, s.actor, {
    subscriptionId: s.subscription.id,
    employeeIds: [e.id],
  });
  let row = await f.db.license.findUniqueOrThrow({ where: { id: ids[0] } });
  const value = "FICTIONAL-LICENSE-KEY-06";
  await saveLicenseKey(f.db, s.actor, {
    id: row.id,
    updatedAt: row.updatedAt.toISOString(),
    value,
  });
  row = await f.db.license.findUniqueOrThrow({ where: { id: row.id } });
  expect(row.licenseKey).toMatch(/^v2:primary:/);
  expect(row.licenseKey).not.toContain(value);
  for (let i = 0; i < 2; i++)
    expect(await revealLicenseKey(f.db, s.actor, row.id)).toBe(value);
  expect(
    await f.db.auditLog.count({
      where: { entityId: row.id, action: "LICENSE_KEY_REVEALED" },
    }),
  ).toBe(2);
  const serialized = JSON.stringify([
    await listLicenses(f.db, s.actor),
    await exportLicenses(f.db, s.actor),
    await f.db.auditLog.findMany({ where: { userId: s.user.id } }),
  ]);
  expect(serialized).not.toContain(value);
  expect(serialized).not.toContain(row.licenseKey!);
  await f.db.session.update({
    where: { id: s.actor.sessionId },
    data: { mfaVerifiedAt: new Date(Date.now() - 11 * 60000) },
  });
  await expect(revealLicenseKey(f.db, s.actor, row.id)).rejects.toThrow();
  await expect(
    saveLicenseKey(f.db, s.actor, {
      id: row.id,
      updatedAt: row.updatedAt.toISOString(),
      value: "other",
    }),
  ).rejects.toThrow();
});
it("rejects concurrent second access to a nonshared account and shared-to-personal conversion", async () => {
  const s = await setup(),
    a = await employee(),
    b = await employee(),
    acc = await account(s);
  const result = await Promise.allSettled(
    [a, b].map((e) =>
      grantAccountAccesses(f.db, s.actor, {
        accountId: acc.id,
        employeeIds: [e.id],
      }),
    ),
  );
  expect(result.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  let old = await f.db.softwareAccount.findUniqueOrThrow({
    where: { id: acc.id },
  });
  expect(old.identifier).toBe("account@example.invalid");
  await mutateSoftwareAccount(f.db, s.actor, {
    id: old.id,
    updatedAt: old.updatedAt.toISOString(),
    fields: {
      softwareId: old.softwareId,
      identifier: old.identifier,
      isShared: true,
      status: "ACTIVE",
      mfaEnabled: false,
    },
  });
  const current = await f.db.accountAccess.findFirstOrThrow({
    where: { accountId: acc.id, revokedAt: null },
  });
  await grantAccountAccesses(f.db, s.actor, {
    accountId: acc.id,
    employeeIds: [current.employeeId === a.id ? b.id : a.id],
  });
  old = await f.db.softwareAccount.findUniqueOrThrow({ where: { id: acc.id } });
  await expect(
    mutateSoftwareAccount(f.db, s.actor, {
      id: old.id,
      updatedAt: old.updatedAt.toISOString(),
      fields: {
        softwareId: old.softwareId,
        identifier: old.identifier,
        isShared: false,
        status: "ACTIVE",
        mfaEnabled: false,
      },
    }),
  ).rejects.toMatchObject({ code: "ACCOUNT_NOT_SHARED" });
});
it("redacts financial fields for technicians and refuses grants, keys, exports and review", async () => {
  const s = await setup(),
    t = await identity("TECHNICIAN"),
    e = await employee(),
    acc = await account(s);
  const { ids } = await grantLicenses(f.db, s.actor, {
    subscriptionId: s.subscription.id,
    employeeIds: [e.id],
  });
  const serialized = JSON.stringify([
    await softwareDetail(f.db, t.actor, s.software.id),
    await listLicenses(f.db, t.actor),
  ]);
  for (const field of [
    "unitPrice",
    "listPrice",
    "monthly",
    "annual",
    "licenseKey",
  ])
    expect(serialized).not.toContain('"' + field + '"');
  await Promise.all(
    [
      listSubscriptions(f.db, t.actor),
      grantLicenses(f.db, t.actor, {
        subscriptionId: s.subscription.id,
        employeeIds: [e.id],
      }),
      revealLicenseKey(f.db, t.actor, ids[0]),
      grantAccountAccesses(f.db, t.actor, {
        accountId: acc.id,
        employeeIds: [e.id],
      }),
      reviewSoftwareAccount(f.db, t.actor, acc.id),
      exportSoftwareAccounts(f.db, t.actor),
      exportSubscriptions(f.db, t.actor),
      exportLicenses(f.db, t.actor),
    ].map((promise) =>
      expect(promise).rejects.toMatchObject({ code: "FORBIDDEN" }),
    ),
  );
});
it("limits employees to their linked identity and excludes internal account fields", async () => {
  const s = await setup(),
    a = await employee(),
    b = await employee(),
    u = await identity("EMPLOYEE"),
    acc = await account(s, true);
  await f.db.user.update({
    where: { id: u.user.id },
    data: { employeeId: a.id },
  });
  await grantLicenses(f.db, s.actor, {
    subscriptionId: s.subscription.id,
    employeeIds: [a.id, b.id],
  });
  await grantAccountAccesses(f.db, s.actor, {
    accountId: acc.id,
    employeeIds: [a.id, b.id],
  });
  const licenses = await listLicenses(f.db, u.actor, { employeeId: b.id });
  expect(licenses.rows).toHaveLength(1);
  expect(licenses.rows[0].employeeId).toBe(a.id);
  expect(licenses.rows[0]).not.toHaveProperty("hasKey");
  const accounts = await employeeAccounts(f.db, u.actor, b.id);
  expect(accounts).toHaveLength(1);
  expect(accounts[0].account).not.toHaveProperty("notes");
  expect(accounts[0].account).not.toHaveProperty("passwordManagerLocation");
  await expect(listSoftwareAccounts(f.db, u.actor)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
});
it("prioritizes all review reasons and marking reviewed preserves departed and no-MFA reasons", async () => {
  const s = await setup(),
    acc = await account(s, true),
    e = await employee();
  await grantAccountAccesses(f.db, s.actor, {
    accountId: acc.id,
    employeeIds: [e.id],
  });
  await f.db.employee.update({ where: { id: e.id }, data: { status: "LEFT" } });
  let row = (
    await listSoftwareAccounts(f.db, s.actor, {
      softwareId: s.software.id,
      review: "true",
    })
  ).rows[0];
  expect(row.reasons).toEqual(["DEPARTED", "SHARED_NO_MFA", "OVERDUE"]);
  await reviewSoftwareAccount(f.db, s.actor, acc.id);
  row = (
    await listSoftwareAccounts(f.db, s.actor, {
      softwareId: s.software.id,
      review: "true",
    })
  ).rows[0];
  expect(row.reasons).toEqual(["DEPARTED", "SHARED_NO_MFA"]);
  expect(row.priority).toBe(1);
});
it("revokes departure licenses and accesses atomically with durable individual and summary audits", async () => {
  const s = await setup(),
    acc = await account(s),
    e = await employee();
  await grantLicenses(f.db, s.actor, {
    subscriptionId: s.subscription.id,
    employeeIds: [e.id],
  });
  await grantAccountAccesses(f.db, s.actor, {
    accountId: acc.id,
    employeeIds: [e.id],
  });
  expect(
    await revokeEmployeeEntitlements(f.db, s.actor, {
      employeeId: e.id,
      kind: "all",
    }),
  ).toMatchObject({
    licenses: 1,
    accesses: 1,
    checklist: [
      expect.stringMatching(/^Licence · .+ · Standard$/),
      expect.stringMatching(/^Accès · .+ · account@example.invalid$/),
    ],
  });
  expect(
    await f.db.license.count({
      where: { employeeId: e.id, revokedAt: { not: null } },
    }),
  ).toBe(1);
  expect(
    await f.db.accountAccess.count({
      where: { employeeId: e.id, revokedAt: { not: null } },
    }),
  ).toBe(1);
  const audits = await f.db.auditLog.findMany({
    where: {
      userId: s.user.id,
      action: {
        in: [
          "LICENSE_REVOKED",
          "ACCOUNT_ACCESS_REVOKED",
          "EMPLOYEE_ENTITLEMENTS_REVOKED",
        ],
      },
    },
  });
  expect(audits).toHaveLength(3);
  expect(JSON.stringify(audits)).not.toContain("account@example.invalid");
});
it("keeps revoked history, rejects departed grants and audits CSV without content", async () => {
  const s = await setup(),
    e = await employee(),
    acc = await account(s);
  const l = await grantLicenses(f.db, s.actor, {
      subscriptionId: s.subscription.id,
      employeeIds: [e.id],
    }),
    a = await grantAccountAccesses(f.db, s.actor, {
      accountId: acc.id,
      employeeIds: [e.id],
    });
  await revokeLicenses(f.db, s.actor, { ids: l.ids });
  await revokeAccountAccesses(f.db, s.actor, { ids: a.ids });
  await f.db.employee.update({ where: { id: e.id }, data: { status: "LEFT" } });
  await expect(
    grantLicenses(f.db, s.actor, {
      subscriptionId: s.subscription.id,
      employeeIds: [e.id],
    }),
  ).rejects.toMatchObject({ code: "EMPLOYEE_UNAVAILABLE" });
  await expect(
    grantAccountAccesses(f.db, s.actor, {
      accountId: acc.id,
      employeeIds: [e.id],
    }),
  ).rejects.toMatchObject({ code: "EMPLOYEE_UNAVAILABLE" });
  await exportSubscriptions(f.db, s.actor, { q: s.software.id });
  await exportSoftwareAccounts(f.db, s.actor);
  const audits = JSON.stringify(
    await f.db.auditLog.findMany({
      where: { userId: s.user.id, action: { endsWith: "EXPORTED" } },
    }),
  );
  expect(audits).not.toContain("account@example.invalid");
  expect(audits).not.toContain(s.software.id);
});
it("keeps catalogue prices separate, refuses used deletion and stale edits", async () => {
  const s = await setup(),
    old = await f.db.softwarePlan.findUniqueOrThrow({
      where: { id: s.plan.id },
    });
  await mutatePlan(f.db, s.actor, {
    id: old.id,
    updatedAt: old.updatedAt.toISOString(),
    fields: {
      softwareId: s.software.id,
      name: old.name,
      billingCycle: "YEARLY",
      listPrice: "999.99",
    },
  });
  expect(
    (await subscriptionDetail(f.db, s.actor, s.subscription.id)).unitPrice,
  ).toBe("19.99");
  await expect(
    mutatePlan(f.db, s.actor, {
      id: old.id,
      updatedAt: old.updatedAt.toISOString(),
      fields: {
        softwareId: s.software.id,
        name: old.name,
        billingCycle: "MONTHLY",
      },
    }),
  ).rejects.toMatchObject({ code: "STALE_RECORD" });
  const soft = await f.db.software.findUniqueOrThrow({
    where: { id: s.software.id },
  });
  await expect(
    mutateSoftware(f.db, s.actor, {
      id: soft.id,
      updatedAt: soft.updatedAt.toISOString(),
      operation: "delete",
      fields: { name: soft.name },
    }),
  ).rejects.toMatchObject({ code: "REFERENCE_IN_USE" });
});
it("rolls back a mixed duplicate batch and allows an archived license to be reallocated", async () => {
  const s = await setup(5),
    a = await employee(),
    b = await employee();
  const first = await grantLicenses(f.db, s.actor, {
    subscriptionId: s.subscription.id,
    employeeIds: [a.id],
  });
  await expect(
    grantLicenses(f.db, s.actor, {
      subscriptionId: s.subscription.id,
      employeeIds: [b.id, a.id],
    }),
  ).rejects.toMatchObject({ code: "DUPLICATE_REFERENCE" });
  expect(
    await f.db.license.count({ where: { subscriptionId: s.subscription.id } }),
  ).toBe(1);
  await revokeLicenses(f.db, s.actor, { ids: first.ids });
  await grantLicenses(f.db, s.actor, {
    subscriptionId: s.subscription.id,
    employeeIds: [a.id],
  });
  expect(
    await f.db.license.count({ where: { subscriptionId: s.subscription.id } }),
  ).toBe(2);
});
it("uses organization only for costs and counts departed unrevoked seats", async () => {
  const s = await setup(),
    e = await employee();
  const org = await f.db.organization.create({ data: { name: randomUUID() } });
  await f.db.subscription.update({
    where: { id: s.subscription.id },
    data: { organizationId: org.id },
  });
  const l = await grantLicenses(f.db, s.actor, {
    subscriptionId: s.subscription.id,
    employeeIds: [e.id],
  });
  await f.db.employee.update({ where: { id: e.id }, data: { status: "LEFT" } });
  const r = await subscriptionDetail(f.db, s.actor, s.subscription.id);
  expect(r.departed).toBe(1);
  expect(r.costs.departedMonthly).toBe("19.99");
  await revokeLicenses(f.db, s.actor, { ids: l.ids });
  expect(
    (await subscriptionDetail(f.db, s.actor, s.subscription.id)).departed,
  ).toBe(0);
});
it("uses the same effective status and next renewal in filtering, sorting and CSV without writes", async () => {
  const s = await setup(),
    old = await f.db.subscription.findUniqueOrThrow({
      where: { id: s.subscription.id },
    });
  const list = await listSubscriptions(f.db, s.actor, {
    softwareId: s.software.id,
    status: "ACTIVE",
    sort: "nextRenewal",
  });
  expect(list.rows).toHaveLength(1);
  const detail = await subscriptionDetail(f.db, s.actor, s.subscription.id),
    csv = await exportSubscriptions(f.db, s.actor, {
      softwareId: s.software.id,
    });
  expect(csv).toContain(detail.nextRenewal!);
  expect(
    await f.db.subscription.findUniqueOrThrow({
      where: { id: s.subscription.id },
    }),
  ).toEqual(old);
  await f.db.subscription.update({
    where: { id: s.subscription.id },
    data: { endDate: new Date("2020-12-31") },
  });
  expect(
    (
      await listSubscriptions(f.db, s.actor, {
        softwareId: s.software.id,
        status: "EXPIRED",
      })
    ).rows,
  ).toHaveLength(1);
  expect(
    (
      await listSubscriptions(f.db, s.actor, {
        softwareId: s.software.id,
        status: "ACTIVE",
      })
    ).rows,
  ).toHaveLength(0);
});
it("keeps all review priorities ordered and blocks archival while access remains", async () => {
  const s = await setup(),
    acc = await account(s, true),
    e = await employee();
  await grantAccountAccesses(f.db, s.actor, {
    accountId: acc.id,
    employeeIds: [e.id],
  });
  await f.db.employee.update({ where: { id: e.id }, data: { status: "LEFT" } });
  for (const [identifier, isShared] of [
    ["shared", true],
    ["personal", false],
  ] as const)
    await mutateSoftwareAccount(f.db, s.actor, {
      fields: {
        softwareId: s.software.id,
        identifier,
        isShared,
        status: "ACTIVE",
        mfaEnabled: false,
      },
    });
  const rows = (
    await listSoftwareAccounts(f.db, s.actor, {
      softwareId: s.software.id,
      review: "true",
    })
  ).rows;
  expect(rows.map((r) => r.priority)).toEqual([1, 2, 3]);
  const old = await f.db.softwareAccount.findUniqueOrThrow({
    where: { id: acc.id },
  });
  await expect(
    mutateSoftwareAccount(f.db, s.actor, {
      id: acc.id,
      updatedAt: old.updatedAt.toISOString(),
      fields: {
        softwareId: s.software.id,
        identifier: old.identifier,
        isShared: true,
        status: "DELETED",
        mfaEnabled: false,
      },
    }),
  ).rejects.toMatchObject({ code: "ACCESSES_IN_USE" });
});
it("binds encrypted keys to their license and refuses account suspensions for grants", async () => {
  const s = await setup(),
    a = await employee(),
    b = await employee(),
    acc = await account(s);
  const { ids } = await grantLicenses(f.db, s.actor, {
    subscriptionId: s.subscription.id,
    employeeIds: [a.id, b.id],
  });
  const l = await f.db.license.findUniqueOrThrow({ where: { id: ids[0] } });
  await saveLicenseKey(f.db, s.actor, {
    id: l.id,
    updatedAt: l.updatedAt.toISOString(),
    value: "fixture-context-bound",
  });
  const stored = await f.db.license.findUniqueOrThrow({ where: { id: l.id } });
  await f.db.license.update({
    where: { id: ids[1] },
    data: { licenseKey: stored.licenseKey },
  });
  await expect(revealLicenseKey(f.db, s.actor, ids[1])).rejects.toThrow();
  expect(
    await f.db.auditLog.count({
      where: { entityId: ids[1], action: "LICENSE_KEY_REVEALED" },
    }),
  ).toBe(0);
  await f.db.softwareAccount.update({
    where: { id: acc.id },
    data: { status: "SUSPENDED" },
  });
  await expect(
    grantAccountAccesses(f.db, s.actor, {
      accountId: acc.id,
      employeeIds: [a.id],
    }),
  ).rejects.toMatchObject({ code: "ACCOUNT_INACTIVE" });
});
it.each(["ADMIN", "IT_MANAGER", "TECHNICIAN", "EMPLOYEE"] as const)(
  "checks all new capabilities for %s",
  (role) => {
    const u = { id: "u", role, isActive: true, employeeId: "e" };
    for (const [action, resource] of [
      ["subscriptions:export", "subscriptions"],
      ["licenses:export", "licenses"],
      ["accounts:export", "accounts"],
      ["accounts:review", "accounts"],
    ] as const)
      expect(can(u, action, resource)).toBe(
        role === "ADMIN" || role === "IT_MANAGER",
      );
  },
);
