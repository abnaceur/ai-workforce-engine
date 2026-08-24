import { defineConfig, devices } from "playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: "./node_modules/.cache/playwright-test-results",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : 4,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "avatar-chromium",
      testMatch: /avatar-lab\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "workforce-chromium",
      testMatch:
        /(?:worker-chat(?:-avatar)?|worker-detail|worker-recruitment|worker-wizard|workforce-dashboard)\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], baseURL: "http://127.0.0.1:4174" },
    },
  ],
  webServer: [
    {
      command:
        "npm run dev --workspace @1122/avatar-lab -- --host 127.0.0.1 --port 4173",
      url: "http://127.0.0.1:4173/avatar-lab/mounir",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command:
        "npm run dev --workspace @1122/web -- --host 127.0.0.1 --port 4174",
      url: "http://127.0.0.1:4174",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
