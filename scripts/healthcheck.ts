import { databaseHealth, readiness } from "../src/server/operations/health";
import { readWorkerIdentity } from "../src/server/worker/identity";
import { logError, announceLoggingMode } from "../src/server/operations/log";
announceLoggingMode();
async function main() {
  if (process.argv[2] === "worker") {
    const identity = await readWorkerIdentity();
    const checks = await databaseHealth(identity.id);
    const healthy = checks.database === "ok" && checks.worker === "ok";
    process.stdout.write(
      JSON.stringify({ status: healthy ? "ready" : "unavailable", checks }) +
        "\n",
    );
    process.exitCode = healthy ? 0 : 1;
  } else if (process.argv[2] === "app") {
    const response = await fetch("http://127.0.0.1:3000/api/health", {
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok || (await response.json()).status !== "ok")
      throw new Error("Unavailable");
    const result = await readiness();
    process.stdout.write(JSON.stringify(result) + "\n");
    process.exitCode = result.status === "ready" ? 0 : 1;
  } else throw new Error("Unknown check");
}
main().catch((error) => {
  logError("HEALTH_CHECK_FAILED", error);
  process.stdout.write('{"status":"unavailable"}\n');
  process.exitCode = 1;
});
