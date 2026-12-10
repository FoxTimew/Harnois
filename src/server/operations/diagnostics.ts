import path from "node:path";
import { findSourceMap } from "node:module";

/** Best effort only: debug messages can still contain names or unrecognised personal data. */
export function redactErrorMessage(input: string) {
  let value = input.slice(0, 16384);
  for (const [key, secret] of Object.entries(process.env)) {
    if (
      /SECRET|PASSWORD|TOKEN|API_KEY|ENCRYPTION|DATABASE_URL/i.test(key) &&
      secret &&
      secret.length >= 8
    )
      value = value.split(secret).join("[SECRET]");
  }
  return value
    .replace(/\b(?:https?|postgres(?:ql)?|s3):\/\/[^\s<>"']+/gi, "[URL]")
    .replace(/\b(?:Bearer|Basic)\s+[^\s,;]+/gi, "[AUTH]")
    .replace(
      /\b(?:[\w-]*(?:token|secret|password|cookie)|authorization|api[-_]?key)\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      "[SECRET]",
    )
    .replace(/[^\s<>()"':;,@]+@(?:[\p{L}\d-]+\.)+[\p{L}]{2,}/gu, "[EMAIL]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[IP]")
    .replace(/(?<![\w])(?:[a-f\d]{0,4}:){2,}[a-f\d:.%]*/gi, "[IP]")
    .replace(/(?<!\w)\+?\d[\d ().-]{6,}\d(?!\w)/g, (candidate) =>
      candidate.replace(/\D/g, "").length >= 8 ? "[PHONE]" : candidate,
    )
    .replace(/\beyJ[\w-]+(?:\.[\w-]+){1,2}\b/g, "[TOKEN]")
    .replace(/[a-z\d_+/=-]{24,}/gi, "[TOKEN]")
    .replace(/\p{Cc}/gu, " ")
    .slice(0, 2048);
}

function read(value: unknown, key: string): unknown {
  try {
    return value !== null &&
      (typeof value === "object" || typeof value === "function")
      ? Reflect.get(value, key)
      : undefined;
  } catch {
    return undefined;
  }
}
function identifier(value: unknown) {
  if (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Math.abs(value) < 100000
  )
    return String(value);
  if (
    typeof value !== "string" ||
    !/^[A-Za-z_$][A-Za-z\d_$.-]{0,79}$/.test(value)
  )
    return undefined;
  return /^(?:[a-f\d]{24,}|eyJ.*)$/i.test(value) ? undefined : value;
}
function errorCode(value: unknown) {
  return typeof value === "string" && /^-?\d{1,5}$/.test(value)
    ? value
    : identifier(value);
}

type Frame = { file: string; line: number; column: number; function?: string };
export type ErrorDiagnostic = {
  name: string;
  code?: string;
  stack: Frame[];
  message?: string;
  cause?: ErrorDiagnostic;
  errors?: ErrorDiagnostic[];
  truncated?: boolean;
};

/** Parse V8 frames only. Never copy the header (which contains the message). */
function frames(stack: unknown): Frame[] {
  if (typeof stack !== "string") return [];
  const result: Frame[] = [];
  for (const line of stack.slice(0, 32768).split("\n")) {
    const match = /^\s+at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/.exec(line);
    if (!match) continue;
    let file = match[2].replace(/^file:\/\//, "").replaceAll("\\", "/");
    let lineNumber = Number(match[3]),
      column = Number(match[4]),
      fn = match[1];
    // Next installs an unsourcemapped Error.prepareStackTrace. Consult Node's in-process
    // source-map cache explicitly instead of overriding Next's formatter or reading arbitrary files.
    const origin = findSourceMap(file)?.findOrigin(lineNumber, column);
    if (origin && "fileName" in origin) {
      file = origin.fileName.replace(/^file:\/\//, "").replaceAll("\\", "/");
      lineNumber = origin.lineNumber;
      column = origin.columnNumber;
      fn = origin.name || fn;
    }
    const cwd = process.cwd().replaceAll("\\", "/");
    if (file.startsWith(cwd + "/")) file = file.slice(cwd.length + 1);
    else if (!file.startsWith("node:")) {
      const source =
        /(?:^|\/)((?:src|scripts|prisma|tests|node_modules|\.next)\/.*)$/.exec(
          file,
        );
      file = source ? source[1] : `[external]/${path.posix.basename(file)}`;
    }
    // Drop query strings, URLs, eval frames and paths carrying arbitrary text.
    if (
      file.length > 300 ||
      !/^[\w@./:[\]()+-]+$/.test(file) ||
      /[?#]/.test(file) ||
      /[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b(?:\d{1,3}\.){3}\d{1,3}\b/i.test(file)
    )
      continue;
    result.push({
      file,
      line: lineNumber,
      column,
      ...(fn &&
      fn.length <= 120 &&
      /^(?:async |new )?[\w.$<>]+(?: \[as [\w$]+\])?$/.test(fn)
        ? { function: fn }
        : {}),
    });
    if (result.length === 24) break;
  }
  return result;
}

/** Only explicitly selected diagnostic fields; bounded, cycle-safe chained causes. */
export function errorDiagnostic(
  value: unknown,
  debug: boolean,
  seen = new Set<unknown>(),
  depth = 0,
): ErrorDiagnostic {
  try {
    return inspectError(value, debug, seen, depth);
  } catch {
    return { name: "UninspectableError", stack: [] };
  }
}
function inspectError(
  value: unknown,
  debug: boolean,
  seen: Set<unknown>,
  depth: number,
): ErrorDiagnostic {
  if (seen.has(value) || depth >= 5 || seen.size >= 20)
    return { name: "TruncatedCause", stack: [], truncated: true };
  seen.add(value);
  const constructorName = identifier(read(read(value, "constructor"), "name"));
  const ownName = identifier(read(value, "name"));
  const name =
    ownName && ownName !== "Error"
      ? ownName
      : constructorName && constructorName !== "Object"
        ? constructorName
        : "NonError";
  const code =
    errorCode(read(value, "code")) ??
    errorCode(read(value, "Code")) ??
    errorCode(read(value, "errno")) ??
    errorCode(read(value, "responseCode"));
  const diagnostic: ErrorDiagnostic = {
    name,
    ...(code ? { code } : {}),
    stack: frames(read(value, "stack")),
  };
  if (debug) {
    const message = read(value, "message");
    if (typeof message === "string" || typeof value === "string")
      diagnostic.message = redactErrorMessage(
        typeof message === "string" ? message : (value as string),
      );
  }
  const cause = read(value, "cause");
  if (cause !== undefined)
    diagnostic.cause = errorDiagnostic(cause, debug, seen, depth + 1);
  if (value instanceof AggregateError) {
    const errors = read(value, "errors");
    if (Array.isArray(errors))
      diagnostic.errors = errors
        .slice(0, 5)
        .map((error) => errorDiagnostic(error, debug, seen, depth + 1));
  }
  return diagnostic;
}
