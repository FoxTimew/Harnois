import { beforeEach, afterEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { authFixture, type AuthFixture } from "../fixtures/auth";
import { checklistFixture, checklistIdentity } from "../fixtures/checklists";
import {
  saveChecklistTemplate,
  checklistTemplateDetail,
} from "@/server/services/checklist-templates";
import {
  launchChecklist,
  mutateChecklistItem,
  mutateChecklist,
  checklistDetail,
} from "@/server/services/checklists";
import { executeChecklistAction } from "@/server/checklists/actions";
import { seedChecklists } from "../../prisma/checklist-seed-data";
import { grantLicenses, revokeLicenses } from "@/server/services/licenses";
let f: AuthFixture;
beforeEach(() => {
  f = authFixture();
});
afterEach(async () => {
  await f.cleanup();
});
const items = (id: string) =>
  f.db.checklistItem.findMany({
    where: { checklistId: id },
    orderBy: { position: "asc" },
  });
it("snapshots templates and archives removed items without changing running tasks", async () => {
  const s = await checklistFixture(f),
    before = await items(s.checklist.id);
  await saveChecklistTemplate(f.db, s.actor, {
    ...s.fields,
    id: s.template.id,
    version: 1,
    items: [{ label: "Nouveau texte", isRequired: true }],
  });
  expect(await items(s.checklist.id)).toEqual(before);
  expect(
    await f.db.checklistTemplateItem.count({
      where: { templateId: s.template.id, isActive: false },
    }),
  ).toBe(2);
  await expect(
    saveChecklistTemplate(f.db, s.actor, {
      ...s.fields,
      id: s.template.id,
      version: 1,
    }),
  ).rejects.toMatchObject({ code: "STALE_RECORD" });
});
it("refuses concurrent arrivals and allows OTHER only for different templates", async () => {
  const s = await checklistFixture(f, { type: "ONBOARDING" });
  await expect(
    launchChecklist(f.db, s.actor, {
      employeeId: s.employee.id,
      templateId: s.template.id,
    }),
  ).rejects.toMatchObject({ code: "ACTIVE_CHECKLIST_EXISTS" });
  const t = await saveChecklistTemplate(f.db, s.actor, {
    ...s.fields,
    name: randomUUID(),
    type: "OTHER",
  });
  const results = await Promise.allSettled(
    [1, 2].map(() =>
      launchChecklist(f.db, s.actor, {
        employeeId: s.employee.id,
        templateId: t.id,
      }),
    ),
  );
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const t2 = await saveChecklistTemplate(f.db, s.actor, {
    ...s.fields,
    name: randomUUID(),
    type: "OTHER",
  });
  await expect(
    launchChecklist(f.db, s.actor, {
      employeeId: s.employee.id,
      templateId: t2.id,
    }),
  ).resolves.toHaveProperty("id");
});
it("checks concurrently without losing history, requires reasons and automatically completes", async () => {
  const s = await checklistFixture(f),
    [a, b] = await items(s.checklist.id);
  const results = await Promise.allSettled(
    [1, 2].map(() =>
      mutateChecklistItem(f.db, s.actor, {
        operation: "check",
        id: a.id,
        version: 1,
      }),
    ),
  );
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(
    await f.db.checklistEvent.count({
      where: { itemId: a.id, type: "ITEM_CHECKED" },
    }),
  ).toBe(1);
  await expect(
    mutateChecklistItem(f.db, s.actor, {
      operation: "uncheck",
      id: a.id,
      version: 2,
      reason: "",
    }),
  ).rejects.toThrow();
  const concurrent = await Promise.allSettled([
    mutateChecklistItem(f.db, s.actor, {
      operation: "uncheck",
      id: a.id,
      version: 2,
      reason: "À reprendre",
    }),
    mutateChecklistItem(f.db, s.actor, {
      operation: "comment",
      id: a.id,
      version: 2,
      message: "Commentaire privé du journal",
    }),
  ]);
  expect(concurrent.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const current = await f.db.checklistItem.findUniqueOrThrow({
    where: { id: a.id },
  });
  if (!current.isDone)
    await mutateChecklistItem(f.db, s.actor, {
      operation: "check",
      id: a.id,
      version: current.version,
    });
  await mutateChecklistItem(f.db, s.actor, {
    operation: "check",
    id: b.id,
    version: 1,
  });
  expect(
    (await f.db.checklist.findUniqueOrThrow({ where: { id: s.checklist.id } }))
      .status,
  ).toBe("DONE");
  expect(
    JSON.stringify(
      await f.db.auditLog.findMany({ where: { entityId: s.checklist.id } }),
    ),
  ).not.toContain("Commentaire privé");
});
it("cancels only with reason, preserves closed history and requires explicit reopening", async () => {
  const s = await checklistFixture(f, { actions: [null] }),
    [a] = await items(s.checklist.id);
  await mutateChecklistItem(f.db, s.actor, {
    operation: "check",
    id: a.id,
    version: 1,
  });
  let row = await f.db.checklist.findUniqueOrThrow({
    where: { id: s.checklist.id },
  });
  await expect(
    mutateChecklistItem(f.db, s.actor, {
      operation: "comment",
      id: a.id,
      version: 2,
      message: "Après clôture",
    }),
  ).rejects.toMatchObject({ code: "CHECKLIST_CLOSED" });
  await mutateChecklist(f.db, s.actor, {
    operation: "reopen",
    id: row.id,
    version: row.version,
    itemId: a.id,
    reason: "Nouvelle intervention",
  });
  row = await f.db.checklist.findUniqueOrThrow({ where: { id: row.id } });
  await expect(
    mutateChecklist(f.db, s.actor, {
      operation: "cancel",
      id: row.id,
      version: row.version,
      reason: "",
    }),
  ).rejects.toThrow();
  await mutateChecklist(f.db, s.actor, {
    operation: "cancel",
    id: row.id,
    version: row.version,
    reason: "Départ reporté",
  });
  expect(
    (await f.db.checklist.findUniqueOrThrow({ where: { id: row.id } })).status,
  ).toBe("CANCELLED");
  expect(
    await f.db.checklistEvent.count({
      where: { checklistId: row.id, type: "COMPLETED" },
    }),
  ).toBe(1);
});
it("replanning changes only pending relative tasks and uses the employee date", async () => {
  const s = await checklistFixture(f),
    [a, b] = await items(s.checklist.id);
  await mutateChecklistItem(f.db, s.actor, {
    operation: "check",
    id: a.id,
    version: 1,
  });
  await f.db.employee.update({
    where: { id: s.employee.id },
    data: { endDate: new Date("2027-03-28") },
  });
  const view = await checklistDetail(f.db, s.actor, s.checklist.id);
  expect(view.dateChanged).toBe(true);
  await mutateChecklist(f.db, s.actor, {
    operation: "reschedule",
    id: view.id,
    version: view.version,
    referenceDate: "2027-03-28",
  });
  const rows = await items(view.id);
  expect(
    rows
      .find((i) => i.id === a.id)
      ?.dueDate?.toISOString()
      .slice(0, 10),
  ).toBe("2026-02-01");
  expect(
    rows
      .find((i) => i.id === b.id)
      ?.dueDate?.toISOString()
      .slice(0, 10),
  ).toBe("2027-03-28");
});
it("preserves personalized defaults, including names and inactive items", async () => {
  const rollback = new Error("ROLLBACK");
  await expect(
    f.db.$transaction(async (tx) => {
      await seedChecklists(tx);
      const t = await tx.checklistTemplate.findUniqueOrThrow({
        where: { seedKey: "harnois-onboarding-v1" },
        include: { items: true },
      });
      await tx.checklistTemplate.update({
        where: { id: t.id },
        data: { name: "Personnalisé " + randomUUID(), isActive: false },
      });
      await tx.checklistTemplateItem.update({
        where: { id: t.items[0].id },
        data: { label: "Personnalisé", isActive: false },
      });
      const before = await tx.checklistTemplate.findUnique({
        where: { id: t.id },
        include: { items: true },
      });
      await seedChecklists(tx);
      expect(
        await tx.checklistTemplate.findUnique({
          where: { id: t.id },
          include: { items: true },
        }),
      ).toEqual(before);
      throw rollback;
    }),
  ).rejects.toBe(rollback);
});
it.each(["TECHNICIAN", "EMPLOYEE"] as const)(
  "enforces domain boundaries for %s",
  async (role) => {
    const s = await checklistFixture(f, { actions: [null, "DEACTIVATE_USER"] }),
      other = await checklistIdentity(f, role),
      [manual, action] = await items(s.checklist.id);
    if (role === "TECHNICIAN")
      await mutateChecklistItem(f.db, other.actor, {
        operation: "check",
        id: manual.id,
        version: 1,
      });
    else
      await expect(
        checklistDetail(f.db, other.actor, s.checklist.id),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      executeChecklistAction(f.db, other.actor, {
        id: action.id,
        version: 1,
        confirmed: true,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      checklistTemplateDetail(f.db, other.actor, s.template.id),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  },
);
async function software(s: Awaited<ReturnType<typeof checklistFixture>>) {
  const software = await f.db.software.create({
    data: { name: randomUUID(), searchText: "fixture" },
  });
  const plan = await f.db.softwarePlan.create({
    data: {
      softwareId: software.id,
      name: "Standard",
      billingCycle: "MONTHLY",
    },
  });
  const subscription = await f.db.subscription.create({
    data: {
      planId: plan.id,
      status: "ACTIVE",
      seats: 10,
      unitPrice: "10",
      billingCycle: "MONTHLY",
      startDate: new Date("2020-01-01"),
    },
  });
  const granted = await grantLicenses(f.db, s.actor, {
    subscriptionId: subscription.id,
    employeeIds: [s.employee.id],
  });
  return { software, subscription, licenseId: granted.ids[0] };
}
it("serializes a checklist departure with a unitary license revoke without duplicate reminders", async () => {
  const s = await checklistFixture(f, {
      actions: ["REVOKE_ALL_LICENSES", null],
    }),
    r = await software(s),
    [item] = await items(s.checklist.id);
  const results = await Promise.allSettled([
    executeChecklistAction(f.db, s.actor, {
      id: item.id,
      version: 1,
      confirmed: true,
    }),
    revokeLicenses(f.db, s.actor, { ids: [r.licenseId] }),
  ]);
  expect(results.every((r) => r.status === "fulfilled")).toBe(true);
  expect(
    await f.db.license.count({
      where: { employeeId: s.employee.id, revokedAt: null },
    }),
  ).toBe(0);
  expect(
    await f.db.checklistItem.count({
      where: { checklistId: s.checklist.id, sourceLicenseId: r.licenseId },
    }),
  ).toBe(1);
  expect(
    (await f.db.checklistItem.findUniqueOrThrow({ where: { id: item.id } }))
      .isDone,
  ).toBe(true);
});
it("rejects false completion, shows changed reality and retains historical DONE", async () => {
  const s = await checklistFixture(f, { actions: ["REVOKE_ALL_LICENSES"] }),
    r = await software(s),
    [item] = await items(s.checklist.id);
  await expect(
    mutateChecklistItem(f.db, s.actor, {
      operation: "check",
      id: item.id,
      version: 1,
    }),
  ).rejects.toMatchObject({ code: "ACTION_INCOMPLETE" });
  await executeChecklistAction(f.db, s.actor, {
    id: item.id,
    version: 1,
    confirmed: true,
  });
  const reminder = (await items(s.checklist.id)).find(
    (i) => i.sourceLicenseId,
  )!;
  await mutateChecklistItem(f.db, s.actor, {
    operation: "check",
    id: reminder.id,
    version: 1,
  });
  await grantLicenses(f.db, s.actor, {
    subscriptionId: r.subscription.id,
    employeeIds: [s.employee.id],
  });
  const detail = await checklistDetail(f.db, s.actor, s.checklist.id);
  expect(detail.status).toBe("DONE");
  expect(detail.items.find((i) => i.id === item.id)).toMatchObject({
    done: true,
    discrepancy: true,
  });
});
it("commits invitations before email, leaves failures pending and never exposes a token", async () => {
  const s = await checklistFixture(f, { actions: ["INVITE_EMPLOYEE", null] }),
    [item] = await items(s.checklist.id);
  await expect(
    executeChecklistAction(
      f.db,
      s.actor,
      { id: item.id, version: 1, confirmed: true },
      async () => {
        expect(
          await f.db.invitation.count({ where: { employeeId: s.employee.id } }),
        ).toBe(1);
        throw new Error("Transport unavailable");
      },
    ),
  ).rejects.toThrow("Transport unavailable");
  expect(
    (await f.db.checklistItem.findUniqueOrThrow({ where: { id: item.id } }))
      .isDone,
  ).toBe(false);
  const result = await executeChecklistAction(
    f.db,
    s.actor,
    { id: item.id, version: 2, confirmed: true },
    async () => {},
  );
  expect(Object.keys(result)).toEqual(["id"]);
  expect(
    (await f.db.checklistItem.findUniqueOrThrow({ where: { id: item.id } }))
      .isDone,
  ).toBe(true);
  expect(
    await f.db.invitation.count({
      where: { employeeId: s.employee.id, revokedAt: { not: null } },
    }),
  ).toBe(1);
});
