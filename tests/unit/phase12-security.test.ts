import { describe, it, expect } from "vitest";
import { createHash, createCipheriv } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  checkAuthGuards,
  readGuardSources,
} from "../../scripts/auth-guard-check";
import { securityHeaders, restrictiveCsp } from "@/lib/security-headers";
import { sonnerStyleHash } from "@/lib/csp-styles";
import { encryptSecret, decryptSecret } from "@/server/crypto";
import { parseServerEnv } from "@/server/env";
import { flowCookieOptions } from "@/server/auth/flow-cookie";
const oldKey = "ab".repeat(32),
  newKey = "cd".repeat(32);
const ring = {
  ENCRYPTION_KEY: newKey,
  ENCRYPTION_KEY_ID: "new",
  ENCRYPTION_DECRYPTION_KEYS: { primary: oldKey },
};
const env = {
  DATABASE_URL: "postgresql://test:test@localhost/harnois_test",
  BETTER_AUTH_URL: "http://localhost:3000",
  BETTER_AUTH_SECRET: "x".repeat(40),
  ENCRYPTION_KEY: newKey,
};
describe("encryption keyring", () => {
  it("writes authenticated v2 with the active key and reads a previous named key", () => {
    const old = encryptSecret("fixture", oldKey, "totp:a");
    expect(decryptSecret(old, ring, "totp:a")).toBe("fixture");
    const value = encryptSecret("fixture", ring, "totp:a");
    expect(value.startsWith("v2:new:")).toBe(true);
    expect(decryptSecret(value, ring, "totp:a")).toBe("fixture");
    expect(() =>
      decryptSecret(
        value.replace(":new:", ":primary:"),
        { ...ring, ENCRYPTION_DECRYPTION_KEYS: { primary: newKey } },
        "totp:a",
      ),
    ).toThrow();
  });
  it("reads legacy v1 with bounded previous keys", () => {
    const iv = Buffer.alloc(12, 4),
      c = createCipheriv("aes-256-gcm", Buffer.from(oldKey, "hex"), iv);
    c.setAAD(Buffer.from("harnois:v1:license:a"));
    const encrypted = Buffer.concat([c.update("fixture"), c.final()]);
    const value = [
      "v1",
      iv.toString("base64url"),
      c.getAuthTag().toString("base64url"),
      encrypted.toString("base64url"),
    ].join(":");
    expect(decryptSecret(value, ring, "license:a")).toBe("fixture");
    expect(() => decryptSecret(value, newKey, "license:a")).toThrow();
  });
  it("rejects an unknown identifier even when the correct key exists under another name", () => {
    const value = encryptSecret(
      "fixture",
      { ENCRYPTION_KEY: newKey, ENCRYPTION_KEY_ID: "unknown" },
      "totp:a",
    );
    expect(() => decryptSecret(value, ring, "totp:a")).toThrow();
  });
  it.each([2, 3, 4])("rejects an altered ciphertext component %i", (index) => {
    const parts = encryptSecret("fixture", ring, "totp:a").split(":");
    parts[index] =
      (parts[index][0] === "A" ? "B" : "A") + parts[index].slice(1);
    expect(() => decryptSecret(parts.join(":"), ring, "totp:a")).toThrow();
  });
  it.each([
    "null",
    "[]",
    '{"primary":"invalid"}',
    '{"bad:key":"' + oldKey + '"}',
    "{",
  ])("rejects invalid keyring configuration %s", (value) => {
    expect(() =>
      parseServerEnv({ ...env, ENCRYPTION_DECRYPTION_KEYS: value }),
    ).toThrow("ENCRYPTION_DECRYPTION_KEYS");
  });
  it("rejects duplicate active identifiers and more than eight previous keys", () => {
    expect(() =>
      parseServerEnv({
        ...env,
        ENCRYPTION_DECRYPTION_KEYS: JSON.stringify({ primary: oldKey }),
      }),
    ).toThrow();
    expect(() =>
      parseServerEnv({
        ...env,
        ENCRYPTION_DECRYPTION_KEYS: JSON.stringify(
          Object.fromEntries(
            Array.from({ length: 9 }, (_, i) => [`old${i}`, oldKey]),
          ),
        ),
      }),
    ).toThrow();
  });
});
describe("response policies", () => {
  it("allows production scripts only with a nonce and trusted descendants", () => {
    const h = securityHeaders({
      path: "/dashboard",
      nonce: "random",
      https: true,
    });
    expect(h.get("Content-Security-Policy")).toContain(
      "script-src 'self' 'nonce-random' 'strict-dynamic';",
    );
    expect(h.get("Content-Security-Policy")).not.toContain("unsafe-eval");
    expect(h.get("Strict-Transport-Security")).toBe("max-age=31536000");
    expect(h.get("Cache-Control")).toContain("no-store");
    expect(h.get("X-Frame-Options")).toBe("DENY");
  });
  it.each([
    "/api/search",
    "/api/attachments/file",
    "/api/equipment/labels",
    "/api/auth/error",
  ])("isolates non-document response %s", (path) => {
    const h = securityHeaders({ path, nonce: "random", https: false });
    expect(h.get("Content-Security-Policy")).toBe(restrictiveCsp);
    expect(h.has("Strict-Transport-Security")).toBe(false);
  });
  it("limits camera to the scan document and preserves HTTP localhost", () => {
    for (const path of ["/scan", "/dashboard", "/scan/other", "/api/scan"]) {
      const h = securityHeaders({ path, nonce: "random", https: false });
      expect(h.get("Permissions-Policy")).toBe(
        `camera=${path === "/scan" ? "(self)" : "()"}, microphone=(), geolocation=()`,
      );
      expect(h.get("Content-Security-Policy")).not.toContain(
        "upgrade-insecure-requests",
      );
    }
  });
  it("pins the exact Sonner stylesheet instead of allowing arbitrary style elements", () => {
    const line = readFileSync("node_modules/sonner/dist/index.mjs", "utf8")
      .split("\n")
      .find((l) => l.startsWith("__insertCSS("))!;
    const css = JSON.parse(
      line.slice("__insertCSS(".length, line.lastIndexOf(")")),
    ) as string;
    expect(`sha256-${createHash("sha256").update(css).digest("base64")}`).toBe(
      sonnerStyleHash,
    );
  });
  it.each([
    "https://localhost:3041",
    "https://127.0.0.1:3041",
    "https://fixture.example.invalid",
    "http://localhost:3041",
  ])("uses protocol rather than hostname for Secure on %s", (url) => {
    expect(flowCookieOptions(url)).toMatchObject({
      secure: url.startsWith("https:"),
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });
  });
});
describe("AST authorization coverage", () => {
  const sources = readGuardSources();
  it("checks every handler/action and reviewed wrapper with four explicit public methods", () => {
    const result = checkAuthGuards(sources);
    expect(result.errors).toEqual([]);
    expect(result.checked.length).toBeGreaterThan(50);
    expect(result.exceptions).toEqual([
      "src/app/api/auth/[...all]/route.ts#GET",
      "src/app/api/auth/[...all]/route.ts#POST",
      "src/app/api/health/route.ts#GET",
      "src/app/api/invitations/prepare/route.ts#POST",
    ]);
  });
  it("fails deliberately when a real guard is removed in an in-memory copy", () => {
    const changed = new Map(sources),
      file = "src/app/api/assignments/route.ts";
    changed.set(
      file,
      sources.get(file)!.replace("await requireUser(", "await removedGuard("),
    );
    expect(checkAuthGuards(changed).errors).toContain(
      `${file}#GET: missing awaited requireUser() or reviewed guard wrapper`,
    );
  });
  it.each([
    "export async function GET(){ /* await requireUser() */ return Response.json({}); }",
    "export async function GET(){ const unused=async()=>await requireUser({}); return Response.json({}); }",
    "export async function GET(){ requireUser({}); return Response.json({}); }",
    "export async function GET(){ if(false) await requireUser({}); return Response.json({}); }",
    "export async function GET(requireUser: Function){ await requireUser({}); return Response.json({}); }",
    "export async function GET(){ return Response.json({}); } export async function POST(){await requireUser({});}",
  ])("rejects a cosmetic or unrelated guard", (body) => {
    const changed = new Map(sources);
    changed.set(
      "src/app/api/new/route.ts",
      'import { requireUser } from "@/server/auth/require-user";\n' + body,
    );
    expect(
      checkAuthGuards(changed).errors.some((e) =>
        e.includes("api/new/route.ts#GET"),
      ),
    ).toBe(true);
  });
  it("checks wrappers themselves", () => {
    const changed = new Map(sources),
      file = "src/server/auth/mfa-http.ts";
    changed.set(
      file,
      sources.get(file)!.replace("await requireUser(", "await removedGuard("),
    );
    expect(
      checkAuthGuards(changed).errors.some((e) =>
        e.includes("handleMfaRequest"),
      ),
    ).toBe(true);
  });
});
