import { defineConfig, devices } from "@playwright/test";

import { getTestServiceConfig } from "./tests/helpers/test-env";

const testConfig = getTestServiceConfig();

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: testConfig.e2eBaseUrl,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `pnpm --filter web exec next dev --hostname 127.0.0.1 --port ${testConfig.e2ePort}`,
    url: testConfig.e2eBaseUrl,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      NODE_ENV: "development",
      NEXT_DIST_DIR: ".next-e2e",
      BETTER_AUTH_URL: testConfig.e2eBaseUrl,
      BETTER_AUTH_SECRET: testConfig.betterAuthSecret,
      DATABASE_URL: testConfig.databaseUrl,
    },
  },
});
