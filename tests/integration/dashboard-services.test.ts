import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { dashboardFixture } from "../fixtures/dashboard";
import { getDashboard } from "@/server/services/dashboard";
import { equipmentValuation } from "@/server/services/equipment-valuation";
import { listEquipment } from "@/server/services/equipment";
import { listInvoices } from "@/server/services/invoices";
import { listSubscriptions } from "@/server/services/subscriptions";
import {
  listOperationalSubscriptions,
  operationalSubscriptionDetail,
} from "@/server/services/operational-subscriptions";
import { listSoftwareAccounts } from "@/server/services/software-accounts";
import {
  listAssignments,
  assignmentContents,
  exportAssignments,
} from "@/server/services/assignments";
import { globalSearch } from "@/server/services/global-search";
import { mySpace } from "@/server/services/my-space";
import { CostDecimal } from "@/lib/subscription-costs";
import { normalizeSearch } from "@/lib/search-text";
import { addCivilDays } from "@/lib/date-only";
import { subscriptionOverview } from "@/server/services/subscription-overview";
import { mutateSoftware } from "@/server/services/software";
import { mutateSupplier } from "@/server/services/suppliers";
import { mutateSoftwareAccount } from "@/server/services/software-accounts";
import { mutateInvoice } from "@/server/services/invoices";
import * as operationalLog from "@/server/operations/log";
let f: ReturnType<typeof dashboardFixture>;
beforeEach(() => {
  f = dashboardFixture();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await f.cleanup();
});
it("logs only a numeric warning above 2000 subscriptions and never truncates the projection", async () => {
  const s = await f.scenario(),
    warning = vi
      .spyOn(operationalLog, "log")
      .mockImplementation(() => undefined);
  const ids = Array.from(
    { length: 1998 },
    (_, n) => s.org.id + "-threshold-" + n,
  );
  if (!f.records.has("Subscription")) f.records.set("Subscription", new Set());
  ids.forEach((id) => f.records.get("Subscription")!.add(id));
  await f.db.subscription.createMany({
    data: ids.map((id) => ({
      id,
      planId: s.plan.id,
      organizationId: s.org.id,
      seats: 1,
      unitPrice: "0",
      startDate: new Date(f.today),
    })),
  });
  expect(
    (await subscriptionOverview(f.db, f.today, s.org.id)).rows,
  ).toHaveLength(2000);
  expect(warning).not.toHaveBeenCalled();
  await f.db.subscription.create({
    data: {
      planId: s.plan.id,
      organizationId: s.org.id,
      seats: 1,
      unitPrice: "0",
      startDate: new Date(f.today),
    },
  });
  expect(
    (await subscriptionOverview(f.db, f.today, s.org.id)).rows,
  ).toHaveLength(2001);
  expect(warning).toHaveBeenCalledExactlyOnceWith(
    "warn",
    "DASHBOARD_SUBSCRIPTION_THRESHOLD",
    { count: 2001 },
  );
});
it("normalizes all new search fields on service writes and searches renamed parents without stale child copies", async () => {
  const s = await f.scenario(),
    { actor } = await f.identity();
  await mutateSupplier(f.db, actor, {
    id: s.supplier.id,
    updatedAt: s.supplier.updatedAt.toISOString(),
    name: f.prefix + " Réseau",
  });
  expect(
    (await f.db.supplier.findUniqueOrThrow({ where: { id: s.supplier.id } }))
      .searchText,
  ).toBe(normalizeSearch(f.prefix + " Réseau"));
  expect(
    (await globalSearch(f.db, actor, { q: "reseau" })).results.some(
      (r) => r.id === s.invoice.id,
    ),
  ).toBe(true);
  await mutateSoftware(f.db, actor, {
    id: s.software.id,
    updatedAt: s.software.updatedAt.toISOString(),
    fields: { name: f.prefix + " Créativité", vendor: "Éditeur" },
  });
  expect(
    (await globalSearch(f.db, actor, { q: "creativite" })).results.some(
      (r) => r.id === s.account.id,
    ),
  ).toBe(true);
  expect(
    (await f.db.software.findUniqueOrThrow({ where: { id: s.software.id } }))
      .searchText,
  ).toBe(normalizeSearch(f.prefix + " Créativité Éditeur"));
  await mutateSoftwareAccount(f.db, actor, {
    id: s.account.id,
    updatedAt: s.account.updatedAt.toISOString(),
    fields: {
      softwareId: s.software.id,
      identifier: "  ÉQUIPE ÉTÉ  ",
      isShared: true,
      mfaEnabled: false,
      status: "ACTIVE",
    },
  });
  expect(
    (
      await f.db.softwareAccount.findUniqueOrThrow({
        where: { id: s.account.id },
      })
    ).searchText,
  ).toBe("equipe ete");
  await mutateInvoice(f.db, actor, {
    id: s.invoice.id,
    updatedAt: s.invoice.updatedAt.toISOString(),
    fields: {
      number: "Été-" + f.prefix,
      supplierId: s.supplier.id,
      issueDate: f.today,
      amountExclTax: "100",
      taxAmount: "20",
      amountInclTax: "120",
    },
  });
  expect(
    (await f.db.invoice.findUniqueOrThrow({ where: { id: s.invoice.id } }))
      .searchText,
  ).toBe(normalizeSearch("Été-" + f.prefix));
  await expect(
    mutateSoftware(f.db, actor, {
      fields: { name: "Forbidden projection", searchText: "browser" },
    }),
  ).rejects.toThrow();
});
it("refuses exports over 10000 employees without truncation or audit success", async () => {
  const s = await f.scenario(),
    { actor } = await f.identity();
  const ids = Array.from(
    { length: 10000 },
    (_, n) => s.org.id + "-export-" + n,
  );
  if (!f.records.has("Employee")) f.records.set("Employee", new Set());
  ids.forEach((id) => f.records.get("Employee")!.add(id));
  await f.db.employee.createMany({
    data: ids.map((id) => ({
      id,
      email: id + "@example.invalid",
      firstName: "Volume",
      lastName: "Export",
      searchText: "volume export",
      organizationId: s.org.id,
      status: "ACTIVE" as const,
    })),
  });
  await expect(
    exportAssignments(f.db, actor, { organizationId: s.org.id }),
  ).rejects.toMatchObject({ code: "EXPORT_LIMIT", status: 422 });
  expect(
    await f.db.auditLog.count({
      where: { userId: actor.userId, action: "ASSIGNMENTS_EXPORTED" },
    }),
  ).toBe(0);
});
it("matches every indicator on known data including cancelled invoices, missing value, expired occupied seats, late loan and renewal today", async () => {
  const { actor } = await f.identity(),
    before = await getDashboard(f.db, actor, {}, f.today),
    s = await f.scenario();
  const d = await getDashboard(f.db, actor, {}, f.today),
    scoped = await getDashboard(
      f.db,
      actor,
      { organizationId: s.org.id },
      f.today,
    );
  expect(d.park.total - before.park.total).toBe(2);
  expect(d.park.warranty - before.park.warranty).toBe(1);
  expect(d.park.categories.find((r) => r.id === s.category.id)?.count).toBe(2);
  expect(
    d.park.statuses.find((r) => r.status === "ASSIGNED")!.count -
      (before.park.statuses.find((r) => r.status === "ASSIGNED")?.count ?? 0),
  ).toBe(1);
  expect(scoped.assignments).toEqual({ departed: 1, lateLoans: 1 });
  expect(scoped.review).toEqual({
    total: 1,
    departed: 1,
    shared: 1,
    overdue: 1,
  });
  expect(scoped.financial!.costs).toEqual({
    annual: "360",
    monthly: "30",
    departedAnnual: "120",
    departedMonthly: "10",
    oneTime: "0",
  });
  expect(
    scoped.subscriptions.rows.find((r) => r.id === s.sub.id),
  ).toMatchObject({
    used: 2,
    departed: 1,
    available: 1,
    renewal60: true,
    nextRenewal: f.today,
  });
  expect(
    scoped.subscriptions.rows.find((r) => r.id === s.expired.id),
  ).toMatchObject({
    status: "EXPIRED",
    used: 1,
    available: 0,
    full: true,
    usable: false,
  });
  expect(
    new CostDecimal(d.financial!.valuation.purchase)
      .minus(before.financial!.valuation.purchase)
      .toString(),
  ).toBe("1200");
  expect(
    new CostDecimal(d.financial!.valuation.net)
      .minus(before.financial!.valuation.net)
      .toString(),
  ).toBe("1200");
  expect(
    d.financial!.valuation.notEvaluable -
      before.financial!.valuation.notEvaluable,
  ).toBe(1);
  expect(
    d.financial!.invoices.overdueCount -
      before.financial!.invoices.overdueCount,
  ).toBe(1);
  expect(
    new CostDecimal(d.financial!.invoices.overdueTtc)
      .minus(before.financial!.invoices.overdueTtc)
      .toString(),
  ).toBe("120");
  const total = (months: { amount: string }[]) =>
    months.reduce((sum, m) => sum.plus(m.amount), new CostDecimal(0));
  expect(
    total(d.financial!.invoices.months)
      .minus(total(before.financial!.invoices.months))
      .toString(),
  ).toBe("100");
  expect(d.financial!.invoices.months).toHaveLength(12);
});
it.each([
  ["2024-01-01", "1200"],
  ["2025-07-02", "600"],
  ["2027-01-01", "0"],
  ["2028-01-01", "0"],
])("SQL numeric depreciation at %s is %s", async (today, value) => {
  const s = await f.scenario();
  await f.db.equipment.update({
    where: { id: s.equipment.id },
    data: { purchaseDate: new Date("2024-01-01"), depreciationMonths: 36 },
  });
  const v = equipmentValuation(today),
    row = await f.db.$queryRaw<{ value: string }[]>(
      Prisma.sql`SELECT (${v.net})::text AS value FROM "Equipment" e WHERE e.id=${s.equipment.id} AND ${v.eligible}`,
    );
  expect(new CostDecimal(row[0].value).toString()).toBe(value);
});
it("organization filters only scoped indicators; shared accounts are not additive and departed access stays in its own organization", async () => {
  const { actor } = await f.identity(),
    s = await f.scenario(),
    a = await getDashboard(f.db, actor, { organizationId: s.org.id }),
    b = await getDashboard(f.db, actor, { organizationId: s.otherOrg.id });
  expect(a.park).toEqual(b.park);
  expect(a.financial!.valuation).toEqual(b.financial!.valuation);
  expect(a.financial!.invoices).toEqual(b.financial!.invoices);
  expect(b.assignments).toEqual({ departed: 0, lateLoans: 0 });
  expect(b.review).toEqual({ total: 1, departed: 0, shared: 1, overdue: 1 });
  expect(b.financial!.costs.oneTime).toBe("250");
  expect(b.financial!.costs.monthly).toBe("0");
  expect(
    (
      await listSoftwareAccounts(f.db, actor, {
        organizationId: s.otherOrg.id,
        reviewReason: "DEPARTED",
      })
    ).total,
  ).toBe(0);
});
it("TECHNICIAN receives no finances and does not issue financial SQL in dashboard/search/overview/operational subscriptions", async () => {
  const s = await f.scenario(),
    { actor } = await f.identity("TECHNICIAN"),
    sql: string[] = [];
  const db = f.db.$extends({
    query: {
      $queryRaw({ args, query }) {
        sql.push(JSON.stringify(args));
        return query(args);
      },
    },
  }) as unknown as PrismaClient;
  const d = await getDashboard(db, actor),
    a = await listAssignments(db, actor, { organizationId: s.org.id }),
    search = await globalSearch(db, actor, { q: f.prefix }),
    sub = await operationalSubscriptionDetail(db, actor, s.sub.id);
  expect(d).not.toHaveProperty("financial");
  expect(d.subscriptions).not.toHaveProperty("costs");
  for (const payload of [d, a, search, sub])
    expect(JSON.stringify(payload)).not.toMatch(
      /unitPrice|purchasePrice|amountExclTax|amountInclTax|licenseKey|contractRef|passwordManagerLocation|"costs"|"notes"/,
    );
  expect(sql.join("\n")).not.toMatch(
    /unitPrice|purchasePrice|"Invoice"|amountExclTax|contractRef|licenseKey/,
  );
  expect(search.results.some((r) => r.type === "invoices")).toBe(false);
  await expect(listSubscriptions(f.db, actor)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await expect(
    listEquipment(f.db, actor, { valuation: "eligible" }),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
});
it("EMPLOYEE search is scoped in SQL, exact inventory never bypasses ownership, and overview is forbidden", async () => {
  const s = await f.scenario(),
    { actor } = await f.identity("EMPLOYEE", s.emp.id);
  const search = await globalSearch(f.db, actor, { q: f.prefix });
  expect(
    search.results.filter((r) => r.type === "employees").map((r) => r.id),
  ).toEqual([s.emp.id]);
  expect(
    search.results.filter((r) => r.type === "equipment").map((r) => r.id),
  ).toEqual([s.loan.id]);
  expect(search.results.some((r) => r.type === "invoices")).toBe(false);
  expect(
    (await globalSearch(f.db, actor, { q: s.equipment.assetTag })).exactHref,
  ).toBeNull();
  expect(
    (await globalSearch(f.db, actor, { q: s.loan.assetTag })).exactHref,
  ).toBe("/equipment/" + s.loan.id);
  expect(
    (await globalSearch(f.db, actor, { q: String(s.loan.inventoryNumber) }))
      .exactHref,
  ).toBe("/equipment/" + s.loan.id);
  await expect(listAssignments(f.db, actor, {})).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await expect(
    assignmentContents(f.db, actor, {
      employeeId: s.emp.id,
      kind: "equipment",
    }),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  const home = await mySpace(f.db, actor, { softwareId: s.software.id });
  expect(home.equipment.map((r) => r.equipment.id)).toEqual([s.loan.id]);
  expect(home.accounts).toHaveLength(1);
  await f.db.user.update({
    where: { id: actor.userId },
    data: { employeeId: null },
  });
  expect((await globalSearch(f.db, actor, { q: f.prefix })).results).toEqual(
    [],
  );
  expect((await mySpace(f.db, actor)).linked).toBe(false);
});
it("tile filters match list totals and unit counts, including exact category and inclusive renewal windows", async () => {
  const { actor } = await f.identity(),
    s = await f.scenario(),
    d = await getDashboard(f.db, actor, { organizationId: s.org.id }),
    organizationId = s.org.id;
  expect(
    (await listEquipment(f.db, actor, { organizationId, departed: "true" }))
      .total,
  ).toBe(d.assignments.departed);
  expect(
    (await listEquipment(f.db, actor, { organizationId, lateLoan: "true" }))
      .total,
  ).toBe(d.assignments.lateLoans);
  expect((await listEquipment(f.db, actor, { warranty: "soon" })).total).toBe(
    d.park.warranty,
  );
  expect(
    (
      await listEquipment(f.db, actor, {
        categoryId: s.category.id,
        categoryExact: "true",
      })
    ).total,
  ).toBe(2);
  for (const status of d.park.statuses)
    expect(
      (await listEquipment(f.db, actor, { status: status.status })).total,
    ).toBe(status.count);
  expect(
    (await listEquipment(f.db, actor, { valuation: "eligible" })).total,
  ).toBe(d.financial!.valuation.count);
  expect(
    (await listEquipment(f.db, actor, { valuation: "missing" })).total,
  ).toBe(d.financial!.valuation.notEvaluable);
  expect((await listInvoices(f.db, actor, { overdue: "true" })).total).toBe(
    d.financial!.invoices.overdueCount,
  );
  for (const [filter, count] of [
    ["DEPARTED", d.review.departed],
    ["SHARED_NO_MFA", d.review.shared],
    ["OVERDUE", d.review.overdue],
  ] as const)
    expect(
      (
        await listSoftwareAccounts(f.db, actor, {
          organizationId,
          review: "true",
          reviewReason: filter,
        })
      ).total,
    ).toBe(count);
  expect(
    (
      await listOperationalSubscriptions(f.db, actor, {
        organizationId,
        capacity: "available",
      })
    ).available,
  ).toBe(1);
  expect(
    (await listSubscriptions(f.db, actor, { organizationId, capacity: "full" }))
      .total,
  ).toBe(1);
  expect(
    (
      await listSubscriptions(f.db, actor, {
        organizationId,
        renewalDays: "60",
      })
    ).total,
  ).toBe(d.subscriptions.rows.filter((s) => s.renewal60).length);
  expect(
    (await listSubscriptions(f.db, actor, { organizationId, current: "true" }))
      .totals.monthly,
  ).toBe(d.financial!.costs.monthly);
});
it("assignment counts avoid join multiplication and include expired occupied licenses; filters and details are bounded", async () => {
  const { actor } = await f.identity(),
    s = await f.scenario(),
    row = (await listAssignments(f.db, actor, { organizationId: s.org.id }))
      .rows[0];
  expect(row).toMatchObject({
    id: s.emp.id,
    equipment: 1,
    licenses: 1,
    accounts: 1,
  });
  expect(
    (
      await listAssignments(f.db, actor, {
        organizationId: s.org.id,
        noEquipment: "true",
      })
    ).total,
  ).toBe(0);
  expect(
    (
      await listAssignments(f.db, actor, {
        organizationId: s.org.id,
        noLicense: "true",
      })
    ).total,
  ).toBe(0);
  expect(
    (
      await listAssignments(f.db, actor, {
        locationId: s.location.id,
        departmentId: s.department.id,
      })
    ).total,
  ).toBe(1);
  await f.db.license.create({
    data: { subscriptionId: s.expired.id, employeeId: s.emp.id },
  });
  const detail = await assignmentContents(f.db, actor, {
    employeeId: s.emp.id,
    kind: "licenses",
  });
  expect(detail.items).toHaveLength(2);
  expect(detail.items.some((r) => r.detail?.includes("inactive"))).toBe(true);
});
it.each(["ADMIN", "IT_MANAGER", "TECHNICIAN", "EMPLOYEE"] as const)(
  "assignment export %s enforces rights and audits filters/count without search text",
  async (role) => {
    const s = await f.scenario(),
      { actor } = await f.identity(role, s.emp.id),
      q = { organizationId: s.org.id, q: "Céline" };
    if (role === "EMPLOYEE" || role === "TECHNICIAN") {
      await expect(exportAssignments(f.db, actor, q)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      return;
    }
    const csv = await exportAssignments(f.db, actor, q);
    expect(csv).toContain(s.loan.assetTag);
    expect(csv).toContain(s.account.identifier);
    expect(csv).not.toContain("1200");
    const audit = await f.db.auditLog.findFirst({
      where: { userId: actor.userId, action: "ASSIGNMENTS_EXPORTED" },
    });
    expect(audit?.changes).toMatchObject({
      count: 1,
      filters: { organizationId: s.org.id, searchUsed: true },
    });
    expect(JSON.stringify(audit?.changes)).not.toContain("Céline");
  },
);
it("accent-insensitive search is limited to five per type, literal wildcard escaped, and reads never add audit records", async () => {
  const { actor } = await f.identity(),
    s = await f.scenario();
  for (let n = 0; n < 7; n++)
    await f.db.software.create({
      data: {
        name: f.prefix + " Recherche " + n,
        searchText: normalizeSearch(f.prefix + " Recherche " + n),
      },
    });
  expect(
    (await globalSearch(f.db, actor, { q: f.prefix })).results.filter(
      (r) => r.type === "software",
    ),
  ).toHaveLength(5);
  expect(
    (await globalSearch(f.db, actor, { q: "energie" })).results.some(
      (r) => r.id === s.invoice.id,
    ),
  ).toBe(true);
  expect(
    (await globalSearch(f.db, actor, { q: "celine" })).results.some(
      (r) => r.id === s.emp.id,
    ),
  ).toBe(true);
  expect((await globalSearch(f.db, actor, { q: "%%" })).results).toEqual([]);
  expect(await f.db.auditLog.count({ where: { userId: actor.userId } })).toBe(
    0,
  );
});
it("read freshness and future/retired/lost valuation conventions are preserved", async () => {
  const { actor } = await f.identity(),
    s = await f.scenario(),
    d = await getDashboard(f.db, actor);
  await f.db.equipment.update({
    where: { id: s.equipment.id },
    data: { status: "LOST" },
  });
  const lost = await getDashboard(f.db, actor);
  expect(lost.financial!.valuation.purchase).toBe(
    d.financial!.valuation.purchase,
  );
  await f.db.equipment.update({
    where: { id: s.equipment.id },
    data: { purchaseDate: new Date(addCivilDays(f.today, 1)) },
  });
  const future = await getDashboard(f.db, actor);
  expect(future.financial!.valuation.notEvaluable).toBe(
    d.financial!.valuation.notEvaluable + 1,
  );
  await f.db.equipment.update({
    where: { id: s.equipment.id },
    data: { status: "RETIRED" },
  });
  const retired = await getDashboard(f.db, actor);
  expect(retired.financial!.valuation.notEvaluable).toBe(
    d.financial!.valuation.notEvaluable,
  );
  expect(retired.park.warranty).toBe(d.park.warranty - 1);
});
