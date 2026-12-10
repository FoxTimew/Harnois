export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    const { getServerEnv } = await import("./server/env");
    const { log, logError, announceLoggingMode } =
      await import("./server/operations/log");
    announceLoggingMode();
    try {
      const env = getServerEnv();
      if (env.TRUSTED_PROXY_IP_HEADER === "none") {
        log("warn", "PROXY_IP_UNCONFIGURED");
      }
      log("info", "SERVER_STARTED");
    } catch (error) {
      // Next can keep listening after a rejected instrumentation hook.
      // A bad configuration must terminate the server before accepting requests.
      logError("SERVER_CONFIGURATION_INVALID", error);
      process.exit(1);
    }
  }
}

export async function onRequestError(error: unknown) {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { logError } = await import("./server/operations/log");
    logError("REQUEST_FAILED", error);
  }
}
