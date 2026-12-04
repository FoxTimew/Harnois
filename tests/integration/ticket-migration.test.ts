import { randomUUID } from "node:crypto";
import { it, expect } from "vitest";
import { Prisma, type TicketStatus } from "@/generated/prisma/client";
import { getDb } from "@/server/db";
import {
  effectiveTicketStatus,
  resolutionWindowMs,
} from "@/server/tickets/policy";
import { ticketStatusSql, ticketStatusWhere } from "@/server/tickets/query";
import { ticketStatuses } from "@/lib/ticket-validation";
const rollback = new Error("FIXTURE_ROLLBACK");
it("keeps all four partial indexes and the validated five-parent CHECK", async () => {
  const indexes = await getDb().$queryRaw<
    { indexname: string }[]
  >`SELECT indexname FROM pg_indexes WHERE schemaname='public' AND indexdef LIKE 'CREATE UNIQUE INDEX%' AND indexdef LIKE '% WHERE %'`;
  expect(indexes).toHaveLength(6);
  const checks = await getDb().$queryRaw<
    { definition: string }[]
  >`SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='"Attachment"'::regclass AND conname='Attachment_exactly_one_parent_check' AND convalidated`;
  expect(checks).toHaveLength(1);
  for (const column of [
    "invoiceId",
    "ticketId",
    "equipmentId",
    "softwareId",
    "ticketCommentId",
  ])
    expect(checks[0].definition).toContain(column);
});
it.each([0, 2])(
  "rejects a direct attachment insertion with %s parents",
  async (parents) => {
    await expect(
      getDb().$transaction(async (tx) => {
        const employee = await tx.employee.create({
          data: {
            email: randomUUID() + "@example.invalid",
            firstName: "Test",
            lastName: "Test",
            searchText: "test",
          },
        });
        const ticket = await tx.ticket.create({
          data: {
            title: "Test",
            description: "Test",
            searchText: "test",
            cycleStartedAt: new Date(),
            requesterId: employee.id,
          },
        });
        const comment = await tx.ticketComment.create({
          data: { ticketId: ticket.id, body: "Test", isInternal: true },
        });
        await tx.attachment.create({
          data: {
            fileName: "test.pdf",
            mimeType: "application/pdf",
            sizeBytes: 1,
            storageKey: randomUUID(),
            sha256: "a".repeat(64),
            ...(parents
              ? { ticketId: ticket.id, ticketCommentId: comment.id }
              : {}),
          },
        });
      }),
    ).rejects.toMatchObject({ code: "P2039" });
  },
);
it("accepts a comment as the sole parent and preserves SQL/pure policy agreement", async () => {
  const now = new Date("2027-03-28T04:30:00Z");
  await expect(
    getDb().$transaction(async (tx) => {
      const employee = await tx.employee.create({
        data: {
          email: randomUUID() + "@example.invalid",
          firstName: "Test",
          lastName: "Test",
          searchText: "test",
        },
      });
      const ids: string[] = [];
      for (const status of ticketStatuses)
        for (const offset of [-1, 0, 1]) {
          const ticket = await tx.ticket.create({
            data: {
              status,
              title: "Test",
              description: "Test",
              searchText: "test",
              cycleStartedAt: now,
              requesterId: employee.id,
              resolvedAt: new Date(now.getTime() - resolutionWindowMs + offset),
            },
          });
          ids.push(ticket.id);
          const rows = await tx.$queryRaw<{ status: TicketStatus }[]>(
            Prisma.sql`SELECT ${ticketStatusSql(now)} AS status FROM "Ticket" t WHERE t.id=${ticket.id}`,
          );
          expect(rows[0].status).toBe(effectiveTicketStatus(ticket, now));
          for (const desired of ticketStatuses)
            expect(
              await tx.ticket.count({
                where: {
                  AND: [{ id: ticket.id }, ticketStatusWhere(desired, now)],
                },
              }),
            ).toBe(Number(rows[0].status === desired));
        }
      const comment = await tx.ticketComment.create({
        data: { ticketId: ids[0], body: "Test", isInternal: true },
      });
      const attachment = await tx.attachment.create({
        data: {
          ticketCommentId: comment.id,
          fileName: "test.pdf",
          mimeType: "application/pdf",
          sizeBytes: 1,
          storageKey: randomUUID(),
          sha256: "a".repeat(64),
        },
      });
      expect(attachment.ticketId).toBeNull();
      throw rollback;
    }),
  ).rejects.toBe(rollback);
});
