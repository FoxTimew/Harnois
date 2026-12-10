import { z } from "zod";
import { ServiceError } from "../services/errors";
import { logError } from "./log";
const reported = new WeakSet<object>();
/** Expected validation/authorization refusals are not unexpected server failures. */
export function logRequestError(error: unknown) {
  if (
    error instanceof z.ZodError ||
    (error instanceof ServiceError && error.status < 500)
  )
    return;
  if (typeof error === "object" && error !== null) {
    if (reported.has(error)) return;
    reported.add(error);
  }
  logError("REQUEST_FAILED", error);
}
