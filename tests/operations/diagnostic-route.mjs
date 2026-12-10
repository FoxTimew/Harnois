import {
  installProductionLogging,
  announceLoggingMode,
} from "../../src/server/operations/log.ts";
installProductionLogging();
announceLoggingMode();
const { GET } = await import("../../src/app/api/health/ready/route.ts");
const response = await GET(new Request("http://localhost/api/health/ready"));
if (response.status < 500) throw new Error("Diagnostic route did not fail");
