import { sonnerStyleHash } from "./csp-styles";

export const restrictiveCsp =
  "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox";
export function securityHeaders(options: {
  path: string;
  nonce: string;
  https: boolean;
  development?: boolean;
}) {
  const { path, nonce, https, development } = options;
  const api = path === "/api" || path.startsWith("/api/");
  const csp = api
    ? restrictiveCsp
    : [
        "default-src 'self'",
        `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""}`,
        // Sonner appends an empty style before filling it with the pinned stylesheet.
        development
          ? "style-src 'self' 'unsafe-inline'"
          : `style-src 'self' 'nonce-${nonce}' '${sonnerStyleHash}' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='`,
        // Radix positioning and React style properties. Does not authorize style elements or scripts.
        "style-src-attr 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self'",
        "connect-src 'self'",
        "manifest-src 'self'",
        "worker-src 'self'",
        "media-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
        ...(https ? ["upgrade-insecure-requests"] : []),
      ].join("; ");
  return new Headers({
    "Content-Security-Policy": csp,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "private, no-store",
    "Permissions-Policy": `camera=${path === "/scan" ? "(self)" : "()"}, microphone=(), geolocation=()`,
    ...(https ? { "Strict-Transport-Security": "max-age=31536000" } : {}),
  });
}
