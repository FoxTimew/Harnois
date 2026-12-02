import { z } from "zod";
import { recordId } from "./admin-validation";
import { dateOnlySchema } from "./date-only";
import { currencySchema } from "./validation";
import { tableQuerySchema } from "./table-query";
import { websiteSchema, optionalText } from "./software-validation";
export const invoiceStatusSchema = z.enum(["PENDING", "PAID", "CANCELLED"]);
export const invoiceStatusLabels = {
  PENDING: "À payer",
  PAID: "Payée",
  CANCELLED: "Annulée",
} as const;
export const invoiceAmountSchema = z
  .string()
  .trim()
  .max(30)
  .transform((v) => v.replace(/[\u0020\u00a0\u202f]/g, "").replace(",", "."))
  .pipe(
    z
      .string()
      .regex(
        /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/,
        "Montant positif, avec deux décimales maximum.",
      ),
  )
  .transform((v) => {
    const [whole, fraction = ""] = v.split(".");
    return whole + "." + fraction.padEnd(2, "0");
  });
const ids = z
  .array(recordId)
  .max(2000)
  .refine((v) => new Set(v).size === v.length)
  .default([]);
export const invoiceFieldsSchema = z
  .object({
    number: z.string().trim().min(1).max(160),
    supplierId: recordId,
    issueDate: dateOnlySchema,
    dueDate: dateOnlySchema.nullable().default(null),
    amountExclTax: invoiceAmountSchema,
    taxAmount: invoiceAmountSchema,
    amountInclTax: invoiceAmountSchema,
    currency: currencySchema.default("EUR"),
    externalUrl: websiteSchema,
    notes: optionalText(4000),
    equipmentIds: ids,
    subscriptionIds: ids,
  })
  .strict()
  .refine((v) => !v.dueDate || v.dueDate >= v.issueDate, {
    path: ["dueDate"],
    message: "L’échéance précède la date d’émission.",
  });
export const invoiceMutationSchema = z
  .object({
    id: recordId.optional(),
    updatedAt: z.iso.datetime().optional(),
    operation: z.enum(["save", "pay", "reopen", "cancel"]).default("save"),
    initialStatus: z.enum(["PENDING", "PAID"]).default("PENDING"),
    paidAt: dateOnlySchema.nullable().default(null),
    fields: invoiceFieldsSchema.optional(),
  })
  .strict();
export const invoiceQuerySchema = tableQuerySchema.extend({
  excludeCancelled: z.enum(["true"]).optional().catch(undefined),
  from: dateOnlySchema.optional().catch(undefined),
  to: dateOnlySchema.optional().catch(undefined),
  supplierId: recordId.optional().catch(undefined),
  status: invoiceStatusSchema.optional().catch(undefined),
  overdue: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  sort: z
    .enum(["issueDate", "dueDate", "number", "amountInclTax", "status"])
    .catch("issueDate"),
  order: z.enum(["asc", "desc"]).catch("desc"),
});
export type InvoiceQuery = z.infer<typeof invoiceQuerySchema>;
export const invoiceLinkSchema = z
  .object({
    invoiceId: recordId,
    updatedAt: z.iso.datetime(),
    kind: z.enum(["equipment", "subscription"]),
    parentId: recordId,
    link: z.boolean(),
  })
  .strict();
export const invoiceMessages: Record<string, string> = {
  INVOICE_TOTAL_MISMATCH:
    "Le montant HT additionné à la TVA doit être exactement égal au TTC.",
  DUPLICATE_INVOICE: "Ce numéro de facture existe déjà pour ce fournisseur.",
  INVOICE_FINANCIALS_LOCKED:
    "Les champs financiers sont verrouillés. Corrigez d’abord le statut de paiement si nécessaire.",
  PAYMENT_DATE_REQUIRED: "Renseignez une date de paiement non future.",
  EXPORT_PERIOD_REQUIRED:
    "Choisissez une période d’émission complète et valide pour l’export.",
};
