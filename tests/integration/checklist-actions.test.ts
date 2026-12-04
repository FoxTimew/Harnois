import { randomUUID } from "node:crypto";
import { beforeEach, afterEach, it, expect } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { authFixture, type AuthFixture } from "../fixtures/auth";
import { checklistFixture, checklistIdentity } from "../fixtures/checklists";
import { executeChecklistAction } from "@/server/checklists/actions";
import {
  mutateChecklistItem,
  checklistDetail,
  mutateChecklist,
  launchChecklist,
} from "@/server/services/checklists";
import { actionSatisfiedSql } from "@/server/checklists/query";
import {
  realActionState,
  employeeActionState,
} from "@/server/checklists/state";
import { checklistActionKeys } from "@/lib/checklist-validation";
import { scanChecklistOverdue } from "@/server/checklists/overdue";
import {
  listChecklists,
  checklistMetrics,
} from "@/server/services/checklist-list";
import { transitionChecklistEmployee } from "@/server/services/checklist-employee-status";
import { exportChecklist } from "@/server/services/checklist-documents";
let f: AuthFixture;
beforeEach(() => {
  f = authFixture();
});
afterEach(async () => {
  await f.cleanup();
});
const tasks = (id: string) =>
  f.db.checklistItem.findMany({
    where: { checklistId: id },
    orderBy: { position: "asc" },
  });
