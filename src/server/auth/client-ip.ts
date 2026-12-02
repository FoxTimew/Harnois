import "server-only";
import { isIP, SocketAddress } from "node:net";
import type { ServerEnv } from "@/server/env";

export const trustedIpHeader = "x-harnois-client-ip";
export const missingIpWarning =
  "Adresse IP des visiteurs non configurée : la limitation de débit est globale. Voir docs/SELF-HOSTING.md.";

/** Trust is configured at the network boundary, never inferred from client headers. */
export function clientIp(
  headers: Headers,
  mode: ServerEnv["TRUSTED_PROXY_IP_HEADER"],
): string | undefined {
  if (mode === "none") return undefined;
  const raw = headers.get(mode);
  if (!raw || raw.length > 4096) return undefined;
  const value = (
    mode === "x-forwarded-for" ? raw.split(",").at(-1) : raw
  )?.trim();
  if (!value || !isIP(value)) return undefined;
  // Canonicalize spelling so alternate IPv6 representations cannot split counters.
  return new SocketAddress({
    address: value,
    family: isIP(value) === 6 ? "ipv6" : "ipv4",
  }).address;
}

export function withTrustedClientIp(
  request: Request,
  mode: ServerEnv["TRUSTED_PROXY_IP_HEADER"],
) {
  const headers = new Headers(request.headers);
  headers.delete(trustedIpHeader);
  const ip = clientIp(request.headers, mode);
  if (ip) headers.set(trustedIpHeader, ip);
  return new Request(request, { headers });
}
