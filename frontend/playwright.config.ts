import { defineConfig } from '@playwright/test'

// Runs against a running stack (docker compose, or `npm run dev` with the API on :8000).
// Set PW_CHROMIUM_PATH to reuse a preinstalled Chromium binary; otherwise Playwright's own browser is used.
export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    trace: 'off',
    screenshot: 'only-on-failure',
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
})
