import { execSync } from 'node:child_process';
import { defineConfig } from 'vitest/config';

function gitSha(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD').toString().trim();
  } catch {
    return 'unknown';
  }
}

// GitHub Pages serves the repo at /adapt-or-die-jam/.
export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/adapt-or-die-jam/' : '/',
  define: {
    __BUILD_NUMBER__: JSON.stringify(process.env.GITHUB_RUN_NUMBER ?? 'dev'),
    __COMMIT__: JSON.stringify(gitSha()),
  },
  test: {
    include: ['src/**/*.test.ts', 'tests/unit/**/*.test.ts'],
    environment: 'node',
  },
}));
