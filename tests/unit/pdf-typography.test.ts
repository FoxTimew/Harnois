import { expect, it } from "vitest";
import { pdfTypography } from "@/lib/pdf-typography";

it("keeps both sides of an em dash nonbreaking and is idempotent", () => {
  const result = pdfTypography("Matériel fictif — démonstration");
  expect(result).toBe("Matériel fictif\u00a0—\u00a0démonstration");
  expect(pdfTypography(result)).toBe(result);
  expect(pdfTypography("A—B / C  —  D")).toBe(
    "A\u00a0—\u00a0B / C\u00a0—\u00a0D",
  );
});
