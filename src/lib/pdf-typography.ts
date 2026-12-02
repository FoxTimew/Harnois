/** Keep an em dash attached to the adjacent words in PDF line breaking. */
export function pdfTypography(value: string): string {
  return value.replace(
    /[\t \u00a0\u202f]*—[\t \u00a0\u202f]*/gu,
    "\u00a0—\u00a0",
  );
}
