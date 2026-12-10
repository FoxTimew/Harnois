import "server-only";
import { assertEmployeeVisible } from "@/server/privacy/access";
import {
  Prisma,
  type PrismaClient,
  type Ticket,
  type TicketStatus,
} from "@/generated/prisma/client";
import { recordId } from "@/lib/admin-validation";
import { normalizeSearch } from "@/lib/search-text";
import {
  ticketCreateSchema,
  ticketCommentSchema,
  ticketTransitionSchema,
  ticketPrioritySchema,
  ticketAssignmentSchema,
  ticketQuerySchema,
} from "@/lib/ticket-validation";
import {
  serviceAccess,
  lockUsers,
  type Actor,
} from "@/server/auth/service-access";
import {
  assertPermission,
  type PermissionUser,
} from "@/server/auth/permissions";
import { lockInventory } from "@/server/locks";
import {
  effectiveTicketStatus,
  effectiveClosedAt,
  ticketOverdue,
  ticketDeadline,
  openTicketStatuses,
} from "@/server/tickets/policy";
import { ticketStatusWhere, ticketOverdueWhere } from "@/server/tickets/query";
import { emitTicketEvent } from "@/server/tickets/events";
import { ServiceError } from "./errors";
type Database = PrismaClient | Prisma.TransactionClient;
const ownScope = (user: PermissionUser): Prisma.TicketWhereInput =>
  user.role === "EMPLOYEE" ? { requesterId: user.employeeId ?? "" } : {};
const attachmentSelect = {
  id: true,
  fileName: true,
  mimeType: true,
  sizeBytes: true,
  width: true,
  height: true,
  createdAt: true,
} satisfies Prisma.AttachmentSelect;
const summarySelect = {
  id: true,
  number: true,
  title: true,
  type: true,
  status: true,
  priority: true,
  dueAt: true,
  resolvedAt: true,
  closedAt: true,
  createdAt: true,
  updatedAt: true,
  requester: { select: { id: true, firstName: true, lastName: true } },
  assignee: {
    select: {
      id: true,
      name: true,
      isActive: true,
      role: true,
      erasedAt: true,
    },
  },
} satisfies Prisma.TicketSelect;
type Summary = Prisma.TicketGetPayload<{ select: typeof summarySelect }>;
function summary(row: Summary, now: Date) {
  return {
    ...row,
    status: effectiveTicketStatus(row, now),
    overdue: ticketOverdue(row, now),
    dueAt: row.dueAt?.toISOString() ?? null,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    closedAt: effectiveClosedAt(row, now)?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    assignee: row.assignee
      ? {
          id: row.assignee.id,
          name: row.assignee.erasedAt ? "Dossier effacé" : row.assignee.name,
          available: row.assignee.isActive && row.assignee.role !== "EMPLOYEE",
        }
      : null,
  };
}
export async function ticketAccess(db: Database, actor: Actor, input: unknown) {
  const id = recordId.parse(input),
    { user } = await serviceAccess(db, actor);
  const ticket = await db.ticket.findFirst({
    where: { id, ...ownScope(user) },
  });
  if (!ticket) throw new ServiceError("NOT_FOUND", 404);
  await assertEmployeeVisible(db, ticket.requesterId);
  assertPermission(user, "read", {
    type: "tickets",
    ownerEmployeeId: ticket.requesterId,
  });
  return { ticket, user };
}
async function lockTicket(
  tx: Prisma.TransactionClient,
  actor: Actor,
  id: string,
  extraUsers: string[] = [],
) {
  await lockInventory(tx);
  await lockUsers(tx, [actor.userId, ...extraUsers]);
  await tx.$queryRaw`SELECT id FROM "Ticket" WHERE id=${id} FOR UPDATE`;
  return ticketAccess(tx, actor, id);
}
function stale(ticket: Ticket, updatedAt: string) {
  if (ticket.updatedAt.toISOString() !== updatedAt)
    throw new ServiceError("TICKET_STALE", 409);
}
function assertOpen(ticket: Ticket, now: Date) {
  if (!openTicketStatuses.includes(effectiveTicketStatus(ticket, now)))
    throw new ServiceError("TICKET_CLOSED", 409);
}
async function usableAssignee(db: Database, id: string | null) {
  return (
    !!id &&
    !!(await db.user.findFirst({
      where: {
        id,
        isActive: true,
        role: { in: ["ADMIN", "IT_MANAGER", "TECHNICIAN"] },
      },
      select: { id: true },
    }))
  );
}
async function commentInTransaction(
  tx: Prisma.TransactionClient,
  actor: Actor,
  ticket: Ticket,
  body: string,
  isInternal: boolean,
  now: Date,
) {
  const comment = await tx.ticketComment.create({
    data: {
      ticketId: ticket.id,
      authorId: actor.userId,
      body,
      isInternal,
      createdAt: now,
    },
  });
  await emitTicketEvent(tx, {
    ticketId: ticket.id,
    actorId: actor.userId,
    type: "COMMENTED",
    commentId: comment.id,
    metadata: { isInternal },
    now,
  });
  return comment;
}
type Reason =
  | "STARTED"
  | "RELEASED"
  | "WAITING"
  | "RESUMED"
  | "RESOLVED"
  | "CONFIRMED"
  | "DISPUTED"
  | "REOPENED"
  | "REQUESTER_REPLIED"
  | "UNASSIGNED";
