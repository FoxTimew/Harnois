import { expect } from "vitest";
export type CookieObservation = {
  journey: string;
  name: string;
  attributes: string[];
  cleared: boolean;
};
export function observeCookies(
  response: Response,
  journey: string,
  origin: string,
): CookieObservation[] {
  return response.headers.getSetCookie().map((header) => {
    const [pair, ...attributes] = header.split(";").map((v) => v.trim());
    const name = pair.slice(0, pair.indexOf("="));
    expect(
      attributes.map((a) => a.toLowerCase()),
      `${journey}: ${name}`,
    ).toEqual(expect.arrayContaining(["httponly", "samesite=lax", "path=/"]));
    expect(attributes.includes("Secure"), `${journey}: Secure`).toBe(
      origin.startsWith("https:"),
    );
    expect(attributes.some((a) => /^domain=/i.test(a))).toBe(false);
    return { journey, name, attributes, cleared: pair.endsWith("=") };
  });
}
