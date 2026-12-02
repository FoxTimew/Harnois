import { z } from "zod";
import { recordId } from "./admin-validation";
import { currencySchema, emailSchema } from "./validation";
import { euroAmountSchema } from "./money";
import { dateOnlySchema } from "./date-only";
import { tableQuerySchema } from "./table-query";
export const optionalText = (max = 255) =>
  z.string().trim().max(max).nullable().default(null);
export const websiteSchema = z
  .url()
  .refine((v) => /^https?:\/\//.test(v), "Utilisez une URL http ou https.")
  .nullable()
  .default(null);
export const cycleSchema = z.enum(["MONTHLY", "YEARLY", "ONE_TIME"]);
export const cycleLabels = {
  MONTHLY: "Mensuel",
  YEARLY: "Annuel",
  ONE_TIME: "Achat unique",
} as const;
export const reviewLabels: Record<string, string> = {
  DEPARTED: "Employé parti",
  SHARED_NO_MFA: "Partagé sans MFA",
  OVERDUE: "Revue de plus de 90 jours ou absente",
};
const version = {
  id: recordId.optional(),
  updatedAt: z.iso.datetime().optional(),
};
export const softwareFieldsSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    vendor: optionalText(),
    category: optionalText(100),
    website: websiteSchema,
    description: optionalText(4000),
    supplierId: recordId.nullable().default(null),
  })
  .strict();
export const softwareMutationSchema = z
  .object({
    ...version,
    operation: z.enum(["save", "delete"]).default("save"),
    fields: softwareFieldsSchema,
  })
  .strict();
export const planFieldsSchema = z
  .object({
    softwareId: recordId,
    name: z.string().trim().min(1).max(160),
    billingCycle: cycleSchema,
    listPrice: euroAmountSchema.nullable().default(null),
    currency: currencySchema.default("EUR"),
  })
  .strict();
export const planMutationSchema = z
  .object({
    ...version,
    operation: z.enum(["save", "delete"]).default("save"),
    fields: planFieldsSchema,
  })
  .strict();
export const subscriptionFieldsSchema = z
  .object({
    planId: recordId,
    organizationId: recordId.nullable().default(null),
    seats: z.number().int().min(1).max(1000000),
    unitPrice: euroAmountSchema,
    billingCycle: cycleSchema,
    currency: currencySchema.default("EUR"),
    startDate: dateOnlySchema,
    renewalDate: dateOnlySchema.nullable().default(null),
    endDate: dateOnlySchema.nullable().default(null),
    autoRenew: z.boolean(),
    contractRef: optionalText(),
    notes: optionalText(4000),
  })
  .strict()
  .superRefine((s, ctx) => {
    if (s.endDate && s.endDate < s.startDate)
      ctx.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "La fin précède le début.",
      });
    if (s.renewalDate && s.renewalDate < s.startDate)
      ctx.addIssue({
        code: "custom",
        path: ["renewalDate"],
        message: "L’échéance précède le début.",
      });
    if (s.billingCycle === "ONE_TIME" && (s.autoRenew || s.renewalDate))
      ctx.addIssue({
        code: "custom",
        path: ["autoRenew"],
        message: "Un achat unique ne se renouvelle pas.",
      });
  });
export const subscriptionMutationSchema = z
  .object({
    ...version,
    operation: z.enum(["save", "activate", "cancel", "renew"]).default("save"),
    initialStatus: z.enum(["ACTIVE", "TRIAL"]).default("ACTIVE"),
    fields: subscriptionFieldsSchema,
  })
  .strict();
export const licenseGrantSchema = z
  .object({
    subscriptionId: recordId,
    employeeIds: z
      .array(recordId)
      .min(1)
      .max(100)
      .refine((v) => new Set(v).size === v.length, "Employés en double."),
  })
  .strict();
export const revokeSchema = z
  .object({
    ids: z
      .array(recordId)
      .min(1)
      .max(100)
      .refine((v) => new Set(v).size === v.length),
  })
  .strict();
export const licenseKeySchema = z
  .object({
    id: recordId,
    updatedAt: z.iso.datetime(),
    value: z.string().trim().min(1).max(4000),
  })
  .strict();
export const accountIdentifierSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .transform((value, ctx) => {
    if (!value.includes("@")) return value;
    const result = emailSchema.safeParse(value);
    if (!result.success) {
      ctx.addIssue({ code: "custom", message: "Adresse email invalide." });
      return z.NEVER;
    }
    return result.data;
  });
export const accountFieldsSchema = z
  .object({
    softwareId: recordId,
    identifier: accountIdentifierSchema,
    isShared: z.boolean(),
    status: z.enum(["ACTIVE", "SUSPENDED", "DELETED"]),
    mfaEnabled: z.boolean(),
    url: websiteSchema,
    notes: optionalText(4000),
    passwordManagerLocation: optionalText(),
  })
  .strict();
export const accountMutationSchema = z
  .object({ ...version, fields: accountFieldsSchema })
  .strict();
export const accessGrantSchema = z
  .object({
    accountId: recordId,
    employeeIds: licenseGrantSchema.shape.employeeIds,
    role: optionalText(100),
  })
  .strict();
export const departureEntitlementsSchema = z
  .object({
    employeeId: recordId,
    kind: z.enum(["all", "licenses", "accesses"]),
  })
  .strict();
export const softwareQuerySchema = tableQuerySchema.extend({
  sort: z
    .enum(["name", "status", "nextRenewal", "used", "priority"])
    .catch("name"),
  softwareId: recordId.optional().catch(undefined),
  subscriptionId: recordId.optional().catch(undefined),
  organizationId: recordId.optional().catch(undefined),
  employeeId: recordId.optional().catch(undefined),
  status: z
    .enum([
      "ACTIVE",
      "TRIAL",
      "UPCOMING",
      "CANCELLED",
      "EXPIRED",
      "SUSPENDED",
      "DELETED",
    ])
    .optional()
    .catch(undefined),
  review: z.enum(["true"]).optional().catch(undefined),
  reviewReason: z
    .enum(["DEPARTED", "SHARED_NO_MFA", "OVERDUE"])
    .optional()
    .catch(undefined),
  capacity: z.enum(["available", "full"]).optional().catch(undefined),
  renewalDays: z.enum(["30", "60"]).optional().catch(undefined),
  current: z.enum(["true"]).optional().catch(undefined),
  departed: z.enum(["true"]).optional().catch(undefined),
  oneTimeYear: z
    .string()
    .regex(/^\d{4}$/)
    .optional()
    .catch(undefined),
});
export type SoftwareQuery = z.infer<typeof softwareQuerySchema>;
export const licenseRemovalReminder =
  "Retiré dans Harnois. Pensez à libérer la licence chez l’éditeur.";
export const accessRemovalReminder =
  "Retiré dans Harnois. Pensez à révoquer l’accès sur la plateforme.";
