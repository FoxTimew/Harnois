import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { randomBytes } from "node:crypto";
import { securityHeaders } from "@/lib/security-headers";

export function proxy(request: NextRequest) {
  const nonce = randomBytes(24).toString("base64");
  // Configured public origin, never an untrusted forwarded-proto header.
  const https =
    process.env.BETTER_AUTH_URL?.startsWith("https://") ??
    request.nextUrl.protocol === "https:";
  const responseHeaders = securityHeaders({
    path: request.nextUrl.pathname,
    nonce,
    https,
    development: process.env.NODE_ENV === "development",
  });
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set(
    "Content-Security-Policy",
    responseHeaders.get("Content-Security-Policy")!,
  );
  headers.set(
    "x-harnois-path",
    request.nextUrl.pathname + request.nextUrl.search,
  );
  let response = NextResponse.next({ request: { headers } });
  // Presence only. Each protected page, action and handler still calls requireUser().
  if (
    /^\/(profile|admin|mfa|employees|references)(\/|$)/.test(
      request.nextUrl.pathname,
    ) &&
    !getSessionCookie(request)
  )
    response = NextResponse.redirect(new URL("/login", request.url));
  responseHeaders.forEach((value, key) => response.headers.set(key, value));
  return response;
}
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
