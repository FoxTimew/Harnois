-- AlterTable
ALTER TABLE "License" ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "SoftwareAccount" ADD COLUMN     "passwordManagerLocation" VARCHAR(255);

-- AlterTable
ALTER TABLE "SoftwarePlan" ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "Software_supplierId_idx" ON "Software"("supplierId");

-- CreateIndex
CREATE INDEX "SoftwareAccount_status_lastReviewedAt_idx" ON "SoftwareAccount"("status", "lastReviewedAt");

-- CreateIndex
CREATE INDEX "Subscription_organizationId_idx" ON "Subscription"("organizationId");

-- CreateIndex
CREATE INDEX "Subscription_endDate_idx" ON "Subscription"("endDate");
