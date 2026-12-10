import { randomUUID } from "node:crypto";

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
] as const;
export type LogEvent = (typeof events)[number];
type Component = "app" | "worker" | "command";
type Fields = { durationMs?: number; count?: number };
const stateKey = Symbol.for("harnois.operationalLogger");
type State = {
  out: (value: string) => void;
  err: (value: string) => void;
  installed: boolean;
};
const shared = globalThis as typeof globalThis & { [stateKey]?: State };
const state = (shared[stateKey] ??= {
  out: process.stdout.write.bind(process.stdout),
  err: process.stderr.write.bind(process.stderr),
  installed: false,
});

/** Closed fields only: never serialize errors, request data, URLs or domain identifiers. */
export function logRecord(
  level: LogLevel,
  event: LogEvent,
  fields: Fields = {},
  component?: Component,
) {
  if (!levels.includes(level) || !events.includes(event)) return null;
  const record: Record<string, string | number> = {
    timestamp: new Date().toISOString(),
    level,
    event,
    component:
      component && ["app", "worker", "command"].includes(component)
        ? component
        : process.env.HARNOIS_PROCESS === "worker"
          ? "worker"
          : "app",
    correlationId: randomUUID(),
  };
  for (const key of ["durationMs", "count"] as const) {
    const value = fields[key];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0)
      record[key] = Math.round(value);
  }
  return record;
}
export function log(level: LogLevel, event: LogEvent, fields: Fields = {}) {
  const minimum = levels.includes(process.env.LOG_LEVEL as LogLevel)
    ? (process.env.LOG_LEVEL as LogLevel)
    : "info";
  if (levels.indexOf(level) < levels.indexOf(minimum)) return;
  const record = logRecord(level, event, fields);
  if (record)
    (level === "error" ? state.err : state.out)(JSON.stringify(record) + "\n");
}

/** Install before Next/worker imports. Unstructured third-party output is never forwarded. */
export function installProductionLogging() {
  if (state.installed || process.env.NODE_ENV !== "production") return;
  state.installed = true;
  for (const [stream, level] of [
    [process.stdout, "info"],
    [process.stderr, "error"],
  ] as const) {
    stream.write = ((
      chunk: unknown,
      encoding?: unknown,
      callback?: unknown,
    ) => {
      void chunk;
      log(level, "FRAMEWORK_OUTPUT_SUPPRESSED");
      const done = typeof encoding === "function" ? encoding : callback;
      if (typeof done === "function") queueMicrotask(() => done());
      return true;
    }) as typeof stream.write;
  }
}
