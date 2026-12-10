// Test-only module substitutions. No production entrypoint or environment switch uses this file.
import { registerHooks } from "node:module";
globalThis.__operationsProbeError = () => {
  class DiagnosticProbeError extends Error {
    code = "E_DIAGNOSTIC_PROBE";
  }
  const cause = Object.assign(
    new Error(
      "Cause volontaire user@example.invalid 192.0.2.10 token=CAUSE_SECRET",
    ),
    { code: "ECONNRESET" },
  );
  return new DiagnosticProbeError(
    "Échec volontaire user@example.invalid +33 6 12 34 56 78 192.0.2.10 2001:db8::1 token=PRIVATE_TOKEN",
    { cause },
  );
};
registerHooks({
  load(url, context, next) {
    if (url.endsWith("/src/server/db.ts"))
      return {
        format: "module",
        shortCircuit: true,
        source: `export function getDb() { return { async $disconnect() {}, workerHeartbeat: { async create() { throw globalThis.__operationsProbeError(); } }, storageCleanup: { async findFirst() { throw globalThis.__operationsProbeError(); } } }; }`,
      };
    if (url.endsWith("/src/server/auth/require-user.ts"))
      return {
        format: "module",
        shortCircuit: true,
        source: `export async function requireUser() { throw globalThis.__operationsProbeError(); }`,
      };
    return next(url, context);
  },
});