async function resources(s: Awaited<ReturnType<typeof checklistFixture>>) {
  const category = await f.db.category.create({ data: { name: randomUUID() } });
  const equipment = await f.db.equipment.create({
    data: {
      categoryId: category.id,
      name: "Portable fictif",
      assetTag: randomUUID(),
      searchText: "portable fictif",
      status: "ASSIGNED",
    },
  });
  const assignment = await f.db.equipmentAssignment.create({
    data: { equipmentId: equipment.id, employeeId: s.employee.id },
  });
  const software = await f.db.software.create({
    data: { name: randomUUID(), searchText: "logiciel fictif" },
  });
  const plan = await f.db.softwarePlan.create({
    data: { name: "Offre", softwareId: software.id, billingCycle: "MONTHLY" },
  });
  const subscription = await f.db.subscription.create({
    data: {
      planId: plan.id,
      status: "ACTIVE",
      seats: 2,
      unitPrice: "10",
      billingCycle: "MONTHLY",
      startDate: new Date("2020-01-01"),
    },
  });
  const license = await f.db.license.create({
    data: { subscriptionId: subscription.id, employeeId: s.employee.id },
  });
  const account = await f.db.softwareAccount.create({
    data: {
      softwareId: software.id,
      identifier: "compte fictif",
      searchText: "compte fictif",
      status: "ACTIVE",
    },
  });
  const access = await f.db.accountAccess.create({
    data: { accountId: account.id, employeeId: s.employee.id },
  });
  return {
    equipment,
    assignment,
    software,
    subscription,
    license,
    account,
    access,
  };
}
it("executes all departure actions atomically, captures conditions and generates every vendor task", async () => {
  const s = await checklistFixture(f, {
      actions: [
        "RETURN_ALL_EQUIPMENT",
        "REVOKE_ALL_LICENSES",
        "REVOKE_ALL_ACCESSES",
        "DEACTIVATE_USER",
      ],
    }),
    r = await resources(s),
    target = await checklistIdentity(f, "EMPLOYEE");
  await f.db.user.update({
    where: { id: target.user.id },
    data: { employeeId: s.employee.id },
  });
  const [material, licenses, accesses, user] = await tasks(s.checklist.id);
  await expect(
    executeChecklistAction(f.db, s.actor, {
      id: material.id,
      version: 1,
      confirmed: true,
      returns: [{ assignmentId: r.assignment.id, operation: "return" }],
    }),
  ).rejects.toMatchObject({ code: "RETURN_CONDITION_REQUIRED" });
  expect(
    (
      await f.db.equipmentAssignment.findUniqueOrThrow({
        where: { id: r.assignment.id },
      })
    ).returnedAt,
  ).toBeNull();
  await executeChecklistAction(f.db, s.actor, {
    id: material.id,
    version: 1,
    confirmed: true,
    returns: [
      {
        assignmentId: r.assignment.id,
        operation: "return",
        conditionIn: "GOOD",
      },
    ],
  });
  for (const item of [licenses, accesses, user])
    await executeChecklistAction(f.db, s.actor, {
      id: item.id,
      version: 1,
      confirmed: true,
    });
  expect(
    await f.db.equipmentAssignment.count({
      where: { employeeId: s.employee.id, returnedAt: null },
    }),
  ).toBe(0);
  expect(
    await f.db.license.count({
      where: { employeeId: s.employee.id, revokedAt: null },
    }),
  ).toBe(0);
  expect(
    await f.db.accountAccess.count({
      where: { employeeId: s.employee.id, revokedAt: null },
    }),
  ).toBe(0);
  expect(
    (await f.db.user.findUniqueOrThrow({ where: { id: target.user.id } }))
      .isActive,
  ).toBe(false);
  expect(await f.db.session.count({ where: { userId: target.user.id } })).toBe(
    0,
  );
  const reminders = (await tasks(s.checklist.id)).filter(
    (i) => i.sourceLicenseId || i.sourceAccessId,
  );
  expect(reminders).toHaveLength(2);
  expect(reminders.every((i) => i.isRequired && !i.isDone)).toBe(true);
  expect(
    await f.db.auditLog.count({
      where: { entityId: s.checklist.id, action: "CHECKLIST_ACTION_EXECUTED" },
    }),
  ).toBe(4);
  expect((await checklistDetail(f.db, s.actor, s.checklist.id)).status).toBe(
    "IN_PROGRESS",
  );
  for (const i of reminders)
    await mutateChecklistItem(f.db, s.actor, {
      id: i.id,
      version: i.version,
      operation: "check",
    });
  expect((await checklistDetail(f.db, s.actor, s.checklist.id)).status).toBe(
    "DONE",
  );
});
it("rejects a stale bulk return and a forged assignment owner without partial changes", async () => {
  const s = await checklistFixture(f, { actions: ["RETURN_ALL_EQUIPMENT"] }),
    r = await resources(s),
    [item] = await tasks(s.checklist.id);
  await expect(
    executeChecklistAction(f.db, s.actor, {
      id: item.id,
      version: 1,
      confirmed: true,
      returns: [],
    }),
  ).rejects.toMatchObject({ code: "STALE_RECORD" });
  const other = await checklistFixture(f, {
      actions: ["RETURN_ALL_EQUIPMENT"],
    }),
    [otherItem] = await tasks(other.checklist.id);
  await expect(
    executeChecklistAction(f.db, other.actor, {
      id: otherItem.id,
      version: 1,
      confirmed: true,
      returns: [
        {
          assignmentId: r.assignment.id,
          operation: "return",
          conditionIn: "GOOD",
        },
      ],
    }),
  ).rejects.toMatchObject({ code: "STALE_RECORD" });
  expect(
    (
      await f.db.equipmentAssignment.findUniqueOrThrow({
        where: { id: r.assignment.id },
      })
    ).returnedAt,
  ).toBeNull();
});
it("shares the pure action policy with SQL for all eight actions and generated evidence", async () => {
  const s = await checklistFixture(f, {
      actions: [...checklistActionKeys, null],
    }),
    r = await resources(s),
    now = new Date("2026-12-04T12:00:00Z"),
    today = "2026-12-04";
  for (const evidence of [
    null,
    { ids: [r.assignment.id] },
    { ids: [r.license.id] },
    { ids: ["unrelated"] },
  ]) {
    await f.db.checklistItem.updateMany({
      where: { checklistId: s.checklist.id },
      data: { actionEvidence: evidence ?? Prisma.DbNull },
    });
    const state = await employeeActionState(f.db, s.employee.id, now);
    for (const item of await tasks(s.checklist.id)) {
      const [sql] = await f.db.$queryRaw<{ satisfied: boolean }[]>(
        Prisma.sql`SELECT ${actionSatisfiedSql(today, now)} AS satisfied FROM "ChecklistItem" i JOIN "Checklist" c ON c.id=i."checklistId" WHERE i.id=${item.id}`,
      );
      expect(sql.satisfied).toBe(
        realActionState(item.actionKey, item.actionEvidence, state).satisfied,
      );
    }
  }
});
it("filters pending own tasks in SQL and scans overdue events once per due date", async () => {
  const s = await checklistFixture(f),
    [a] = await tasks(s.checklist.id);
  await mutateChecklistItem(f.db, s.actor, {
    id: a.id,
    version: 1,
    operation: "assign",
    assigneeId: s.user.id,
  });
  const own = await listChecklists(f.db, s.actor, {
    employeeId: s.employee.id,
    mine: "true",
    late: "true",
  });
  expect(own.total).toBe(1);
  const first = await scanChecklistOverdue(
      f.db,
      new Date("2026-12-04T12:00:00Z"),
      s.checklist.id,
    ),
    second = await scanChecklistOverdue(
      f.db,
      new Date("2026-12-04T12:00:00Z"),
      s.checklist.id,
    );
  expect(first.emitted).toBe(2);
  expect(second.emitted).toBe(0);
  const names = await f.db.checklistEvent.findMany({
    where: { checklistId: s.checklist.id, type: "ITEM_OVERDUE" },
  });
  expect(
    names.every((e) =>
      JSON.stringify(e.metadata).includes("checklist.item_overdue"),
    ),
  ).toBe(true);
  expect((await checklistMetrics(f.db)).lateTasks).toBeGreaterThanOrEqual(2);
  await mutateChecklistItem(f.db, s.actor, {
    id: a.id,
    version: 2,
    operation: "check",
  });
  expect(
    (
      await listChecklists(f.db, s.actor, {
        employeeId: s.employee.id,
        mine: "true",
      })
    ).total,
  ).toBe(0);
});
it("requires explicit completed-checklist transition and preserves employee departure guards", async () => {
  const s = await checklistFixture(f, { actions: [null] }),
    [a] = await tasks(s.checklist.id);
  await expect(
    transitionChecklistEmployee(f.db, s.actor, {
      id: s.checklist.id,
      version: 1,
      employeeUpdatedAt: s.employee.updatedAt.toISOString(),
      confirmed: true,
    }),
  ).rejects.toMatchObject({ code: "STALE_RECORD" });
  await mutateChecklistItem(f.db, s.actor, {
    id: a.id,
    version: 1,
    operation: "check",
  });
  const row = await checklistDetail(f.db, s.actor, s.checklist.id);
  expect(
    (await f.db.employee.findUniqueOrThrow({ where: { id: s.employee.id } }))
      .status,
  ).toBe("OFFBOARDING");
  const report = await f.db.employee.create({
    data: {
      email: f.email(),
      firstName: "Autre",
      lastName: "Fictif",
      searchText: "autre fictif",
      status: "ACTIVE",
      managerId: s.employee.id,
    },
  });
  const input = {
    id: row.id,
    version: row.version,
    employeeUpdatedAt: row.employee.updatedAt.toISOString(),
    confirmed: true,
  };
  await expect(
    transitionChecklistEmployee(f.db, s.actor, input),
  ).rejects.toMatchObject({ code: "MANAGER_HAS_REPORTS" });
  await f.db.employee.update({
    where: { id: report.id },
    data: { managerId: null },
  });
  await transitionChecklistEmployee(f.db, s.actor, input);
  expect(
    (await f.db.employee.findUniqueOrThrow({ where: { id: s.employee.id } }))
      .status,
  ).toBe("LEFT");
});
it("rejects role-incompatible assignees and expired sensitive proof", async () => {
  const s = await checklistFixture(f, { actions: ["DEACTIVATE_USER"] }),
    [a] = await tasks(s.checklist.id),
    tech = await checklistIdentity(f, "TECHNICIAN");
  await expect(
    mutateChecklistItem(f.db, s.actor, {
      id: a.id,
      version: 1,
      operation: "assign",
      assigneeId: tech.user.id,
    }),
  ).rejects.toMatchObject({ code: "ASSIGNEE_FORBIDDEN" });
  await f.db.session.update({
    where: { id: s.actor.sessionId },
    data: { mfaVerifiedAt: new Date(Date.now() - 11 * 60000) },
  });
  await expect(
    executeChecklistAction(f.db, s.actor, {
      id: a.id,
      version: 1,
      confirmed: true,
    }),
  ).rejects.toMatchObject({ code: "REAUTHENTICATION_REQUIRED" });
});
it("blocks reopening into an already active scope and rejects forged evidence", async () => {
  const s = await checklistFixture(f, { actions: [null] }),
    [a] = await tasks(s.checklist.id);
  await expect(
    mutateChecklistItem(f.db, s.actor, {
      id: a.id,
      version: 1,
      operation: "check",
      actionEvidence: { ids: ["forged"] },
    }),
  ).rejects.toThrow();
  await mutateChecklistItem(f.db, s.actor, {
    id: a.id,
    version: 1,
    operation: "check",
  });
  const row = await checklistDetail(f.db, s.actor, s.checklist.id);
  await launchChecklist(f.db, s.actor, {
    templateId: s.template.id,
    employeeId: s.employee.id,
  });
  await expect(
    mutateChecklist(f.db, s.actor, {
      id: row.id,
      version: row.version,
      operation: "reopen",
      reason: "Nouvelle intervention",
      itemId: a.id,
    }),
  ).rejects.toMatchObject({ code: "ACTIVE_CHECKLIST_EXISTS" });
  expect(
    (await f.db.checklistItem.findUniqueOrThrow({ where: { id: a.id } }))
      .isDone,
  ).toBe(true);
});
it("audits PDF export and refuses it to EMPLOYEE", async () => {
  const s = await checklistFixture(f),
    employee = await checklistIdentity(f, "EMPLOYEE");
  const pdf = await exportChecklist(f.db, s.actor, s.checklist.id);
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(
    await f.db.auditLog.count({
      where: { entityId: s.checklist.id, action: "CHECKLIST_EXPORTED" },
    }),
  ).toBe(1);
  await expect(
    exportChecklist(f.db, employee.actor, s.checklist.id),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
});

it("executes all arrival grants for the server-owned employee and retains their evidence", async () => {
  const s = await checklistFixture(f, {
    type: "ONBOARDING",
    actions: [
      "ASSIGN_EQUIPMENT",
      "GRANT_LICENSES",
      "GRANT_ACCOUNT_ACCESSES",
      null,
    ],
  });
  const r = await resources(s),
    [equipment, license, access] = await tasks(s.checklist.id);
  await f.db.equipmentAssignment.update({
    where: { id: r.assignment.id },
    data: { returnedAt: new Date() },
  });
  await f.db.equipment.update({
    where: { id: r.equipment.id },
    data: { status: "IN_STOCK" },
  });
  await f.db.license.update({
    where: { id: r.license.id },
    data: { revokedAt: new Date() },
  });
  await f.db.accountAccess.update({
    where: { id: r.access.id },
    data: { revokedAt: new Date() },
  });
  await executeChecklistAction(f.db, s.actor, {
    id: equipment.id,
    version: 1,
    confirmed: true,
    assignments: [
      { equipmentId: r.equipment.id, kind: "PERMANENT", conditionOut: "GOOD" },
    ],
  });
  await executeChecklistAction(f.db, s.actor, {
    id: license.id,
    version: 1,
    confirmed: true,
    subscriptionId: r.subscription.id,
  });
  await executeChecklistAction(f.db, s.actor, {
    id: access.id,
    version: 1,
    confirmed: true,
    accountId: r.account.id,
  });
  const view = await checklistDetail(f.db, s.actor, s.checklist.id);
  expect(
    view.items
      .filter((i) => i.actionKey)
      .every((i) => i.done && i.real.satisfied),
  ).toBe(true);
  expect(view.state.assignments).toHaveLength(1);
  expect(view.state.licenses).toHaveLength(1);
  expect(view.state.accesses).toHaveLength(1);
  const assigned = await f.db.equipmentAssignment.findFirstOrThrow({
    where: { equipmentId: r.equipment.id, returnedAt: null },
  });
  await f.db.equipmentAssignment.update({
    where: { id: assigned.id },
    data: { returnedAt: new Date() },
  });
  expect(
    (await checklistDetail(f.db, s.actor, s.checklist.id)).items.find(
      (i) => i.id === equipment.id,
    ),
  ).toMatchObject({ done: false, discrepancy: true });
  const replacement = await f.db.equipmentAssignment.create({
    data: { equipmentId: r.equipment.id, employeeId: s.employee.id },
  });
  await mutateChecklistItem(f.db, s.actor, {
    id: equipment.id,
    version: 2,
    operation: "check",
  });
  const verified = await f.db.checklistItem.findUniqueOrThrow({
    where: { id: equipment.id },
  });
  expect(verified.actionEvidence).toMatchObject({ ids: [replacement.id] });
});

it("enforces the source CHECK on a direct insertion with two sources", async () => {
  const s = await checklistFixture(f),
    r = await resources(s);
  await expect(
    f.db.checklistItem.create({
      data: {
        checklistId: s.checklist.id,
        label: "Invalide",
        position: 100,
        sourceLicenseId: r.license.id,
        sourceAccessId: r.access.id,
      },
    }),
  ).rejects.toMatchObject({ code: "P2039" });
});

it("blocks a future departure and accepts explicit arrival activation without automatically changing status", async () => {
  const s = await checklistFixture(f, { type: "ONBOARDING", actions: [null] }),
    [a] = await tasks(s.checklist.id);
  await f.db.employee.update({
    where: { id: s.employee.id },
    data: { status: "ONBOARDING", endDate: null },
  });
  await mutateChecklistItem(f.db, s.actor, {
    id: a.id,
    version: 1,
    operation: "check",
  });
  const view = await checklistDetail(f.db, s.actor, s.checklist.id);
  expect(view.employee.status).toBe("ONBOARDING");
  await transitionChecklistEmployee(f.db, s.actor, {
    id: view.id,
    version: view.version,
    employeeUpdatedAt: view.employee.updatedAt.toISOString(),
    confirmed: true,
  });
  expect(
    (await f.db.employee.findUniqueOrThrow({ where: { id: s.employee.id } }))
      .status,
  ).toBe("ACTIVE");
  const departure = await checklistFixture(f, { actions: [null] }),
    [b] = await tasks(departure.checklist.id);
  await f.db.employee.update({
    where: { id: departure.employee.id },
    data: { endDate: new Date("2099-01-01") },
  });
  await mutateChecklistItem(f.db, departure.actor, {
    id: b.id,
    version: 1,
    operation: "check",
  });
  const done = await checklistDetail(
    f.db,
    departure.actor,
    departure.checklist.id,
  );
  await expect(
    transitionChecklistEmployee(f.db, departure.actor, {
      id: done.id,
      version: done.version,
      employeeUpdatedAt: done.employee.updatedAt.toISOString(),
      confirmed: true,
    }),
  ).rejects.toMatchObject({ code: "DEPARTURE_DATE_REQUIRED" });
});
it("requires explicit optional-task closure and rolls back an unconfirmed final check", async () => {
  const s = await checklistFixture(f),
    [required, optional] = await tasks(s.checklist.id);
  await f.db.checklistItem.update({
    where: { id: optional.id },
    data: { isRequired: false },
  });
  await expect(
    mutateChecklistItem(f.db, s.actor, {
      id: required.id,
      version: 1,
      operation: "check",
    }),
  ).rejects.toMatchObject({ code: "OPTIONAL_TASKS_REMAIN" });
  expect(
    (await f.db.checklistItem.findUniqueOrThrow({ where: { id: required.id } }))
      .isDone,
  ).toBe(false);
  await mutateChecklistItem(f.db, s.actor, {
    id: required.id,
    version: 1,
    operation: "check",
    confirmOptional: true,
  });
  const view = await checklistDetail(f.db, s.actor, s.checklist.id);
  expect(view.status).toBe("DONE");
  expect(view.items.find((i) => i.id === optional.id)?.done).toBe(false);
});
it.each([
  "INVITE_EMPLOYEE",
  "REVOKE_ALL_LICENSES",
  "REVOKE_ALL_ACCESSES",
] as const)(
  "refuses %s to a technician before any domain write",
  async (action) => {
    const s = await checklistFixture(f, { actions: [action] }),
      [item] = await tasks(s.checklist.id),
      tech = await checklistIdentity(f, "TECHNICIAN");
    await expect(
      executeChecklistAction(f.db, tech.actor, {
        id: item.id,
        version: 1,
        confirmed: true,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(
      (await f.db.checklistItem.findUniqueOrThrow({ where: { id: item.id } }))
        .version,
    ).toBe(1);
    expect(
      await f.db.checklistEvent.count({
        where: { itemId: item.id, type: "ACTION_EXECUTED" },
      }),
    ).toBe(0);
  },
);
