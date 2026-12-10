-- CreateEnum
CREATE TYPE "EmployeePrivacyState" AS ENUM ('NORMAL', 'ERASING', 'ERASED');

-- CreateEnum
CREATE TYPE "PrivacyOperationStatus" AS ENUM ('QUEUED', 'RUNNING', 'WAITING_STORAGE', 'COMPLETE');

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "erasedAt" TIMESTAMP(3),
ADD COLUMN     "privacyState" "EmployeePrivacyState" NOT NULL DEFAULT 'NORMAL';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "erasedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PrivacyOperation" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "subjectUserId" TEXT,
    "confirmedById" TEXT NOT NULL,
    "status" "PrivacyOperationStatus" NOT NULL DEFAULT 'QUEUED',
    "scopeDigest" CHAR(64) NOT NULL,
    "ledgerDigest" CHAR(64),
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrivacyOperation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrivacyOperationItem" (
    "id" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "entityId" TEXT NOT NULL,
    "storageKey" TEXT,
    "doneAt" TIMESTAMP(3),

    CONSTRAINT "PrivacyOperationItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PrivacyOperation_status_confirmedAt_idx" ON "PrivacyOperation"("status", "confirmedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PrivacyOperation_employeeId_key" ON "PrivacyOperation"("employeeId");

-- CreateIndex
CREATE INDEX "PrivacyOperationItem_operationId_doneAt_id_idx" ON "PrivacyOperationItem"("operationId", "doneAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PrivacyOperationItem_operationId_kind_entityId_key" ON "PrivacyOperationItem"("operationId", "kind", "entityId");

-- CreateIndex
CREATE INDEX "Employee_privacyState_status_endDate_idx" ON "Employee"("privacyState", "status", "endDate");

-- AddForeignKey
ALTER TABLE "PrivacyOperation" ADD CONSTRAINT "PrivacyOperation_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrivacyOperationItem" ADD CONSTRAINT "PrivacyOperationItem_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "PrivacyOperation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
