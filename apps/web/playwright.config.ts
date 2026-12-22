import { defineConfig } from "@playwright/test";
export default defineConfig({
  webServer:
    process.env.TEST_BUILD === "1"
      ? {
          command: "npm run start -- -H 127.0.0.1 -p 3013",
          url: "http://127.0.0.1:3013",
          reuseExistingServer: false,
        }
      : undefined,
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  timeout: 420000,
  expect: { timeout: 85000 },
  workers: 1,
  use: {
    actionTimeout: 85000,
    baseURL:
      process.env.TEST_BUILD === "1"
        ? "http://127.0.0.1:3013"
        : process.env.WEB_URL || "http://127.0.0.1:3011",
    screenshot: "only-on-failure",
  },
});
