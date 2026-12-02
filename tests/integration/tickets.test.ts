import { beforeEach, afterEach, describe, it, expect } from "vitest";
import { authFixture, type AuthFixture } from "../fixtures/auth";
import {
  ticketIdentity,
  ticketEmployee,
  ticketFields,
} from "../fixtures/tickets";
import {
  createTicket,
  listTickets,
  ticketDetail,
  addTicketComment,
  transitionTicket,
  changeTicketPriority,
  assignTicket,
  ticketOptions,
} from "@/server/services/tickets";
import { resolutionWindowMs } from "@/server/tickets/policy";
import type { Actor } from "@/server/auth/service-access";
let f: AuthFixture;
beforeEach(() => {
  f = authFixture();
});
afterEach(async () => {
  await f.cleanup();
});
async function setup() {
  const employee = await ticketEmployee(f),
    actor = await ticketIdentity(f, "EMPLOYEE", employee.id),
    it = await ticketIdentity(f, "TECHNICIAN");
  const ticket = await createTicket(f.db, actor, ticketFields);
  return { employee, actor, it, ticket };
}
async function transition(
  actor: Actor,
  id: string,
  action: string,
  body?: string,
) {
  const ticket = await ticketDetail(f.db, actor, id);
  return transitionTicket(f.db, actor, id, {
    action,
    body,
    updatedAt: ticket.updatedAt,
  });
}
describe("ticket services", () => {
  it("fixes the requester, normalizes title search and keeps text as plain text", async () => {
    const s = await setup();
    const row = await f.db.ticket.findUniqueOrThrow({
      where: { id: s.ticket.id },
    });
    expect(row.requesterId).toBe(s.employee.id);
    expect(row.searchText).toBe("ecran de demonstration");
    const other = await ticketEmployee(f);
    await expect(
      createTicket(f.db, s.actor, { ...ticketFields, requesterId: other.id }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await addTicketComment(f.db, s.actor, s.ticket.id, {
      body: "<script>alert(1)</script>\nTexte",
    });
    expect(
      (await ticketDetail(f.db, s.actor, s.ticket.id)).events.at(-1)?.comment
        ?.body,
    ).toContain("<script>");
  });
  it.each(["ADMIN", "IT_MANAGER", "TECHNICIAN"] as const)(
    "allows unlinked %s to create for a non-departed employee",
    async (role) => {
      const actor = await ticketIdentity(f, role),
        employee = await ticketEmployee(f);
      expect(
        (
          await createTicket(f.db, actor, {
            ...ticketFields,
            requesterId: employee.id,
          })
        ).number,
      ).toBeGreaterThan(0);
      await f.db.employee.update({
        where: { id: employee.id },
        data: { status: "LEFT" },
      });
      await expect(
        createTicket(f.db, actor, {
          ...ticketFields,
          requesterId: employee.id,
        }),
      ).rejects.toMatchObject({ code: "TICKET_REQUESTER" });
    },
  );
  it("refuses an unlinked employee", async () => {
    const actor = await ticketIdentity(f, "EMPLOYEE");
    await expect(createTicket(f.db, actor, ticketFields)).rejects.toMatchObject(
      { code: "FORBIDDEN" },
    );
    expect((await listTickets(f.db, actor, {})).rows).toEqual([]);
  });
  it("does not reveal another requester's ticket through filters or direct access", async () => {
    const s = await setup(),
      stranger = await ticketIdentity(
        f,
        "EMPLOYEE",
        (await ticketEmployee(f)).id,
      );
    expect(
      (await listTickets(f.db, stranger, { requesterId: s.employee.id })).total,
    ).toBe(0);
    await expect(
      ticketDetail(f.db, stranger, s.ticket.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      addTicketComment(f.db, stranger, s.ticket.id, { body: "Interdit" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("filters notes before timeline counts and rejects employee internal comments", async () => {
    const s = await setup(),
      before = await ticketDetail(f.db, s.actor, s.ticket.id);
    await addTicketComment(f.db, s.it, s.ticket.id, {
      body: "Note cachée",
      isInternal: true,
    });
    const own = await ticketDetail(f.db, s.actor, s.ticket.id),
      team = await ticketDetail(f.db, s.it, s.ticket.id);
    expect(own.eventCount).toBe(before.eventCount);
    expect(own.updatedAt).toBe(before.updatedAt);
    expect(JSON.stringify(own)).not.toContain("Note cachée");
    expect(JSON.stringify(team)).toContain("Note cachée");
    await expect(
      addTicketComment(f.db, s.actor, s.ticket.id, {
        body: "Essai",
        isInternal: true,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("rejects foreign equipment and software, accepts only current nonrevoked entitlements", async () => {
    const s = await setup(),
      category = await f.db.category.create({ data: { name: f.email() } });
    const equipment = await f.db.equipment.create({
      data: {
        name: "Écran",
        assetTag: f.email(),
        searchText: "ecran",
        categoryId: category.id,
      },
    });
    const software = await f.db.software.create({
      data: { name: "Logiciel fictif", searchText: "logiciel fictif" },
    });
    for (const extra of [
      { equipmentId: equipment.id },
      { softwareId: software.id },
    ])
      await expect(
        createTicket(f.db, s.actor, { ...ticketFields, ...extra }),
      ).rejects.toMatchObject({ code: "TICKET_ASSOCIATION" });
    const assignment = await f.db.equipmentAssignment.create({
      data: { equipmentId: equipment.id, employeeId: s.employee.id },
    });
    const account = await f.db.softwareAccount.create({
      data: {
        softwareId: software.id,
        identifier: "compte fictif",
        searchText: "compte fictif",
      },
    });
    const access = await f.db.accountAccess.create({
      data: { accountId: account.id, employeeId: s.employee.id },
    });
    await createTicket(f.db, s.actor, {
      ...ticketFields,
      equipmentId: equipment.id,
      softwareId: software.id,
    });
    await f.db.equipmentAssignment.update({
      where: { id: assignment.id },
      data: { returnedAt: new Date() },
    });
    await f.db.accountAccess.update({
      where: { id: access.id },
      data: { revokedAt: new Date() },
    });
    const options = await ticketOptions(f.db, s.actor);
    expect(options.equipment).toEqual([]);
    expect(options.software).toEqual([]);
    await expect(
      createTicket(f.db, s.actor, { ...ticketFields, softwareId: software.id }),
    ).rejects.toMatchObject({ code: "TICKET_ASSOCIATION" });
  });
  it("responding to WAITING resumes an assigned ticket without resetting the deadline", async () => {
    const s = await setup();
    await transition(s.it, s.ticket.id, "start");
    await transition(s.it, s.ticket.id, "wait", "Information manquante");
    const before = await ticketDetail(f.db, s.actor, s.ticket.id);
    await addTicketComment(f.db, s.actor, s.ticket.id, {
      body: "Voici la réponse",
    });
    const after = await ticketDetail(f.db, s.actor, s.ticket.id);
    expect(after.status).toBe("IN_PROGRESS");
    expect(after.dueAt).toBe(before.dueAt);
  });
  it("a WAITING reply opens an unassigned ticket and internal notes do not resume it", async () => {
    const s = await setup();
    await transition(s.it, s.ticket.id, "wait", "Question publique");
    await addTicketComment(f.db, s.it, s.ticket.id, {
      body: "Note",
      isInternal: true,
    });
    expect((await ticketDetail(f.db, s.it, s.ticket.id)).status).toBe(
      "WAITING",
    );
    await addTicketComment(f.db, s.actor, s.ticket.id, { body: "Réponse" });
    expect((await ticketDetail(f.db, s.actor, s.ticket.id)).status).toBe(
      "OPEN",
    );
  });
  it("confirms resolution, blocks public comments on CLOSED and allows an IT internal note/reopening", async () => {
    const s = await setup();
    await transition(s.it, s.ticket.id, "resolve", "Solution proposée");
    await transition(s.actor, s.ticket.id, "confirm");
    expect(
      (await ticketDetail(f.db, s.actor, s.ticket.id)).closedAt,
    ).not.toBeNull();
    await expect(
      addTicketComment(f.db, s.actor, s.ticket.id, { body: "Réponse" }),
    ).rejects.toMatchObject({ code: "TICKET_CLOSED" });
    await expect(
      transition(s.actor, s.ticket.id, "reopen", "Refus"),
    ).rejects.toMatchObject({ code: "TICKET_TRANSITION" });
    await addTicketComment(f.db, s.it, s.ticket.id, {
      body: "Note après clôture",
      isInternal: true,
    });
    await transition(s.it, s.ticket.id, "reopen", "Nouvelle investigation");
    const row = await ticketDetail(f.db, s.it, s.ticket.id);
    expect(row.status).toBe("OPEN");
    expect(row.resolvedAt).toBeNull();
    expect(row.closedAt).toBeNull();
  });
  it("requires explicit dispute and resets the resolution cycle before the deadline", async () => {
    const s = await setup();
    await transition(s.it, s.ticket.id, "resolve", "Solution");
    await expect(
      addTicketComment(f.db, s.actor, s.ticket.id, { body: "Non" }),
    ).rejects.toMatchObject({ code: "TICKET_RESOLVED" });
    const old = (await ticketDetail(f.db, s.actor, s.ticket.id)).cycleStartedAt;
    await transition(s.actor, s.ticket.id, "dispute", "Le problème persiste");
    const row = await ticketDetail(f.db, s.actor, s.ticket.id);
    expect(row.status).toBe("OPEN");
    expect(row.cycleStartedAt >= old).toBe(true);
  });
  it("computes CLOSED after seven days without updating the ticket and refuses a late dispute", async () => {
    const s = await setup();
    await f.db.ticket.update({
      where: { id: s.ticket.id },
      data: {
        status: "RESOLVED",
        resolvedAt: new Date(Date.now() - resolutionWindowMs),
        closedAt: null,
      },
    });
    const before = await f.db.ticket.findUniqueOrThrow({
      where: { id: s.ticket.id },
    });
    const detail = await ticketDetail(f.db, s.actor, s.ticket.id);
    expect(detail.status).toBe("CLOSED");
    expect(detail.autoClosed).toBe(true);
    expect((await listTickets(f.db, s.actor, { status: "CLOSED" })).total).toBe(
      1,
    );
    expect(
      (await listTickets(f.db, s.actor, { status: "RESOLVED" })).total,
    ).toBe(0);
    expect(
      await f.db.ticket.findUniqueOrThrow({ where: { id: s.ticket.id } }),
    ).toEqual(before);
    await expect(
      transition(s.actor, s.ticket.id, "dispute", "Trop tard"),
    ).rejects.toMatchObject({ code: "TICKET_TRANSITION" });
  });
  it("rejects forbidden transitions, missing reasons and stale versions", async () => {
    const s = await setup();
    for (const action of ["confirm", "dispute", "reopen"])
      await expect(
        transition(s.it, s.ticket.id, action, "Motif"),
      ).rejects.toMatchObject({ code: "TICKET_TRANSITION" });
    await expect(
      transition(s.actor, s.ticket.id, "resolve", "Interdit"),
    ).rejects.toMatchObject({ code: "TICKET_TRANSITION" });
    await expect(
      transition(s.it, s.ticket.id, "resolve"),
    ).rejects.toMatchObject({ code: "TICKET_REASON_REQUIRED" });
    await expect(
      transitionTicket(f.db, s.it, s.ticket.id, {
        action: "start",
        updatedAt: "2000-01-01T00:00:00.000Z",
      }),
    ).rejects.toMatchObject({ code: "TICKET_STALE" });
  });
  it("recalculates priority from the cycle start and only accepts active IT assignees", async () => {
    const s = await setup();
    await f.db.ticket.update({
      where: { id: s.ticket.id },
      data: { cycleStartedAt: new Date("2026-01-01T00:00:00Z") },
    });
    let row = await ticketDetail(f.db, s.it, s.ticket.id);
    await changeTicketPriority(f.db, s.it, s.ticket.id, {
      priority: "URGENT",
      updatedAt: row.updatedAt,
    });
    row = await ticketDetail(f.db, s.it, s.ticket.id);
    expect(row.dueAt).toBe("2026-01-01T04:00:00.000Z");
    expect(row.overdue).toBe(true);
    await expect(
      assignTicket(f.db, s.it, s.ticket.id, {
        assigneeId: s.actor.userId,
        updatedAt: row.updatedAt,
      }),
    ).rejects.toMatchObject({ code: "TICKET_ASSIGNEE" });
    const inactive = await ticketIdentity(f, "IT_MANAGER");
    await f.db.user.update({
      where: { id: inactive.userId },
      data: { isActive: false },
    });
    await expect(
      assignTicket(f.db, s.it, s.ticket.id, {
        assigneeId: inactive.userId,
        updatedAt: row.updatedAt,
      }),
    ).rejects.toMatchObject({ code: "TICKET_ASSIGNEE" });
    await assignTicket(f.db, s.it, s.ticket.id, {
      assigneeId: s.it.userId,
      updatedAt: row.updatedAt,
    });
    await expect(
      changeTicketPriority(f.db, s.actor, s.ticket.id, {
        priority: "LOW",
        updatedAt: row.updatedAt,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("serializes the twentieth successful creation and reopens capacity after one hour", async () => {
    const employee = await ticketEmployee(f),
      actor = await ticketIdentity(f, "EMPLOYEE", employee.id);
    for (let i = 0; i < 19; i++) await createTicket(f.db, actor, ticketFields);
    const results = await Promise.allSettled([
      createTicket(f.db, actor, ticketFields),
      createTicket(f.db, actor, ticketFields),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(
      await f.db.ticket.count({ where: { requesterId: employee.id } }),
    ).toBe(20);
    await f.db.ticketEvent.updateMany({
      where: { actorId: actor.userId, type: "CREATED" },
      data: { createdAt: new Date(Date.now() - 3_600_001) },
    });
    await createTicket(f.db, actor, ticketFields);
  });
  it("never audits descriptions, titles or comment bodies, including status reasons", async () => {
    const s = await setup();
    await transition(s.it, s.ticket.id, "resolve", "Texte personnel sensible");
    const rows = await f.db.auditLog.findMany({
      where: { entityId: s.ticket.id },
    });
    expect(rows.map((r) => r.action)).toEqual(
      expect.arrayContaining([
        "TICKET_CREATED",
        "TICKET_COMMENTED",
        "TICKET_STATUS_CHANGED",
      ]),
    );
    const json = JSON.stringify(rows);
    for (const text of [
      ticketFields.title,
      ticketFields.description,
      "Texte personnel sensible",
    ])
      expect(json).not.toContain(text);
  });
});
