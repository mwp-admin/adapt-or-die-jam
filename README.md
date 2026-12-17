# Adapt or Die (jam build)

Progressive 3D roguelite: rebuild a ruined hub town with resources from runs through the body. Three.js + TypeScript + Vite. Block-out art only.

**Live:** https://mwp-admin.github.io/adapt-or-die-jam/

```
npm ci
npm run dev        # http://localhost:5173
npm run typecheck && npm test
npm run test:e2e   # Playwright smoke against the production build
```

Design: `Team/jam/JAM.md`. Each engineer works in their own git worktree (`../adapt-or-die-jam-<name>`), never in the shared checkout. `git pull --rebase` before every push to `main`; CI (typecheck + Vitest + build + Playwright) must stay green.
