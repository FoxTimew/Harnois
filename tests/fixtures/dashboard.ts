import { createDashboardScenario } from "./dashboard-data";
import { randomUUID } from "node:crypto";
import type { UserRole } from "@/generated/prisma/client";
import { todayInParis } from "@/lib/date-only";
import { authFixture } from "./auth";
export function dashboardFixture() {
  const f = authFixture(),
    prefix = "Phase08 " + randomUUID(),
    today = todayInParis();
  async function identity(role: UserRole = "ADMIN", employeeId?: string) {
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
        expiresAt: new Date(Date.now() + 3600000),
        mfaVerifiedAt: role !== "EMPLOYEE" ? new Date() : null,
      },
    });
    return { user, actor: { userId: user.id, sessionId: session.id } };
  }
  const scenario = () => createDashboardScenario(f.db, prefix, today, f.email);
  return { ...f, prefix, today, identity, scenario };
}
