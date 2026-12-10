-- CreateEnum
CREATE TYPE "EncryptionRotationPhase" AS ENUM ('ROTATE', 'VERIFY', 'COMPLETE');

-- CreateEnum
CREATE TYPE "EncryptionRotationCategory" AS ENUM ('TOTP', 'LICENSE', 'NOTIFICATION');

-- CreateTable
CREATE TABLE "EncryptionRotation" (
    "id" TEXT NOT NULL,
    "targetKeyId" TEXT NOT NULL,
    "keyFingerprint" TEXT NOT NULL,
    "phase" "EncryptionRotationPhase" NOT NULL DEFAULT 'ROTATE',
    "category" "EncryptionRotationCategory" NOT NULL DEFAULT 'TOTP',
    "cursor" TEXT,
    "totpCount" INTEGER NOT NULL DEFAULT 0,
    "licenseCount" INTEGER NOT NULL DEFAULT 0,
    "notificationCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "EncryptionRotation_pkey" PRIMARY KEY ("id")
);
