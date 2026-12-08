import type {
  ChecklistActionKey,
  ChecklistStatus,
  UserRole,
} from "@/generated/prisma/client";
import { addCivilDays, todayInParis } from "@/lib/date-only";
export const activeChecklistStatuses = ["PENDING", "IN_PROGRESS"] as const;
export function checklistActive(status: ChecklistStatus) {
  return status === "PENDING" || status === "IN_PROGRESS";
}
export function actionRoles(action: ChecklistActionKey | null): UserRole[] {
  if (action === "DEACTIVATE_USER") return ["ADMIN"];
  if (action && !["RETURN_ALL_EQUIPMENT", "ASSIGN_EQUIPMENT"].includes(action))
    return ["ADMIN", "IT_MANAGER"];
  return ["ADMIN", "IT_MANAGER", "TECHNICIAN"];
}
export function itemDeadline(reference: string | null, offset: number | null) {
  return reference !== null && offset !== null
    ? addCivilDays(reference, offset)
    : null;
}
export function effectiveItemDone(
  item: { isDone: boolean; actionKey: ChecklistActionKey | null },
  satisfied: boolean,
  status: ChecklistStatus,
) {
  return (
    item.isDone && (!checklistActive(status) || !item.actionKey || satisfied)
  );
}
export function itemOverdue(
  dueDate: string | null,
  done: boolean,
  status: ChecklistStatus,
  today = todayInParis(),
) {
  return (
    checklistActive(status) && !done && dueDate !== null && dueDate < today
  );
}
