-- CreateEnum
CREATE TYPE "RetentionScope" AS ENUM ('BUSINESS_ARCHIVE', 'AUDIT', 'NOTIFICATIONS');

-- CreateEnum
CREATE TYPE "RetentionDecision" AS ENUM ('RETAIN', 'REFER_FOR_ERASURE', 'RELEASE');

-- CreateTable
CREATE TABLE "RetentionHold" (
    "id" TEXT NOT NULL,
    "scope" "RetentionScope" NOT NULL,
    "decision" "RetentionDecision" NOT NULL,
    "employeeId" TEXT,
    "reason" VARCHAR(2000) NOT NULL,
    "decidedById" TEXT,
    "reviewDueAt" DATE NOT NULL,
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RetentionHold_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RetentionHold_employeeId_createdAt_idx" ON "RetentionHold"("employeeId", "createdAt");

-- CreateIndex
CREATE INDEX "RetentionHold_scope_releasedAt_idx" ON "RetentionHold"("scope", "releasedAt");

-- CreateIndex
CREATE INDEX "RetentionHold_reviewDueAt_idx" ON "RetentionHold"("reviewDueAt");

-- AddForeignKey
ALTER TABLE "RetentionHold" ADD CONSTRAINT "RetentionHold_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetentionHold" ADD CONSTRAINT "RetentionHold_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
