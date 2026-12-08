import type { PrismaClient } from "../../src/generated/prisma/client";
/** Fixture only: use the container/database clock, never a future Windows timestamp. */
export async function verifyBrowserFixtureSession(
  db: Pick<PrismaClient, "$executeRaw">,
  userId: string,
) {
  await db.$executeRaw`UPDATE "Session" SET "mfaVerifiedAt"=clock_timestamp()-interval '1 second', "mfaMethod"='TOTP' WHERE "userId"=${userId}`;
}

/** Docker Desktop clock corrections can briefly place a real proof in the future.
 * Wait for a positive age, without changing the proof or relaxing the application policy. */
export async function waitForBrowserMfaClock(
  db: Pick<PrismaClient, "$queryRaw">,
  userId: string,
) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const rows = await db.$queryRaw<
      { age: number }[]
    >`SELECT extract(epoch FROM (clock_timestamp()-"mfaVerifiedAt"))*1000 AS age FROM "Session" WHERE "userId"=${userId} AND "mfaVerifiedAt" IS NOT NULL ORDER BY "createdAt" DESC LIMIT 1`;
    if (Number(rows[0]?.age) >= 1000) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(
    "Browser fixture MFA proof did not reach a positive clock age",
  );
}
