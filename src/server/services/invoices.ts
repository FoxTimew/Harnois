import "server-only";
import { normalizeSearch } from "@/lib/search-text";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import {
  invoiceMutationSchema,
  invoiceQuerySchema,
  invoiceLinkSchema,
  invoiceStatusLabels,
  type InvoiceQuery,
} from "@/lib/invoice-validation";
import { invoiceAmountsMatch } from "@/lib/invoice-amounts";
import { dateOnly, todayInParis } from "@/lib/date-only";
import { csvRow } from "@/lib/csv";
import { recordId } from "@/lib/admin-validation";
import { lockInventory } from "@/server/locks";
import {
  serviceAccess,
  lockUsers,
  type Actor,
} from "@/server/auth/service-access";
import { writeAudit } from "./audit";
import { ServiceError } from "./errors";
import { checkVersion } from "./software-common";
const include = {
  supplier: { select: { id: true, name: true } },
  equipments: { select: { id: true, name: true, inventoryNumber: true } },
  subscriptions: {
    select: {
      id: true,
      plan: { select: { name: true, software: { select: { name: true } } } },
    },
  },
} satisfies Prisma.InvoiceInclude;
type Row = Prisma.InvoiceGetPayload<{ include: typeof include }>;
function dto(r: Row) {
  return {
    ...r,
    amountExclTax: r.amountExclTax.toFixed(2),
    taxAmount: r.taxAmount.toFixed(2),
    amountInclTax: r.amountInclTax.toFixed(2),
    issueDate: dateOnly(r.issueDate)!,
    dueDate: dateOnly(r.dueDate),
    paidAt: dateOnly(r.paidAt),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    overdue:
      r.status === "PENDING" &&
      Boolean(r.dueDate && dateOnly(r.dueDate)! < todayInParis()),
  };
}
function whereQuery(q: InvoiceQuery): Prisma.InvoiceWhereInput {
  return {
    AND: [
      ...(q.excludeCancelled
        ? [{ status: { not: "CANCELLED" as const } }]
        : []),
      {
        ...(q.supplierId ? { supplierId: q.supplierId } : {}),
        ...(q.status ? { status: q.status } : {}),
      },
      {
        issueDate: {
          ...(q.from ? { gte: new Date(q.from) } : {}),
          ...(q.to ? { lte: new Date(q.to) } : {}),
        },
      },
      ...(q.overdue
        ? [
            {
              status: "PENDING" as const,
              dueDate: { lt: new Date(todayInParis()) },
            },
          ]
        : []),
      ...(q.q
        ? [
            {
              OR: [
                { number: { contains: q.q, mode: "insensitive" as const } },
                {
                  supplier: {
                    name: { contains: q.q, mode: "insensitive" as const },
                  },
                },
              ],
            },
          ]
        : []),
    ],
  };
}
async function transaction<T>(
  db: PrismaClient,
  actor: Actor,
  action: string,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  try {
    return await db.$transaction(
      async (tx) => {
        await lockInventory(tx);
        await lockUsers(tx, [actor.userId]);
        await serviceAccess(tx, actor, { action, resource: "invoices" });
        return work(tx);
      },
      { timeout: 20000 },
    );
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      throw new ServiceError("DUPLICATE_INVOICE", 409);
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      ["P2003", "P2025"].includes(e.code)
    )
      throw new ServiceError("REFERENCE_NOT_FOUND", 409);
    throw e;
  }
}
export async function listInvoices(
  db: PrismaClient,
  actor: Actor,
  input: unknown = {},
) {
  const query = invoiceQuerySchema.parse(input);
  await serviceAccess(db, actor, { action: "read", resource: "invoices" });
  const where = whereQuery(query);
  return db.$transaction(
    async (tx) => {
      const total = await tx.invoice.count({ where });
      const page = Math.min(
        query.page,
        Math.max(1, Math.ceil(total / query.pageSize)),
      );
      const totals = await tx.invoice.aggregate({
        where,
        _sum: { amountExclTax: true, amountInclTax: true },
      });
      const rows = await tx.invoice.findMany({
        where,
        include,
        orderBy: [{ [query.sort]: query.order }, { id: "asc" }],
        skip: (page - 1) * query.pageSize,
        take: query.pageSize,
      });
      return {
        rows: rows.map(dto),
        total,
        query: { ...query, page },
        totals: {
          ht: totals._sum.amountExclTax?.toFixed(2) ?? "0.00",
          ttc: totals._sum.amountInclTax?.toFixed(2) ?? "0.00",
        },
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
export async function invoiceDetail(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const id = recordId.parse(input);
  await serviceAccess(db, actor, { action: "read", resource: "invoices" });
  const row = await db.invoice.findUnique({ where: { id }, include });
  if (!row) throw new ServiceError("NOT_FOUND", 404);
  return dto(row);
}
export async function invoiceOptions(db: PrismaClient, actor: Actor) {
  await serviceAccess(db, actor, { action: "read", resource: "invoices" });
  return {
    suppliers: await db.supplier.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    equipments: await db.equipment.findMany({
      select: { id: true, name: true, inventoryNumber: true },
      orderBy: { inventoryNumber: "asc" },
    }),
    subscriptions: await db.subscription.findMany({
      select: {
        id: true,
        plan: { select: { name: true, software: { select: { name: true } } } },
      },
      orderBy: { id: "asc" },
    }),
  };
}
export async function mutateInvoice(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = invoiceMutationSchema.parse(input);
  return transaction(
    db,
    actor,
    data.id ? (data.operation === "cancel" ? "archive" : "update") : "create",
    async (tx) => {
      if (data.id)
        await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${data.id} FOR UPDATE`;
      const old = data.id
        ? await tx.invoice.findUnique({ where: { id: data.id } })
        : null;
      if (data.id) checkVersion(old, data.updatedAt);
      if (data.operation !== "save") {
        if (!old) throw new ServiceError("NOT_FOUND", 404);
        const allowed =
          (data.operation === "pay" && old.status === "PENDING") ||
          (data.operation === "reopen" && old.status === "PAID") ||
          (data.operation === "cancel" && old.status === "PENDING");
        if (!allowed) throw new ServiceError("INVALID_TRANSITION", 409);
        if (
          data.operation === "pay" &&
          (!data.paidAt || data.paidAt > todayInParis())
        )
          throw new ServiceError("PAYMENT_DATE_REQUIRED");
        const status =
          data.operation === "pay"
            ? "PAID"
            : data.operation === "cancel"
              ? "CANCELLED"
              : "PENDING";
        await tx.invoice.update({
          where: { id: old.id },
          data: {
            status,
            paidAt: status === "PAID" ? new Date(data.paidAt!) : null,
          },
        });
        await writeAudit(tx, {
          userId: actor.userId,
          action: "INVOICE_STATUS_CHANGED",
          entityType: "Invoice",
          entityId: old.id,
          changes: { before: old.status, after: status },
        });
        return { id: old.id };
      }
      if (!data.fields) throw new ServiceError("INVALID_REQUEST");
      const { equipmentIds, subscriptionIds, ...fields } = data.fields;
      if (!invoiceAmountsMatch(fields))
        throw new ServiceError("INVOICE_TOTAL_MISMATCH");
      if (old && old.status !== "PENDING") {
        const previous = {
          number: old.number,
          supplierId: old.supplierId,
          issueDate: dateOnly(old.issueDate),
          dueDate: dateOnly(old.dueDate),
          amountExclTax: old.amountExclTax.toFixed(2),
          taxAmount: old.taxAmount.toFixed(2),
          amountInclTax: old.amountInclTax.toFixed(2),
          currency: old.currency,
        };
        if (
          Object.entries(previous).some(
            ([k, v]) => fields[k as keyof typeof fields] !== v,
          )
        )
          throw new ServiceError("INVOICE_FINANCIALS_LOCKED", 409);
      }
      if (
        !old &&
        data.initialStatus === "PAID" &&
        (!data.paidAt || data.paidAt > todayInParis())
      )
        throw new ServiceError("PAYMENT_DATE_REQUIRED");
      const record = {
        ...fields,
        searchText: normalizeSearch(fields.number),
        issueDate: new Date(fields.issueDate),
        dueDate: fields.dueDate ? new Date(fields.dueDate) : null,
      };
      const links = {
        equipments: { set: equipmentIds.map((id) => ({ id })) },
        subscriptions: { set: subscriptionIds.map((id) => ({ id })) },
      };
      const saved = old
        ? await tx.invoice.update({
            where: { id: old.id },
            data: { ...record, ...links },
          })
        : await tx.invoice.create({
            data: {
              ...record,
              status: data.initialStatus,
              paidAt:
                data.initialStatus === "PAID" ? new Date(data.paidAt!) : null,
              equipments: { connect: equipmentIds.map((id) => ({ id })) },
              subscriptions: { connect: subscriptionIds.map((id) => ({ id })) },
            },
          });
      await writeAudit(tx, {
        userId: actor.userId,
        action: old ? "INVOICE_UPDATED" : "INVOICE_CREATED",
        entityType: "Invoice",
        entityId: saved.id,
        changes: old
          ? { fields: Object.keys(fields) }
          : { status: saved.status },
      });
      await writeAudit(tx, {
        userId: actor.userId,
        action: "INVOICE_LINKS_UPDATED",
        entityType: "Invoice",
        entityId: saved.id,
        changes: {
          equipment: equipmentIds.length,
          subscriptions: subscriptionIds.length,
        },
      });
      return { id: saved.id };
    },
  );
}
export async function invoiceLinks(
  db: PrismaClient,
  actor: Actor,
  kind: "equipment" | "subscription",
  parentId: string,
) {
  recordId.parse(parentId);
  await serviceAccess(db, actor, { action: "read", resource: "invoices" });
  const where =
    kind === "equipment"
      ? { equipments: { some: { id: parentId } } }
      : { subscriptions: { some: { id: parentId } } };
  const [linked, available] = await Promise.all([
    db.invoice.findMany({ where, include, orderBy: { issueDate: "desc" } }),
    db.invoice.findMany({
      where: { NOT: where },
      select: {
        id: true,
        number: true,
        updatedAt: true,
        supplier: { select: { name: true } },
      },
      orderBy: { issueDate: "desc" },
    }),
  ]);
  return {
    linked: linked.map(dto),
    available: available.map((r) => ({
      ...r,
      updatedAt: r.updatedAt.toISOString(),
    })),
  };
}
export async function changeInvoiceLink(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const data = invoiceLinkSchema.parse(input);
  return transaction(db, actor, "update", async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${data.invoiceId} FOR UPDATE`;
    const old = await tx.invoice.findUnique({ where: { id: data.invoiceId } });
    checkVersion(old, data.updatedAt);
    const target = {
      [data.link ? "connect" : "disconnect"]: { id: data.parentId },
    };
    const row = await tx.invoice.update({
      where: { id: data.invoiceId },
      data:
        data.kind === "equipment"
          ? { equipments: target }
          : { subscriptions: target },
      include: {
        _count: { select: { equipments: true, subscriptions: true } },
      },
    });
    await writeAudit(tx, {
      userId: actor.userId,
      action: "INVOICE_LINKS_UPDATED",
      entityType: "Invoice",
      entityId: row.id,
      changes: {
        equipment: row._count.equipments,
        subscriptions: row._count.subscriptions,
      },
    });
  });
}
export async function exportInvoices(
  db: PrismaClient,
  actor: Actor,
  input: unknown,
) {
  const query = invoiceQuerySchema.parse(input);
  if (!query.from || !query.to || query.from > query.to)
    throw new ServiceError("EXPORT_PERIOD_REQUIRED", 422);
  return transaction(db, actor, "invoices:export", async (tx) => {
    const rows = await tx.invoice.findMany({
      where: whereQuery(query),
      include: { supplier: { select: { name: true } } },
      orderBy: [{ issueDate: "asc" }, { id: "asc" }],
      take: 10001,
    });
    if (rows.length > 10000) throw new ServiceError("EXPORT_LIMIT", 422);
    const csv =
      "\uFEFF" +
      csvRow([
        "numero",
        "fournisseur",
        "date_emission",
        "echeance",
        "date_paiement",
        "montant_ht_eur",
        "tva_eur",
        "montant_ttc_eur",
        "devise",
        "statut",
      ]) +
      rows
        .map((r) =>
          csvRow([
            r.number,
            r.supplier.name,
            dateOnly(r.issueDate)!,
            dateOnly(r.dueDate) ?? "",
            dateOnly(r.paidAt) ?? "",
            r.amountExclTax.toFixed(2).replace(".", ","),
            r.taxAmount.toFixed(2).replace(".", ","),
            r.amountInclTax.toFixed(2).replace(".", ","),
            r.currency,
            invoiceStatusLabels[r.status],
          ]),
        )
        .join("");
    await writeAudit(tx, {
      userId: actor.userId,
      action: "INVOICES_EXPORTED",
      entityType: "Invoice",
      changes: {
        count: rows.length,
        filters: {
          from: query.from,
          to: query.to,
          supplierId: query.supplierId,
          status: query.status,
          overdue: query.overdue,
          excludeCancelled: query.excludeCancelled,
          searchUsed: Boolean(query.q),
        },
      },
    });
    return csv;
  });
}
