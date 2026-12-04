import type { PrismaClient } from "../../src/generated/prisma/client";
/** Fixture only: use the container/database clock, never a future Windows timestamp. */
export async function verifyBrowserFixtureSession(
  db: Pick<PrismaClient, "$executeRaw">,
  userId: string,
) {
  await db.$executeRaw`UPDATE "Session" SET "mfaVerifiedAt"=clock_timestamp()-interval '1 second', "mfaMethod"='TOTP' WHERE "userId"=${userId}`;
}
