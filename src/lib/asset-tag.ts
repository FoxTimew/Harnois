import { z } from "zod";
export const assetTagPrefixSchema = z
  .string()
  .regex(/^[A-Za-z0-9]{1,12}$/)
  .transform((value) => value.toUpperCase());
export function generatedAssetTag(prefix: string, number: number) {
  return (
    assetTagPrefixSchema.parse(prefix) + "-" + String(number).padStart(6, "0")
  );
}
