import { randomUUID } from "node:crypto";
import type { UserRole } from "@/generated/prisma/client";
import type { AuthFixture } from "./auth";
export async function ticketEmployee(f: AuthFixture) {
  return f.db.employee.create({
    data: {
      email: f.email(),
      firstName: "Camille",
      lastName: "Fictif",
      searchText: "camille fictif",
      status: "ACTIVE",
    },
  });
}
export async function ticketIdentity(
  f: AuthFixture,
  role: UserRole = "ADMIN",
  employeeId?: string,
) {
  const user = await f.user(role, false);
  if (employeeId)
    await f.db.user.update({ where: { id: user.id }, data: { employeeId } });
  if (role !== "EMPLOYEE")
    await f.db.totpFactor.create({
      data: {
        userId: user.id,
        secretEncrypted: "fixture",
        confirmedAt: new Date(),
      },
    });
  const session = await f.db.session.create({
    data: {
      userId: user.id,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 3600_000),
      mfaVerifiedAt: role !== "EMPLOYEE" ? new Date() : null,
    },
  });
  return { userId: user.id, sessionId: session.id };
}
export const ticketFields = {
  title: "Écran de démonstration",
  description: "Description confidentielle de test\nDeuxième ligne",
  type: "INCIDENT",
  priority: "MEDIUM",
} as const;
