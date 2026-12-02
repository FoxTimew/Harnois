import { describe, it, expect } from "vitest";
import { generatedAssetTag, assetTagPrefixSchema } from "@/lib/asset-tag";
describe("asset tag configuration", () => {
  it("uses a canonical prefix without truncating sequence numbers", () => {
    expect(generatedAssetTag("abc2", 12)).toBe("ABC2-000012");
    expect(generatedAssetTag("HRN", 1_000_000)).toBe("HRN-1000000");
  });
  it.each(["", "ABC-", "has space", "école", "ABCDEFGHIJKLM", "../"])(
    "refuses unsafe prefix %s",
    (value) => {
      expect(assetTagPrefixSchema.safeParse(value).success).toBe(false);
    },
  );
});
