import { announceLoggingMode, logError } from "./log";
// Operator stdout (e.g. the explicit bootstrap invitation) is not an application log.
process.env.HARNOIS_PROCESS = "command";
announceLoggingMode("command");
// Catch configuration failures thrown before a command enters its local try/finally.
process.once("uncaughtException", (error) => {
  logError("COMMAND_FAILED", error, "command");
  process.exit(1);
});
process.once("unhandledRejection", (error) => {
  logError("COMMAND_FAILED", error, "command");
  process.exit(1);
});
