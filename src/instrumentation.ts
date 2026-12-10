export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    const { getServerEnv } = await import("./server/env");
    const { log } = await import("./server/operations/log");
    try {
      const env = getServerEnv();
      if (env.TRUSTED_PROXY_IP_HEADER === "none") {
        log("warn", "PROXY_IP_UNCONFIGURED");
      }
      log("info", "SERVER_STARTED");
    } catch {
      // Next can keep listening after a rejected instrumentation hook.
      // A bad configuration must terminate the server before accepting requests.
      log("error", "SERVER_CONFIGURATION_INVALID");
      process.exit(1);
    }
  }
}

export async function onRequestError() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { log } = await import("./server/operations/log");
    log("error", "REQUEST_FAILED");
  }
}
