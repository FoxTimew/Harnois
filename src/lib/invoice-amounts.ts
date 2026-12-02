import { CostDecimal } from "./subscription-costs";
import { invoiceAmountSchema } from "./invoice-validation";
export const vatRates = ["20", "10", "5.5", "2.1", "0"] as const;
export function calculateInvoiceVat(exclTax: string, rate: string) {
  if (!(vatRates as readonly string[]).includes(rate))
    throw new Error("Invalid VAT rate");
  const ht = new CostDecimal(invoiceAmountSchema.parse(exclTax));
  const tax = ht
    .times(rate)
    .div(100)
    .toDecimalPlaces(2, CostDecimal.ROUND_HALF_UP);
  return { taxAmount: tax.toFixed(2), amountInclTax: ht.plus(tax).toFixed(2) };
}
export function invoiceAmountsMatch(v: {
  amountExclTax: string;
  taxAmount: string;
  amountInclTax: string;
}) {
  return new CostDecimal(v.amountExclTax).plus(v.taxAmount).eq(v.amountInclTax);
}
