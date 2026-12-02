import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

export default function teardown() {
  if (
    process.env.HARNOIS_E2E_EXTERNAL === "true" ||
    !existsSync(".local/compose-test.env")
  )
    return;
  // Windows may terminate the webServer process without delivering SIGTERM.
  execFileSync(
    "docker",
    [
      "compose",
      "-f",
      "compose.prod.yml",
      "-f",
      "compose.e2e.yml",
      "--env-file",
      ".local/compose-test.env",
      "stop",
      "app",
      "seaweedfs",
    ],
    { stdio: "ignore", windowsHide: true },
  );
}
