import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "*.spec.ts",
  workers: 1,
  timeout: 90_000,
  use: { baseURL: "http://localhost:3100", channel: process.env.E2E_BROWSER ?? "msedge", screenshot: "only-on-failure" },
  webServer: { command: "npx tsx tests/e2e/server.ts", url: "http://localhost:3100/api/health", timeout: 180_000, reuseExistingServer: false },
});
