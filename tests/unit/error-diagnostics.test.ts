import { describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildSync } from "esbuild";
import { ServiceError } from "@/server/services/errors";
import {
  errorDiagnostic,
  redactErrorMessage,
} from "@/server/operations/diagnostics";

describe("bounded error diagnostics", () => {
  it("maps compiled frames even when a framework replaces Error.prepareStackTrace", () => {
    const directory = mkdtempSync(path.join(tmpdir(), "harnois-source-map-"));
    try {
      const output = path.join(directory, "probe.cjs");
      buildSync({
        stdin: {
          contents: `import { errorDiagnostic } from "./src/server/operations/diagnostics";
Error.prepareStackTrace = (error, sites) => error.name + "\\n" + sites.map(site => "    at " + site.toString()).join("\\n");
function deliberateFailure() { return new Error("message excluded"); }
process.stdout.write(JSON.stringify(errorDiagnostic(deliberateFailure(), false)));`,
          resolveDir: process.cwd(),
          sourcefile: "tests/source-map-probe.ts",
          loader: "ts",
        },
        outfile: output,
        bundle: true,
        platform: "node",
        sourcemap: "linked",
      });
      const child = spawnSync(
        process.execPath,
        ["--enable-source-maps", output],
        {
          encoding: "utf8",
          timeout: 12000,
        },
      );
      expect(child.status, child.stderr).toBe(0);
      const result = JSON.parse(child.stdout);
      expect(result.stack[0]).toMatchObject({
        file: "tests/source-map-probe.ts",
        line: 3,
      });
      expect(result.message).toBeUndefined();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
  it("retains Prisma class names and the original S3 code after translation", () => {
    expect(
      errorDiagnostic(Object.assign(new Error(), { code: "23505" }), false)
        .code,
    ).toBe("23505");
    class PrismaClientKnownRequestError extends Error {
      code = "P2002";
    }
    expect(
      errorDiagnostic(
        new PrismaClientKnownRequestError("private query"),
        false,
      ),
    ).toMatchObject({ name: "PrismaClientKnownRequestError", code: "P2002" });
    const cause = Object.assign(new Error("private bucket"), {
      name: "NoSuchBucket",
      $metadata: { requestId: "private request" },
    });
    const wrapped = new ServiceError("STORAGE_UNAVAILABLE", 503, undefined, {
      cause,
    });
    expect(errorDiagnostic(wrapped, false).cause).toMatchObject({
      name: "NoSuchBucket",
    });
    expect(JSON.stringify(errorDiagnostic(wrapped, false))).not.toContain(
      "private",
    );
  });
  it("survives an uninspectable thrown proxy", () => {
    const value = new Proxy(
      {},
      {
        getPrototypeOf() {
          throw new Error("private");
        },
        get() {
          throw new Error("private");
        },
      },
    );
    expect(errorDiagnostic(value, false)).toEqual({
      name: "UninspectableError",
      stack: [],
    });
  });
  it("keeps class, code, call sites and causes without messages or free fields", () => {
    class StorageFailure extends Error {
      code = "NoSuchBucket";
    }
    const cause = Object.assign(
      new TypeError("alice@example.invalid private cause"),
      { code: "ECONNRESET", request: { secret: "free-property" } },
    );
    const error = Object.assign(
      new StorageFailure("private-message", { cause }),
      { response: "private-response" },
    );
    const record = errorDiagnostic(error, false);
    expect(record).toMatchObject({
      name: "StorageFailure",
      code: "NoSuchBucket",
      cause: { name: "TypeError", code: "ECONNRESET" },
    });
    expect(record.stack.length).toBeGreaterThan(0);
    expect(record.stack[0]).toMatchObject({
      file: "tests/unit/error-diagnostics.test.ts",
    });
    expect(record.stack[0].line).toBeGreaterThan(0);
    expect(JSON.stringify(record)).not.toMatch(/private|alice|free-property/);
  });
  it("redacts debug secrets, emails, phones, IPs, URLs, credentials and opaque tokens", () => {
    vi.stubEnv("SMTP_PASSWORD", "fixture-password-value");
    try {
      const source =
        "alice@example.invalid +33612345678 06 12 34 56 78 192.0.2.1 2001:db8::1 https://example.invalid/reset/PRIVATE_TOKEN token=PRIVATE_TOKEN password='PRIVATE PASSWORD' Bearer abcsecret fixture-password-value eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcd abcd0123456789abcd0123456789";
      const redacted = redactErrorMessage(source);
      expect(redacted).not.toMatch(
        /alice|336|06 12|192\.0|2001|example|PRIVATE|abcsecret|fixture-password|eyJ|abcd0123/,
      );
      expect(redacted).toContain("[EMAIL]");
      expect(redacted).toContain("[PHONE]");
      expect(redacted).toContain("[IP]");
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it("bounds cycles and aggregate errors, including cause messages in debug only", () => {
    const cause = new Error("diagnostic retained in debug");
    cause.cause = cause;
    const record = errorDiagnostic(
      new AggregateError([cause, cause], "aggregate"),
      true,
    );
    expect(record.errors?.[0].cause?.truncated).toBe(true);
    expect(record.errors?.[0].message).toBe("diagnostic retained in debug");
    expect(record.errors?.[1].truncated).toBe(true);
  });
  it("discards header text, user-directory prefixes and forged personal frames", () => {
    const error = new Error("private");
    error.stack =
      "Error: alice@example.invalid\n    at inspect (/home/alice/project/src/server/files/images.ts:12:8)\n    at evil (/tmp/alice@example.invalid:1:2)\n    at eval (private message:1:2)";
    expect(errorDiagnostic(error, false).stack).toEqual([
      {
        file: "src/server/files/images.ts",
        line: 12,
        column: 8,
        function: "inspect",
      },
    ]);
  });
  it("does not serialize arbitrary properties or invoke throwing values successfully", () => {
    const error = {
      get name() {
        throw new Error("secret");
      },
      get code() {
        throw new Error("secret");
      },
      get stack() {
        throw new Error("secret");
      },
      message: "private",
      payload: { email: "alice@example.invalid" },
    };
    expect(errorDiagnostic(error, false)).toEqual({
      name: "NonError",
      stack: [],
    });
  });
  for (const mode of ["info", "debug"] as const) {
    for (const kind of ["route", "worker", "command"] as const) {
      it(`${kind} logs a deliberate failure in ${mode} through its real entrypoint`, () => {
        const entry =
          kind === "route"
            ? ["tests/operations/diagnostic-route.mjs"]
            : kind === "worker"
              ? ["src/server/worker/index.ts"]
              : [
                  "scripts/operations.ts",
                  "prepare-backup",
                  "--writers-stopped",
                ];
        const child = spawnSync(
          process.execPath,
          [
            "--conditions=react-server",
            "--import",
            "tsx",
            "--import",
            "./tests/operations/diagnostic-loader.mjs",
            ...entry,
          ],
          {
            encoding: "utf8",
            timeout: 12000,
            env: {
              ...process.env,
              NODE_ENV: "production",
              LOG_LEVEL: mode,
              HARNOIS_PROCESS: kind === "route" ? "app" : kind,
            },
          },
        );
        expect(child.error).toBeUndefined();
        const output = child.stdout + child.stderr;
        // Machine-readable command stdout (backup inventories) must stay parseable in debug.
        if (kind === "command") {
          expect(child.stdout).not.toContain("DEBUG_LOGGING_ENABLED");
          expect(child.stdout).not.toContain("COMMAND_FAILED");
        }
        const records = output
          .split(/\r?\n/)
          .filter((line) => line.startsWith("{"))
          .map((line) => JSON.parse(line));
        const failure = records.find((row) => row.level === "error");
        expect(failure, output).toMatchObject({
          event:
            kind === "route"
              ? "REQUEST_FAILED"
              : kind === "worker"
                ? "WORKER_START_FAILED"
                : "COMMAND_FAILED",
          error: {
            name: "DiagnosticProbeError",
            code: "E_DIAGNOSTIC_PROBE",
            cause: { code: "ECONNRESET" },
          },
        });
        expect(failure.error.stack.length).toBeGreaterThan(0);
        expect(failure.error.cause.stack.length).toBeGreaterThan(0);
        expect(output).not.toMatch(
          /user@example|PRIVATE_TOKEN|CAUSE_SECRET|192\.0\.2|2001:db8|33 6 12/,
        );
        if (mode === "info") expect(output).not.toContain("volontaire");
        else {
          expect(failure.error.message).toContain("Échec volontaire");
          expect(failure.error.cause.message).toContain("Cause volontaire");
          expect(
            records.some(
              (row) =>
                row.event === "DEBUG_LOGGING_ENABLED" && row.level === "warn",
            ),
          ).toBe(true);
        }
      });
    }
  }
});
