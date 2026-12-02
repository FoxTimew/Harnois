"use server";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import {
  invoiceMutationSchema,
  invoiceLinkSchema,
} from "@/lib/invoice-validation";
import { requireUser } from "@/server/auth/require-user";
import { getDb } from "@/server/db";
import { mutateInvoice, changeInvoiceLink } from "@/server/services/invoices";
import { actionError, type ActionResult } from "@/lib/action-result";
export async function invoiceAction(
  input: unknown,
): Promise<ActionResult & { id?: string }> {
  try {
    const data = invoiceMutationSchema.parse(input);
    const { user, session } = await requireUser({
      headers: await headers(),
      permission: {
        action: data.id
          ? data.operation === "cancel"
            ? "archive"
            : "update"
          : "create",
        resource: "invoices",
      },
    });
    const result = await mutateInvoice(
      getDb(),
      { userId: user.id, sessionId: session.id },
      data,
    );
    revalidatePath("/invoices", "layout");
    revalidatePath("/equipment", "layout");
    revalidatePath("/subscriptions", "layout");
    return { ...result, success: "Facture enregistrée." };
  } catch (e) {
    return actionError(e);
  }
}
export async function invoiceLinkAction(input: unknown): Promise<ActionResult> {
  try {
    const data = invoiceLinkSchema.parse(input);
    const { user, session } = await requireUser({
      headers: await headers(),
      permission: { action: "update", resource: "invoices" },
    });
    await changeInvoiceLink(
      getDb(),
      { userId: user.id, sessionId: session.id },
      data,
    );
    revalidatePath("/invoices", "layout");
    revalidatePath("/equipment", "layout");
    revalidatePath("/subscriptions", "layout");
    return { success: "Rattachement enregistré." };
  } catch (e) {
    return actionError(e);
  }
}
