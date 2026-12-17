import { defineConfig, devices } from '@playwright/test';

// Smoke tests run against the production build (same base path as Pages).
// PW_PORT lets each worktree use its own port; a server is never reused, so a test can't hit another worktree's build.
const port = Number(process.env.PW_PORT ?? 4173);
const base = `http://localhost:${port}/adapt-or-die-jam/`;

export default defineConfig({
  testDir: 'tests/e2e',
  // CI runs swiftshader at ~2 fps at full size; sim time is frame-driven, so give it room and render small.
  timeout: process.env.CI ? 60_000 : 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: base,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(process.env.CI ? { viewport: { width: 800, height: 500 } } : {}),
        launchOptions: { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] },
      },
    },
  ],
  webServer: {
    command: `npm run build && npm run preview -- --port ${port} --strictPort`,
    url: base,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
