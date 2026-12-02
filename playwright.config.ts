import { defineConfig } from "@playwright/test";
import { loadTestEnvironment } from "./scripts/test-environment.mjs";

loadTestEnvironment();

export default defineConfig({
  testDir: "./tests/e2e",
  globalTeardown: "./tests/e2e-teardown.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://localhost:3041",
    trace: "retain-on-failure",
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
  },
  projects: [
    {
      name: "mobile",
      use: { browserName: "chromium", viewport: { width: 375, height: 812 } },
    },
    {
      name: "desktop",
      use: { browserName: "chromium", viewport: { width: 1280, height: 900 } },
    },
  ],
  // External mode is only for local diagnosis of an already started test stack.
  webServer:
    process.env.HARNOIS_E2E_EXTERNAL === "true"
      ? undefined
      : {
          command: "node scripts/e2e-server.mjs",
          url: "http://localhost:3041",
          reuseExistingServer: false,
          timeout: 600000,
        },
});
