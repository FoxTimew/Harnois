/*
  Warnings:

  - A unique constraint covering the columns `[employeeId,type]` on the table `Checklist` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[employeeId,templateId]` on the table `Checklist` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[checklistId,sourceLicenseId]` on the table `ChecklistItem` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[checklistId,sourceAccessId]` on the table `ChecklistItem` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[seedKey]` on the table `ChecklistTemplate` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "ChecklistActionKey" AS ENUM ('RETURN_ALL_EQUIPMENT', 'REVOKE_ALL_LICENSES', 'REVOKE_ALL_ACCESSES', 'DEACTIVATE_USER', 'INVITE_EMPLOYEE', 'ASSIGN_EQUIPMENT', 'GRANT_LICENSES', 'GRANT_ACCOUNT_ACCESSES');

-- CreateEnum
CREATE TYPE "ChecklistEventType" AS ENUM ('LAUNCHED', 'STARTED', 'CANCELLED', 'COMPLETED', 'REOPENED', 'RESCHEDULED', 'ITEM_ASSIGNED', 'ITEM_CHECKED', 'ITEM_UNCHECKED', 'ITEM_COMMENTED', 'ITEM_GENERATED', 'ACTION_EXECUTED', 'ITEM_OVERDUE');

-- DropForeignKey
ALTER TABLE "Checklist" DROP CONSTRAINT "Checklist_templateId_fkey";

-- DropForeignKey
ALTER TABLE "ChecklistItem" DROP CONSTRAINT "ChecklistItem_checklistId_fkey";

-- DropForeignKey
ALTER TABLE "ChecklistTemplateItem" DROP CONSTRAINT "ChecklistTemplateItem_templateId_fkey";

-- AlterTable
ALTER TABLE "Checklist" ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "description" TEXT,
ADD COLUMN     "referenceDate" DATE,
ADD COLUMN     "startedAt" TIMESTAMP(3),
ADD COLUMN     "templateVersion" INTEGER,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "ChecklistItem" ADD COLUMN     "actionEvidence" JSONB,
ADD COLUMN     "actionKey" "ChecklistActionKey",
ADD COLUMN     "assigneeId" TEXT,
ADD COLUMN     "defaultAssigneeRole" "UserRole",
ADD COLUMN     "dueOffsetDays" INTEGER,
ADD COLUMN     "sourceAccessId" TEXT,
ADD COLUMN     "sourceLicenseId" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "ChecklistTemplate" ADD COLUMN     "seedKey" TEXT,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "ChecklistTemplateItem" ADD COLUMN     "actionKey" "ChecklistActionKey",
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "ChecklistEvent" (
    "id" TEXT NOT NULL,
    "checklistId" TEXT NOT NULL,
    "itemId" TEXT,
    "actorId" TEXT,
    "type" "ChecklistEventType" NOT NULL,
    "metadata" JSONB NOT NULL,
    "message" TEXT,
    "dedupeKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChecklistEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistEvent_dedupeKey_key" ON "ChecklistEvent"("dedupeKey");

-- CreateIndex
CREATE INDEX "ChecklistEvent_checklistId_createdAt_id_idx" ON "ChecklistEvent"("checklistId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "ChecklistEvent_itemId_createdAt_id_idx" ON "ChecklistEvent"("itemId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Checklist_status_type_createdAt_idx" ON "Checklist"("status", "type", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Checklist_active_employee_type_key" ON "Checklist"("employeeId", "type") WHERE ("type" IN ('ONBOARDING', 'OFFBOARDING') AND "status" IN ('PENDING', 'IN_PROGRESS'));

-- CreateIndex
CREATE UNIQUE INDEX "Checklist_active_other_template_key" ON "Checklist"("employeeId", "templateId") WHERE ("type" = 'OTHER' AND "status" IN ('PENDING', 'IN_PROGRESS'));

-- CreateIndex
CREATE INDEX "ChecklistItem_assigneeId_isDone_dueDate_idx" ON "ChecklistItem"("assigneeId", "isDone", "dueDate");

-- CreateIndex
CREATE INDEX "ChecklistItem_isDone_dueDate_idx" ON "ChecklistItem"("isDone", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistItem_checklistId_sourceLicenseId_key" ON "ChecklistItem"("checklistId", "sourceLicenseId");

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistItem_checklistId_sourceAccessId_key" ON "ChecklistItem"("checklistId", "sourceAccessId");

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistTemplate_seedKey_key" ON "ChecklistTemplate"("seedKey");

-- AddForeignKey
ALTER TABLE "ChecklistTemplateItem" ADD CONSTRAINT "ChecklistTemplateItem_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ChecklistTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checklist" ADD CONSTRAINT "Checklist_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ChecklistTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistItem" ADD CONSTRAINT "ChecklistItem_checklistId_fkey" FOREIGN KEY ("checklistId") REFERENCES "Checklist"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistItem" ADD CONSTRAINT "ChecklistItem_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistItem" ADD CONSTRAINT "ChecklistItem_sourceLicenseId_fkey" FOREIGN KEY ("sourceLicenseId") REFERENCES "License"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistItem" ADD CONSTRAINT "ChecklistItem_sourceAccessId_fkey" FOREIGN KEY ("sourceAccessId") REFERENCES "AccountAccess"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistEvent" ADD CONSTRAINT "ChecklistEvent_checklistId_fkey" FOREIGN KEY ("checklistId") REFERENCES "Checklist"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistEvent" ADD CONSTRAINT "ChecklistEvent_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ChecklistItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistEvent" ADD CONSTRAINT "ChecklistEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Fail before altering data if legacy active checklists violate the validated policy.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "Checklist" WHERE "type" IN ('ONBOARDING', 'OFFBOARDING') AND "status" IN ('PENDING','IN_PROGRESS') GROUP BY "employeeId", "type" HAVING count(*) > 1)
    OR EXISTS (SELECT 1 FROM "Checklist" WHERE "type" = 'OTHER' AND "templateId" IS NOT NULL AND "status" IN ('PENDING','IN_PROGRESS') GROUP BY "employeeId", "templateId" HAVING count(*) > 1)
  THEN RAISE EXCEPTION 'Duplicate active checklists: reconcile explicitly before migration'; END IF;
END $$;


-- A generated reminder has at most one immutable source; manual tasks have none.
ALTER TABLE "ChecklistItem" ADD CONSTRAINT "ChecklistItem_at_most_one_source_check"
CHECK (num_nonnulls("sourceLicenseId", "sourceAccessId") <= 1);
