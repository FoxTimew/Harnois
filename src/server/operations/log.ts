import { randomUUID } from "node:crypto";
import { errorDiagnostic, type ErrorDiagnostic } from "./diagnostics";

const levels = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof levels)[number];
const events = [
  "SERVER_STARTED",
  "SERVER_CONFIGURATION_INVALID",
  "PROXY_IP_UNCONFIGURED",
  "REQUEST_FAILED",
  "AUDIT_WRITE",
  "WORKER_STARTED",
  "WORKER_STOPPED",
  "WORKER_START_FAILED",
  "WORKER_CYCLE_FAILED",
  "WORKER_HEARTBEAT_FAILED",
  "WORKER_CYCLE_COMPLETED",
  "FRAMEWORK_OUTPUT_SUPPRESSED",
  "HEALTH_CHECK_FAILED",
  "DASHBOARD_SUBSCRIPTION_THRESHOLD",
  "DEBUG_LOGGING_ENABLED",
  "FRAMEWORK_ERROR",
  "COMMAND_FAILED",
  "TASK_FAILED",
  "NOTIFICATION_FAILED",
  "STORAGE_CLEANUP_FAILED",
] as const;
export type LogEvent = (typeof events)[number];
type Component = "app" | "worker" | "command";
type Fields = { durationMs?: number; count?: number; error?: unknown };
const stateKey = Symbol.for("harnois.operationalLogger");
type State = {
  out: (value: string) => void;
  err: (value: string) => void;
  installed: boolean;
  debugWarning?: boolean;
};
const shared = globalThis as typeof globalThis & { [stateKey]?: State };
const state: State = (shared[stateKey] ??= {
  out: process.stdout.write.bind(process.stdout),
  err: process.stderr.write.bind(process.stderr),
  installed: false,
});

/** Closed fields only; errors pass through the bounded diagnostic serializer. */
export function logRecord(
  level: LogLevel,
  event: LogEvent,
  fields: Fields = {},
  component?: Component,
) {
  if (!levels.includes(level) || !events.includes(event)) return null;
  const record: Record<string, string | number | ErrorDiagnostic> = {
    timestamp: new Date().toISOString(),
    level,
    event,
    component:
      component && ["app", "worker", "command"].includes(component)
        ? component
        : process.env.HARNOIS_PROCESS === "worker"
          ? "worker"
          : process.env.HARNOIS_PROCESS === "command"
            ? "command"
            : "app",
    correlationId: randomUUID(),
  };
  for (const key of ["durationMs", "count"] as const) {
    const value = fields[key];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0)
      record[key] = Math.round(value);
  }
  if (event === "DEBUG_LOGGING_ENABLED")
    record.warning =
      "Diagnostic temporaire : les messages filtrés peuvent encore exposer des données personnelles.";
  if (level === "error" && "error" in fields)
    record.error = errorDiagnostic(
      fields.error,
      process.env.LOG_LEVEL === "debug",
    );
  return record;
}
export function log(
  level: LogLevel,
  event: LogEvent,
  fields: Fields = {},
  component?: Component,
) {
  const minimum = levels.includes(process.env.LOG_LEVEL as LogLevel)
    ? (process.env.LOG_LEVEL as LogLevel)
    : "info";
  if (levels.indexOf(level) < levels.indexOf(minimum)) return;
  const record = logRecord(level, event, fields, component);
  if (record)
    (level === "error" || record.component === "command"
      ? state.err
      : state.out)(JSON.stringify(record) + "\n");
}

export function logError(
  event: LogEvent,
  error: unknown,
  component?: Component,
) {
  log("error", event, { error }, component);
}
export function announceLoggingMode(component?: Component) {
  if (process.env.LOG_LEVEL === "debug" && !state.debugWarning) {
    state.debugWarning = true;
    log("warn", "DEBUG_LOGGING_ENABLED", {}, component);
  }
}

/** Install before Next/worker imports. Unstructured third-party output is never forwarded. */
export function installProductionLogging() {
  if (state.installed || process.env.NODE_ENV !== "production") return;
  state.installed = true;
  announceLoggingMode();
  // Capture Error objects before console formats messages/properties into opaque text.
  for (const method of ["error", "warn", "log"] as const) {
    console[method] = (...args: unknown[]) => {
      const errors = args.filter((arg) => arg instanceof Error);
      if (errors.length)
        for (const error of errors) logError("FRAMEWORK_ERROR", error);
      else if (method === "error")
        logError(
          "FRAMEWORK_ERROR",
          new Error(args.filter((arg) => typeof arg === "string").join(" ")),
        );
      else log("info", "FRAMEWORK_OUTPUT_SUPPRESSED");
    };
  }
  for (const [stream, level] of [
    [process.stdout, "info"],
    [process.stderr, "error"],
  ] as const) {
    stream.write = ((
      chunk: unknown,
      encoding?: unknown,
      callback?: unknown,
    ) => {
      if (level === "error")
        logError(
          "FRAMEWORK_ERROR",
          new Error(
            typeof chunk === "string"
              ? chunk
              : Buffer.isBuffer(chunk)
                ? chunk.toString("utf8")
                : "",
          ),
        );
      else log(level, "FRAMEWORK_OUTPUT_SUPPRESSED");
      const done = typeof encoding === "function" ? encoding : callback;
      if (typeof done === "function") queueMicrotask(() => done());
      return true;
    }) as typeof stream.write;
  }
}
