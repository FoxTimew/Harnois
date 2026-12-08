import { expect, it } from "vitest";
import { getDb } from "@/server/db";
it("preserves four historical partial indexes, adds the two type-specific ones and keeps both CHECKs validated", async () => {
  const rows = await getDb().$queryRaw<
    { indexname: string; indexdef: string }[]
  >`SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND indexdef LIKE 'CREATE UNIQUE INDEX%' AND indexdef LIKE '% WHERE %'`;
  expect(rows).toHaveLength(6);
  const indexes = rows.filter((i) =>
    i.indexname.startsWith("Checklist_active_"),
  );
  expect(indexes).toHaveLength(2);
  expect(
    indexes.find((i) => i.indexname === "Checklist_active_employee_type_key")
      ?.indexdef,
  ).toContain("OFFBOARDING");
  expect(
    indexes.find((i) => i.indexname === "Checklist_active_other_template_key")
      ?.indexdef,
  ).toContain('"templateId"');
  const checks = await getDb().$queryRaw<
    { conname: string; definition: string }[]
  >`SELECT conname,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conname IN ('Attachment_exactly_one_parent_check','ChecklistItem_at_most_one_source_check') AND convalidated`;
  expect(checks).toHaveLength(2);
  expect(
    checks.find((c) => c.conname.startsWith("Attachment"))?.definition,
  ).toContain('"ticketCommentId"');
  expect(
    checks.find((c) => c.conname.startsWith("ChecklistItem"))?.definition,
  ).toContain('"sourceAccessId"');
});
