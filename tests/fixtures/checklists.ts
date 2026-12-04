import { randomUUID } from "node:crypto";
import type {
  UserRole,
  ChecklistActionKey,
  ChecklistType,
} from "@/generated/prisma/client";
import type { AuthFixture } from "./auth";
import { saveChecklistTemplate } from "@/server/services/checklist-templates";
import { launchChecklist } from "@/server/services/checklists";
export async function checklistIdentity(
  f: AuthFixture,
  role: UserRole = "ADMIN",
) {
  const user = await f.user(role, false);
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
export async function checklistFixture(
  f: AuthFixture,
  options: {
    actions?: (ChecklistActionKey | null)[];
    type?: ChecklistType;
  } = {},
) {
  const identity = await checklistIdentity(f);
  const employee = await f.db.employee.create({
    data: {
      firstName: "Camille",
      lastName: "Fictive",
      email: f.email(),
      searchText: "camille fictive",
      status: "OFFBOARDING",
      startDate: new Date("2026-01-01"),
      endDate: new Date("2026-02-01"),
    },
  });
  const fields = {
    name: randomUUID(),
    type: options.type ?? "OFFBOARDING",
    items: (options.actions ?? [null, null]).map((actionKey, i) => ({
      label: `Tâche ${i + 1}`,
      actionKey,
      isRequired: true,
      dueOffsetDays: 0,
    })),
  };
  const template = await saveChecklistTemplate(f.db, identity.actor, fields);
  const checklist = await launchChecklist(f.db, identity.actor, {
    employeeId: employee.id,
    templateId: template.id,
  });
  return { ...identity, employee, template, checklist, fields };
}
