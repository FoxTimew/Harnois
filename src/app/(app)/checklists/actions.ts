"use server";
import { z } from "zod";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/server/auth/require-user";
import { getDb } from "@/server/db";
import {
  launchChecklistSchema,
  templateSchema,
  checklistMutationSchema,
  checklistItemMutationSchema,
  executeChecklistSchema,
} from "@/lib/checklist-validation";
import {
  checklistEmployeeStatusSchema,
  transitionChecklistEmployee,
} from "@/server/services/checklist-employee-status";
import {
  launchChecklist,
  mutateChecklist,
  mutateChecklistItem,
} from "@/server/services/checklists";
import { saveChecklistTemplate } from "@/server/services/checklist-templates";
import { executeChecklistAction } from "@/server/checklists/actions";
import { ServiceError } from "@/server/services/errors";
export async function checklistAction(
  kind: string,
  input: unknown,
): Promise<{ id?: string; error?: string; success?: string }> {
  try {
    const operation = z
      .enum([
        "template",
        "launch",
        "checklist",
        "item",
        "execute",
        "employee-status",
      ])
      .parse(kind);
    const schemas = {
      template: templateSchema,
      launch: launchChecklistSchema,
      checklist: checklistMutationSchema,
      item: checklistItemMutationSchema,
      execute: executeChecklistSchema,
      "employee-status": checklistEmployeeStatusSchema,
    };
    const parsed = schemas[operation].parse(input);
    const { user, session } = await requireUser({
      headers: await headers(),
      permission: {
        action: operation === "template" ? "update" : "update",
        resource:
          operation === "template" ? "checklistTemplates" : "checklists",
      },
    });
    const actor = { userId: user.id, sessionId: session.id },
      db = getDb();
    const result =
      operation === "template"
        ? await saveChecklistTemplate(db, actor, parsed)
        : operation === "launch"
          ? await launchChecklist(db, actor, parsed)
          : operation === "checklist"
            ? await mutateChecklist(db, actor, parsed)
            : operation === "item"
              ? await mutateChecklistItem(db, actor, parsed)
              : operation === "execute"
                ? await executeChecklistAction(db, actor, parsed)
                : await transitionChecklistEmployee(db, actor, parsed);
    for (const path of [
      "/checklists",
      "/employees",
      "/dashboard",
      "/equipment",
      "/licenses",
      "/accounts",
      "/admin/users",
    ])
      revalidatePath(path, "layout");
    return { ...result, success: "Modification enregistrée." };
  } catch (error) {
    return {
      error: error instanceof ServiceError ? error.code : "INVALID_REQUEST",
    };
  }
}
