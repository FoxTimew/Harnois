import { zodResolver } from "@hookform/resolvers/zod";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { templateSchema } from "@/lib/checklist-validation";
import { invoiceFieldsSchema } from "@/lib/invoice-validation";
import { recoveryCodeSchema } from "@/lib/mfa-validation";
import { loginSchema, registrationSchema } from "@/lib/validation";

const options = { fields: {}, shouldUseNativeValidation: false };
const invoice = {
  number: " DEMO-12 ",
  supplierId: "fixture-supplier",
  issueDate: "2026-12-01",
  amountExclTax: "1 234,50",
  taxAmount: "246,90",
  amountInclTax: "1 481,40",
  externalUrl: null,
  notes: "",
};

describe("React Hook Form Zod resolver compatibility", () => {
  it("submits normalized login values without changing the original input", async () => {
    const input = { email: " Alice@EXAMPLE.COM ", password: "password" };
    const result = await zodResolver(loginSchema)(input, undefined, options);
    expect(result).toEqual({
      errors: {},
      values: { email: "alice@example.com", password: "password" },
    });
    expect(input.email).toBe(" Alice@EXAMPLE.COM ");
  });

  it("returns field errors and no submit values for an invalid registration", async () => {
    const result = await zodResolver(registrationSchema)(
      { name: " ", email: "invalid", password: "short" },
      undefined,
      { ...options, criteriaMode: "all" },
    );
    expect(result.values).toEqual({});
    expect(result.errors).toMatchObject({
      name: { message: "Renseignez votre nom." },
      email: { type: "invalid_format" },
      password: { message: "Au moins 12 caractères." },
    });
  });

  it("applies MFA recovery normalization before submission", async () => {
    const result = await zodResolver(recoveryCodeSchema)(
      { code: "abcd-efgh jkmn-pqrs" },
      undefined,
      options,
    );
    expect(result).toEqual({
      errors: {},
      values: { code: "ABCDEFGHJKMNPQRS" },
    });
  });

  it("preserves decimal strings and applies invoice defaults", async () => {
    const result = await zodResolver(invoiceFieldsSchema)(
      invoice,
      undefined,
      options,
    );
    expect(result.errors).toEqual({});
    expect(result.values).toMatchObject({
      number: "DEMO-12",
      amountExclTax: "1234.50",
      taxAmount: "246.90",
      amountInclTax: "1481.40",
      currency: "EUR",
      dueDate: null,
      equipmentIds: [],
      subscriptionIds: [],
    });
  });

  it("maps cross-field invoice errors to the due-date control", async () => {
    const result = await zodResolver(invoiceFieldsSchema)(
      { ...invoice, dueDate: "2026-11-30" },
      undefined,
      options,
    );
    expect(result.values).toEqual({});
    expect(result.errors.dueDate?.message).toBe(
      "L’échéance précède la date d’émission.",
    );
  });

  it("applies nested checklist defaults with distinct input and output types", async () => {
    const input: z.input<typeof templateSchema> = {
      name: " Arrivée ",
      type: "ONBOARDING",
      items: [{ label: " Préparer le poste " }],
    };
    const result = await zodResolver(templateSchema)(input, undefined, options);
    expect(result.errors).toEqual({});
    expect(result.values).toMatchObject({
      name: "Arrivée",
      isActive: true,
      items: [
        {
          label: "Préparer le poste",
          isRequired: true,
          isActive: true,
          dueOffsetDays: null,
        },
      ],
    });
  });

  it("keeps nested field-array errors at their original item index", async () => {
    const result = await zodResolver(templateSchema)(
      {
        name: "Arrivée",
        type: "ONBOARDING",
        items: [{ label: "Valide" }, { label: " " }],
      },
      undefined,
      options,
    );
    expect(result.values).toEqual({});
    expect(result.errors.items?.[0]).toBeUndefined();
    expect(result.errors.items?.[1]?.label?.type).toBe("too_small");
  });

  it("keeps all validation messages when criteriaMode is all", async () => {
    const schema = z.object({
      value: z
        .string()
        .min(3, "Trop court")
        .regex(/^[A-Z]+$/, "Majuscules requises"),
    });
    const result = await zodResolver(schema)({ value: "a" }, undefined, {
      ...options,
      criteriaMode: "all",
    });
    expect(result.errors.value?.types).toEqual({
      too_small: "Trop court",
      invalid_format: "Majuscules requises",
    });
  });
});
