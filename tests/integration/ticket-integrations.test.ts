import { beforeEach, afterEach, it, expect } from "vitest";
import { authFixture, type AuthFixture } from "../fixtures/auth";
import {
  ticketEmployee,
  ticketIdentity,
  ticketFields,
} from "../fixtures/tickets";
import {
  createTicket,
  addTicketComment,
  listTickets,
  ticketOptions,
  ticketDetail,
  assignTicket,
} from "@/server/services/tickets";
import { globalSearch } from "@/server/services/global-search";
import { getDashboard } from "@/server/services/dashboard";
import { visibleNavigation } from "@/server/auth/navigation";
let f: AuthFixture;
beforeEach(() => {
  f = authFixture();
});
afterEach(async () => {
  await f.cleanup();
});
async function setup() {
  const emp = await ticketEmployee(f),
    other = await ticketEmployee(f);
  const actor = await ticketIdentity(f, "EMPLOYEE", emp.id),
    it = await ticketIdentity(f, "TECHNICIAN");
  const own = await createTicket(f.db, actor, ticketFields);
  const foreign = await createTicket(f.db, it, {
    ...ticketFields,
    requesterId: other.id,
  });
  return { emp, other, actor, it, own, foreign };
}
it("searches exact ticket numbers and normalized titles with SQL ownership filtering", async () => {
  const s = await setup();
  expect(
    (await globalSearch(f.db, s.actor, { q: "#" + s.own.number })).exactHref,
  ).toBe("/tickets/" + s.own.id);
  expect(
    (await globalSearch(f.db, s.actor, { q: "#" + s.foreign.number })).results,
  ).toEqual([]);
  expect(
    (await globalSearch(f.db, s.actor, { q: "ecran" })).results
      .filter((r) => r.type === "tickets")
      .map((r) => r.id),
  ).toEqual([s.own.id]);
  expect(
    (await globalSearch(f.db, s.it, { q: "ecran" })).results.filter(
      (r) => r.type === "tickets",
    ),
  ).toHaveLength(2);
  await addTicketComment(f.db, s.it, s.own.id, {
    body: "internalneedle",
    isInternal: true,
  });
  expect(
    (await globalSearch(f.db, s.actor, { q: "internalneedle" })).results,
  ).toEqual([]);
});
it("keeps related tickets, mine, assignee, state, priority, type and overdue filters within the caller scope", async () => {
  const s = await setup();
  await f.db.ticket.update({
    where: { id: s.own.id },
    data: { assigneeId: s.it.userId, dueAt: new Date(0), priority: "HIGH" },
  });
  const result = await listTickets(f.db, s.it, {
    requesterId: s.emp.id,
    assignedToMe: "true",
    priority: "HIGH",
    type: "INCIDENT",
    overdue: "true",
    open: "true",
  });
  expect(result.rows.map((r) => r.id)).toEqual([s.own.id]);
  expect(
    (await listTickets(f.db, s.actor, { requesterId: s.other.id })).total,
  ).toBe(0);
  expect((await listTickets(f.db, s.actor, { mine: "true" })).total).toBe(1);
  expect((await listTickets(f.db, s.actor, { open: "false" })).total).toBe(0);
  expect((await listTickets(f.db, s.actor, { priority: "LOW" })).total).toBe(0);
});
it("counts open priorities and late tickets by requester organization without changing expired resolutions", async () => {
  const s = await setup(),
    now = new Date("2026-12-02T10:00:00Z");
  const org = await f.db.organization.create({
    data: { name: "Ticket test " + s.emp.id },
  });
  await f.db.employee.update({
    where: { id: s.emp.id },
    data: { organizationId: org.id },
  });
  await f.db.ticket.update({
    where: { id: s.own.id },
    data: { dueAt: new Date(now.getTime() - 1), priority: "URGENT" },
  });
  const resolved = await createTicket(f.db, s.actor, ticketFields);
  await f.db.ticket.update({
    where: { id: resolved.id },
    data: { status: "RESOLVED", resolvedAt: new Date("2026-11-20T10:00:00Z") },
  });
  const d = await getDashboard(
    f.db,
    s.it,
    { organizationId: org.id },
    "2026-12-02",
    now,
  );
  expect(d.tickets.overdue).toBe(1);
  expect(d.tickets.priorities.find((p) => p.priority === "URGENT")?.count).toBe(
    1,
  );
  expect(d.tickets.priorities.reduce((n, p) => n + p.count, 0)).toBe(1);
  expect(d).not.toHaveProperty("financial");
  expect(
    (await f.db.ticket.findUniqueOrThrow({ where: { id: resolved.id } }))
      .status,
  ).toBe("RESOLVED");
});
it("keeps departed requesters and former assignees searchable in history filters, while excluding them from creation", async () => {
  const s = await setup();
  const version = (await ticketDetail(f.db, s.it, s.own.id)).updatedAt;
  await assignTicket(f.db, s.it, s.own.id, {
    assigneeId: s.it.userId,
    updatedAt: version,
  });
  expect(
    (await ticketDetail(f.db, s.actor, s.own.id)).events.find(
      (e) => e.type === "ASSIGNED",
    )?.assignment,
  ).toEqual({
    before: "Non assigné",
    after: (await f.db.user.findUniqueOrThrow({ where: { id: s.it.userId } }))
      .name,
  });
  await f.db.employee.update({
    where: { id: s.emp.id },
    data: { status: "LEFT" },
  });
  await f.db.user.update({
    where: { id: s.it.userId },
    data: { isActive: false },
  });
  const admin = await ticketIdentity(f, "ADMIN");
  const filters = await ticketOptions(f.db, admin, "", "filter");
  expect(filters.employees.some((e) => e.id === s.emp.id)).toBe(true);
  expect(filters.assignees.some((u) => u.id === s.it.userId)).toBe(true);
  const creation = await ticketOptions(f.db, admin);
  expect(creation.employees.some((e) => e.id === s.emp.id)).toBe(false);
  expect(creation.assignees.some((u) => u.id === s.it.userId)).toBe(false);
});
it.each(["ADMIN", "IT_MANAGER", "TECHNICIAN", "EMPLOYEE"] as const)(
  "shows the tickets entry for authorized %s",
  async (role) => {
    const emp = await ticketEmployee(f),
      actor = await ticketIdentity(f, role, emp.id);
    const user = await f.db.user.findUniqueOrThrow({
      where: { id: actor.userId },
    });
    expect(visibleNavigation(user).main.some((n) => n.id === "tickets")).toBe(
      true,
    );
    expect(
      visibleNavigation({ ...user, isActive: false }).main.some(
        (n) => n.id === "tickets",
      ),
    ).toBe(false);
  },
);
