import { defineConfig } from "@playwright/test";
/** Already running disposable production-image laboratory; no development database. */
export default defineConfig({
  testDir: "../e2e",
  testMatch: "privacy-erasure.spec.ts",
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  outputDir: "../../test-results/privacy-erasure",
  use: {
    baseURL: process.env.HARNOIS_E2E_ORIGIN ?? "http://localhost:3052",
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
    trace: "retain-on-failure",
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
});