async function setState(
  tx: Prisma.TransactionClient,
  actor: Actor,
  ticket: Ticket,
  next: TicketStatus,
  reason: Reason,
  now: Date,
  extra: Prisma.TicketUpdateInput = {},
) {
  const before = effectiveTicketStatus(ticket, now);
  const reopened =
    ["RESOLVED", "CLOSED"].includes(before) &&
    openTicketStatuses.includes(next);
  await tx.ticket.update({
    where: { id: ticket.id },
    data: {
      ...extra,
      status: next,
      ...(next === "RESOLVED" ? { resolvedAt: now, closedAt: null } : {}),
      ...(next === "CLOSED" ? { closedAt: now } : {}),
      ...(reopened
        ? {
            resolvedAt: null,
            closedAt: null,
            cycleStartedAt: now,
            dueAt: ticketDeadline(now, ticket.priority),
          }
        : {}),
    },
  });
  await emitTicketEvent(tx, {
    ticketId: ticket.id,
    actorId: actor.userId,
    type: "STATUS_CHANGED",
    metadata: { before, after: next, reason },
    now,
  });
}
async function assignInTransaction(
  tx: Prisma.TransactionClient,
  actor: Actor,
  ticket: Ticket,
  assigneeId: string | null,
  now: Date,
) {
  if (assigneeId && !(await usableAssignee(tx, assigneeId)))
    throw new ServiceError("TICKET_ASSIGNEE", 409);
  if (ticket.assigneeId === assigneeId) return;
  await tx.ticket.update({ where: { id: ticket.id }, data: { assigneeId } });
  await emitTicketEvent(tx, {
    ticketId: ticket.id,
    actorId: actor.userId,
    type: "ASSIGNED",
    metadata: { before: ticket.assigneeId, after: assigneeId },
    now,
  });
}
function ownedSoftware(employeeId: string): Prisma.SoftwareWhereInput {
  return {
    OR: [
      {
        plans: {
          some: {
            subscriptions: {
              some: { licenses: { some: { employeeId, revokedAt: null } } },
            },
          },
        },
      },
      {
        accounts: {
          some: { accesses: { some: { employeeId, revokedAt: null } } },
        },
      },
    ],
  };
}
export async function createTicket(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = ticketCreateSchema.parse(input);
  return db.$transaction(async (tx) => {
    await lockInventory(tx);
    await lockUsers(tx, [actor.userId]);
    const { user } = await serviceAccess(tx, actor, {
      action: "create",
      resource: "tickets",
    });
    const own = user.role === "EMPLOYEE";
    if (own && data.requesterId !== undefined)
      throw new ServiceError("FORBIDDEN", 403);
    const requesterId = own
      ? user.employeeId
      : (data.requesterId ?? user.employeeId);
    if (
      !requesterId ||
      !(await tx.employee.findFirst({
        where: { id: requesterId, status: { not: "LEFT" } },
        select: { id: true },
      }))
    )
      throw new ServiceError("TICKET_REQUESTER", 409);
    if (
      data.equipmentId &&
      !(await tx.equipment.findFirst({
        where: {
          id: data.equipmentId,
          ...(own
            ? {
                assignments: {
                  some: { employeeId: requesterId, returnedAt: null },
                },
              }
            : {}),
        },
        select: { id: true },
      }))
    )
      throw new ServiceError("TICKET_ASSOCIATION", 403);
    if (
      data.softwareId &&
      !(await tx.software.findFirst({
        where: {
          id: data.softwareId,
          ...(own ? ownedSoftware(requesterId) : {}),
        },
        select: { id: true },
      }))
    )
      throw new ServiceError("TICKET_ASSOCIATION", 403);
    const now = new Date();
    const count = await tx.ticketEvent.count({
      where: {
        actorId: actor.userId,
        type: "CREATED",
        createdAt: { gt: new Date(now.getTime() - 3_600_000) },
      },
    });
    if (count >= 20) throw new ServiceError("TICKET_RATE_LIMIT", 429);
    const ticket = await tx.ticket.create({
      data: {
        title: data.title,
        searchText: normalizeSearch(data.title),
        description: data.description,
        priority: data.priority,
        type: data.type,
        requesterId,
        equipmentId: data.equipmentId,
        softwareId: data.softwareId,
        cycleStartedAt: now,
        createdAt: now,
        dueAt: ticketDeadline(now, data.priority),
      },
    });
    await emitTicketEvent(tx, {
      ticketId: ticket.id,
      actorId: actor.userId,
      type: "CREATED",
      metadata: { requesterId, priority: data.priority, type: data.type },
      now,
    });
    return { id: ticket.id, number: ticket.number };
  });
}
export async function addTicketComment(
  db: PrismaClient,
  actor: Actor,
  idInput: unknown,
  input: unknown,
) {
  const id = recordId.parse(idInput),
    data = ticketCommentSchema.parse(input);
  return db.$transaction(async (tx) => {
    const { ticket, user } = await lockTicket(tx, actor, id),
      now = new Date();
    assertPermission(user, "tickets:comment", {
      type: "tickets",
      ownerEmployeeId: ticket.requesterId,
    });
    if (user.role === "EMPLOYEE" && data.isInternal)
      throw new ServiceError("FORBIDDEN", 403);
    const status = effectiveTicketStatus(ticket, now);
    if (status === "CLOSED" && !data.isInternal)
      throw new ServiceError("TICKET_CLOSED", 409);
    if (status === "RESOLVED" && user.role === "EMPLOYEE")
      throw new ServiceError("TICKET_RESOLVED", 409);
    const comment = await commentInTransaction(
      tx,
      actor,
      ticket,
      data.body,
      data.isInternal,
      now,
    );
    if (
      !data.isInternal &&
      user.employeeId === ticket.requesterId &&
      status === "WAITING"
    ) {
      const assigned = await usableAssignee(tx, ticket.assigneeId);
      if (!assigned) await assignInTransaction(tx, actor, ticket, null, now);
      await setState(
        tx,
        actor,
        ticket,
        assigned ? "IN_PROGRESS" : "OPEN",
        "REQUESTER_REPLIED",
        now,
      );
    }
    return { id: comment.id };
  });
}
export async function transitionTicket(
  db: PrismaClient,
  actor: Actor,
  idInput: unknown,
  input: unknown,
) {
  const id = recordId.parse(idInput),
    data = ticketTransitionSchema.parse(input);
  return db.$transaction(async (tx) => {
    const { ticket, user } = await lockTicket(tx, actor, id),
      now = new Date();
    stale(ticket, data.updatedAt);
    const status = effectiveTicketStatus(ticket, now),
      it = user.role !== "EMPLOYEE",
      own = user.employeeId === ticket.requesterId;
    let next: TicketStatus, reason: Reason;
    if (data.action === "confirm" && status === "RESOLVED" && (it || own)) {
      next = "CLOSED";
      reason = "CONFIRMED";
    } else if (data.action === "dispute" && status === "RESOLVED" && own) {
      next = "OPEN";
      reason = "DISPUTED";
    } else if (
      data.action === "reopen" &&
      it &&
      ["RESOLVED", "CLOSED"].includes(status)
    ) {
      next = "OPEN";
      reason = "REOPENED";
    } else if (data.action === "start" && it && status === "OPEN") {
      next = "IN_PROGRESS";
      reason = "STARTED";
      await assignInTransaction(tx, actor, ticket, actor.userId, now);
    } else if (data.action === "release" && it && status === "IN_PROGRESS") {
      next = "OPEN";
      reason = "RELEASED";
      await assignInTransaction(tx, actor, ticket, null, now);
    } else if (
      data.action === "wait" &&
      it &&
      ["OPEN", "IN_PROGRESS"].includes(status)
    ) {
      next = "WAITING";
      reason = "WAITING";
    } else if (data.action === "resume" && it && status === "WAITING") {
      next = "OPEN";
      reason = "RESUMED";
    } else if (
      data.action === "resolve" &&
      it &&
      openTicketStatuses.includes(status)
    ) {
      next = "RESOLVED";
      reason = "RESOLVED";
    } else throw new ServiceError("TICKET_TRANSITION", 403);
    if (
      ["WAITING", "RESOLVED", "DISPUTED", "REOPENED"].includes(reason) &&
      !data.body
    )
      throw new ServiceError("TICKET_REASON_REQUIRED", 400);
    if (["DISPUTED", "REOPENED", "RESUMED"].includes(reason)) {
      const assigned = await usableAssignee(tx, ticket.assigneeId);
      next = assigned ? "IN_PROGRESS" : "OPEN";
      if (!assigned) await assignInTransaction(tx, actor, ticket, null, now);
    }
    if (data.body)
      await commentInTransaction(tx, actor, ticket, data.body, false, now);
    await setState(tx, actor, ticket, next, reason, now);
    return { id };
  });
}
export async function changeTicketPriority(
  db: PrismaClient,
  actor: Actor,
  idInput: unknown,
  input: unknown,
) {
  const id = recordId.parse(idInput),
    data = ticketPrioritySchema.parse(input);
  return db.$transaction(async (tx) => {
    const { ticket, user } = await lockTicket(tx, actor, id),
      now = new Date();
    assertPermission(user, "update", "tickets");
    stale(ticket, data.updatedAt);
    assertOpen(ticket, now);
    if (data.priority !== ticket.priority) {
      await tx.ticket.update({
        where: { id },
        data: {
          priority: data.priority,
          dueAt: ticketDeadline(ticket.cycleStartedAt, data.priority),
        },
      });
      await emitTicketEvent(tx, {
        ticketId: id,
        actorId: actor.userId,
        type: "PRIORITY_CHANGED",
        metadata: { before: ticket.priority, after: data.priority },
        now,
      });
    }
    return { id };
  });
}
export async function assignTicket(
  db: PrismaClient,
  actor: Actor,
  idInput: unknown,
  input: unknown,
) {
  const id = recordId.parse(idInput),
    data = ticketAssignmentSchema.parse(input);
  return db.$transaction(async (tx) => {
    const { ticket, user } = await lockTicket(
        tx,
        actor,
        id,
        data.assigneeId ? [data.assigneeId] : [],
      ),
      now = new Date();
    assertPermission(user, "update", "tickets");
    stale(ticket, data.updatedAt);
    assertOpen(ticket, now);
    await assignInTransaction(tx, actor, ticket, data.assigneeId, now);
    if (!data.assigneeId && ticket.status === "IN_PROGRESS")
      await setState(tx, actor, ticket, "OPEN", "UNASSIGNED", now);
    return { id };
  });
}
export async function listTickets(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
  now = new Date(),
) {
  const query = ticketQuerySchema.parse(input),
    { user } = await serviceAccess(db, actor);
  const and: Prisma.TicketWhereInput[] = [
    ownScope(user),
    { requester: { privacyState: "NORMAL" } },
  ];
  if (query.mine === "true") and.push({ requesterId: user.employeeId ?? "" });
  if (query.assignedToMe === "true") and.push({ assigneeId: user.id });
  if (query.status) and.push(ticketStatusWhere(query.status, now));
  if (query.open)
    and.push(
      query.open === "true"
        ? { status: { in: openTicketStatuses } }
        : { status: { notIn: openTicketStatuses } },
    );
  if (query.overdue)
    and.push(
      query.overdue === "true"
        ? ticketOverdueWhere(now)
        : { NOT: ticketOverdueWhere(now) },
    );
  const number = /^#?\d{1,9}$/.test(query.q)
    ? Number(query.q.replace("#", ""))
    : undefined;
  if (query.q)
    and.push({
      OR: [
        { searchText: { contains: query.q } },
        ...(number !== undefined ? [{ number }] : []),
      ],
    });
  for (const key of [
    "priority",
    "type",
    "assigneeId",
    "requesterId",
    "equipmentId",
    "softwareId",
  ] as const)
    if (query[key]) and.push({ [key]: query[key] });
  if (query.organizationId)
    and.push({ requester: { organizationId: query.organizationId } });
  const where: Prisma.TicketWhereInput = { AND: and };
  const [total, rows] = await db.$transaction(
    [
      db.ticket.count({ where }),
      db.ticket.findMany({
        where,
        select: summarySelect,
        orderBy: [{ [query.sort]: query.order }, { id: "asc" }],
        take: query.pageSize,
        skip: (query.page - 1) * query.pageSize,
      }),
    ],
    { isolationLevel: "RepeatableRead" },
  );
  return {
    query,
    total,
    rows: rows.map((row) => summary(row, now)),
    it: user.role !== "EMPLOYEE",
    linked: !!user.employeeId,
  };
}
export async function ticketDetail(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
  page = 1,
  now = new Date(),
) {
  const { ticket, user } = await ticketAccess(db, actor, input),
    it = user.role !== "EMPLOYEE";
  const row = await db.ticket.findUniqueOrThrow({
    where: { id: ticket.id },
    select: {
      ...summarySelect,
      description: true,
      cycleStartedAt: true,
      attachments: { select: attachmentSelect },
    },
  });
  const eventWhere: Prisma.TicketEventWhereInput = {
    ticketId: ticket.id,
    ...(!it
      ? { OR: [{ commentId: null }, { comment: { isInternal: false } }] }
      : {}),
  };
  const archived = await db.privacyOperationItem.findMany({
    where: {
      kind: { in: ["TicketComment", "TicketEvent", "Attachment"] },
      operation: { status: { not: "COMPLETE" } },
    },
    select: { kind: true, entityId: true },
  });
  const isHidden = (kind: string, id: string) =>
    archived.some((i) => i.kind === kind && i.entityId === id);
  const [count, events] = await db.$transaction(
    [
      db.ticketEvent.count({ where: eventWhere }),
      db.ticketEvent.findMany({
        where: eventWhere,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        skip: (Math.max(1, Math.min(1_000_000, page)) - 1) * 25,
        take: 25,
        select: {
          id: true,
          type: true,
          createdAt: true,
          metadata: true,
          actor: { select: { name: true, erasedAt: true } },
          comment: {
            select: {
              id: true,
              body: true,
              isInternal: true,
              attachments: { select: attachmentSelect },
            },
          },
        },
      }),
    ],
    { isolationLevel: "RepeatableRead" },
  );
  const equipment = ticket.equipmentId
    ? await db.equipment.findFirst({
        where: {
          id: ticket.equipmentId,
          ...(!it
            ? {
                assignments: {
                  some: { employeeId: user.employeeId ?? "", returnedAt: null },
                },
              }
            : {}),
        },
        select: { id: true, name: true, assetTag: true },
      })
    : null;
  const software = ticket.softwareId
    ? await db.software.findFirst({
        where: {
          id: ticket.softwareId,
          ...(!it ? ownedSoftware(user.employeeId ?? "") : {}),
        },
        select: { id: true, name: true, erasedAt: true },
      })
    : null;
  const assignmentIds = events.flatMap((e) =>
    e.type === "ASSIGNED"
      ? [
          String((e.metadata as { before?: string }).before ?? ""),
          String((e.metadata as { after?: string }).after ?? ""),
        ].filter(Boolean)
      : [],
  );
  const assignmentUsers = assignmentIds.length
    ? await db.user.findMany({
        where: { id: { in: assignmentIds } },
        select: { id: true, name: true, erasedAt: true },
      })
    : [];
  const assignmentLabel = (id: string | null) =>
    id
      ? assignmentUsers.find((u) => u.id === id)?.erasedAt
        ? "Dossier effacé"
        : (assignmentUsers.find((u) => u.id === id)?.name ??
          "Compte indisponible")
      : "Non assigné";
  return {
    ...summary(row, now),
    description: row.description,
    cycleStartedAt: row.cycleStartedAt.toISOString(),
    attachments: row.attachments
      .filter((f) => !isHidden("Attachment", f.id))
      .map((f) => ({
        ...f,
        createdAt: f.createdAt.toISOString(),
      })),
    equipment,
    software,
    it,
    requester: row.requester,
    own: user.employeeId === ticket.requesterId,
    autoClosed:
      ticket.status === "RESOLVED" &&
      effectiveTicketStatus(ticket, now) === "CLOSED",
    events: events.map((e) => ({
      ...e,
      actor: e.actor
        ? { name: e.actor.erasedAt ? "Dossier effacé" : e.actor.name }
        : null,
      metadata: isHidden("TicketEvent", e.id) ? {} : e.metadata,
      assignment:
        e.type === "ASSIGNED"
          ? {
              before: assignmentLabel(
                (e.metadata as { before: string | null }).before,
              ),
              after: assignmentLabel(
                (e.metadata as { after: string | null }).after,
              ),
            }
          : null,
      createdAt: e.createdAt.toISOString(),
      comment: e.comment
        ? {
            ...e.comment,
            body: isHidden("TicketComment", e.comment.id)
              ? "Contenu en cours d’effacement."
              : e.comment.body,
            attachments: e.comment.attachments
              .filter((f) => !isHidden("Attachment", f.id))
              .map((f) => ({
                ...f,
                createdAt: f.createdAt.toISOString(),
              })),
          }
        : null,
    })),
    eventCount: count,
    eventPage: page,
  };
}
export async function ticketOptions(
  db: PrismaClient,
  actor: Actor,
  search = "",
  mode: "create" | "filter" = "create",
) {
  const { user } = await serviceAccess(db, actor),
    own = user.role === "EMPLOYEE",
    q = normalizeSearch(search).slice(0, 100);
  const [employees, equipment, software, assignees] = await db.$transaction([
    db.employee.findMany({
      where: {
        privacyState: "NORMAL",
        ...(mode === "create" ? { status: { not: "LEFT" as const } } : {}),
        ...(own ? { id: user.employeeId ?? "" } : {}),
        ...(q ? { searchText: { contains: q } } : {}),
      },
      select: { id: true, firstName: true, lastName: true },
      orderBy: [{ lastName: "asc" }, { id: "asc" }],
      take: 100,
    }),
    db.equipment.findMany({
      where: {
        ...(own
          ? {
              assignments: {
                some: { employeeId: user.employeeId ?? "", returnedAt: null },
              },
            }
          : {}),
        ...(q ? { searchText: { contains: q } } : {}),
      },
      select: { id: true, assetTag: true, name: true },
      orderBy: { assetTag: "asc" },
      take: 100,
    }),
    db.software.findMany({
      where: {
        ...(own ? ownedSoftware(user.employeeId ?? "") : {}),
        ...(q ? { searchText: { contains: q } } : {}),
      },
      select: { id: true, name: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 100,
    }),
    db.user.findMany({
      where: {
        ...(mode === "create"
          ? {
              isActive: true,
              role: {
                in: ["ADMIN", "IT_MANAGER", "TECHNICIAN"] as (
                  "ADMIN" | "IT_MANAGER" | "TECHNICIAN"
                )[],
              },
            }
          : { ticketsAssigned: { some: {} } }),
        ...(own ? { id: "" } : {}),
        ...(q ? { name: { contains: search, mode: "insensitive" } } : {}),
      },
      select: { id: true, name: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 100,
    }),
  ]);
  return {
    employees,
    equipment,
    software,
    assignees,
    it: !own,
    employeeId: user.employeeId,
    limited: [employees, equipment, software, assignees].some(
      (items) => items.length === 100,
    ),
  };
}
