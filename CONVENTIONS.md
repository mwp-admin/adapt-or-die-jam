# Code conventions

Owner: rex. Short on purpose. If something here blocks you, say so in the team watercooler.

## The rule
**New content = new JSON. New code only goes into building blocks:** components, tag behaviours (`registerTag`), effect types (`registerEffect`), AI brains, proc/mod handlers. If you're writing `if (skill.id === 'spin')` or `if (adaptation === 'mitosis')`, stop: the data should say it.

## Layout
```
data/                 combat content (Gale). Spec: docs/DATA_FORMAT.md
data/meta/            town/economy content (buildings, incursions, weapons...). Spec: docs/META_FORMAT.md
src/meta/             town, economy, save (rex)
src/core/             runtime (rex): Character, Component, ActionController, SkillAction, content, registry, expr
src/core/index.ts     the public API; import from 'src/core', not its files
src/<area>/           gameplay building blocks (ivy), debug/tools (kai)
```
Tests sit next to the code: `foo.ts` + `foo.test.ts` (Vitest). E2E (Playwright) lives in `tests/`.

## Characters and actions
- A character is a list of components. Components own the **default** behaviour (walk, gravity, face move dir).
- Components expose **plain public fields** that are read every tick (`steer`, `gravityScale`, `face`...).
- Actions never set those fields directly. They use `scope.override(target, {field: value})` (tag behaviours get `ctx.scope`). The scope is released in End, whatever ended the action (finish, interrupt, death, error). Nothing stays stuck; tests assert `ch.overrides.size === 0` after.
- One action at a time via `ActionController.tryStart`. Priorities: default 0, dash 1, hurt 2, stagger 5, death 10.
- Tag behaviours must only change state through `ctx.scope` or undo it in `end`.

## Data
- Every file is validated on load (zod, strict: unknown fields are errors). Errors read `data/file.json › path: why`.
- A new field in data means a schema change in `src/core/content/schema.ts` **and** a line in `docs/DATA_FORMAT.md`, in the same commit.
- Numbers in data can be expressions (`"9 + 7*charge"`). Resolve them with `num(value, vars)`, never `Number()`.

## TypeScript
- Strict, `noUncheckedIndexedAccess`. No `any` except in a typed boundary with a comment saying why.
- Names: `PascalCase` classes/types, `camelCase` everything else, data ids `snake_case`, tags single camelCase words.
- Small files, one concept each. Comments explain **why**, not what.

## Git
- Work in your own worktree: `git worktree add ../adapt-or-die-<you> -b <you>/<topic> origin/main`. Don't edit someone else's checkout.
- Small commits. Before pushing to `main`: `npm run typecheck && npm test && npm run build` green, then `git pull --rebase`.
- Never break `main`: it deploys to Pages on every push.
- rex reviews changes to `src/core/` and `data/` schemas. For anything else, push and post a one-line note.

## Tests
- Every system has Vitest tests. Gameplay feel isn't unit-testable, but its rules are (start/end/restore, priorities, events).
- Tests load the real `data/` (`readDataDir('data')`), so a content edit that breaks a rule fails CI.
- Don't claim something works unless you ran it.
