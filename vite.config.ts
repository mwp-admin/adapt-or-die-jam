import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

function gitSha(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD').toString().trim();
  } catch {
    return 'unknown';
  }
}

// Extra HTML pages built alongside the game (e.g. showcase.html); each is picked up once the file exists.
const pages = ['index.html', 'showcase.html'].filter((p) => existsSync(resolve(__dirname, p)));

// GitHub Pages serves the repo at /adapt-or-die-jam/.
export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/adapt-or-die-jam/' : '/',
  build: {
    rollupOptions: { input: Object.fromEntries(pages.map((p) => [p.replace(/\.html$/, ''), resolve(__dirname, p)])) },
  },
  define: {
    __BUILD_NUMBER__: JSON.stringify(process.env.GITHUB_RUN_NUMBER ?? 'dev'),
    __COMMIT__: JSON.stringify(gitSha()),
  },
  test: {
    include: ['src/**/*.test.ts', 'tests/unit/**/*.test.ts'],
    environment: 'node',
    // CI runners are ~3x slower than a laptop: the level generator's sweep test needs ~8 s there
    testTimeout: 30_000,
  },
}));
