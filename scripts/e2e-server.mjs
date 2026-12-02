import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { loadTestEnvironment } from "./test-environment.mjs";
loadTestEnvironment();
const database = new URL(process.env.DATABASE_URL);
if (decodeURIComponent(database.pathname.slice(1)) !== "harnois_test")
  throw new Error("Browser tests require harnois_test.");
database.hostname = "db";
database.port = "5432";
const env = {
  DATABASE_URL: database.href,
  POSTGRES_USER: decodeURIComponent(database.username),
  POSTGRES_PASSWORD: decodeURIComponent(database.password),
  POSTGRES_DB: "harnois_test",
  APP_PORT: "3041",
  // Test fixture emulates a trusted proxy on a loopback-only listener.
  TRUSTED_PROXY_IP_HEADER: process.env.HARNOIS_E2E_IP_MODE || "x-real-ip",
  BETTER_AUTH_URL: "http://localhost:3041",
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
  ENCRYPTION_KEY: process.env.ENCRYPTION_KEY,
  S3_ENDPOINT: "http://harnois-e2e-seaweedfs-1:8333",
  S3_BUCKET: "harnois-test",
  S3_REGION: "us-east-1",
  S3_ACCESS_KEY: "harnois-test-app",
  S3_SECRET_KEY: randomBytes(32).toString("hex"),
  S3_BOOTSTRAP_ACCESS_KEY: "harnois-test-bootstrap",
  S3_BOOTSTRAP_SECRET_KEY: randomBytes(32).toString("hex"),
  S3_FORCE_PATH_STYLE: "true",
};
mkdirSync(".local", { recursive: true });
const envFile = ".local/compose-test.env";
writeFileSync(
  envFile,
  Object.entries(env)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n") + "\n",
  { mode: 0o600 },
);
const args = [
  "compose",
  "-f",
  "compose.prod.yml",
  "-f",
  "compose.e2e.yml",
  "--env-file",
  envFile,
];
// Compose gives the parent environment priority over --env-file. The test runner's
// host DATABASE_URL must not override the rewritten container database address.
const dockerEnv = { ...process.env };
for (const key of Object.keys(env)) delete dockerEnv[key];
const build = spawnSync("docker", [...args, "build", "app"], {
  stdio: "inherit",
  env: dockerEnv,
});
if (build.status !== 0) process.exit(build.status ?? 1);
// Recreate S3 so the newly generated test credentials are reloaded.
const up = spawn(
  "docker",
  [
    ...args,
    "up",
    "--force-recreate",
    "--always-recreate-deps",
    "--abort-on-container-failure",
    "app",
  ],
  { stdio: "inherit", env: dockerEnv },
);
up.on("exit", (code) => process.exit(code ?? 1));
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => {
    spawnSync("docker", [...args, "stop", "app", "seaweedfs"], {
      stdio: "ignore",
      env: dockerEnv,
    });
    up.kill();
    process.exit(0);
  });
