import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: "./e2e-app",
  outputDir: "./e2e-results/app-traces",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  forbidOnly: !!process.env.CI,
  reporter: "list",
})
