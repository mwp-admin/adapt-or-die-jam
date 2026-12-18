# Generated levels (atlas) — GDD 0.7

A run is ONE generated level: a winding path of open chambers joined by corridors, 1–2 dead-end branches (chests, crystal nodes),
the entrance at one end, the boss chamber at the other (it seals behind you). The chambers are the existing room templates
(`data/world/rooms/*.json`, see ROOMS.md), so new chamber = new room JSON, no code. Code: `src/world/level/`, scene: `RunScene` (level mode).

## Data
`data/meta/incursions/<id>.json`:
```json
"level": { "chambers": [3, 4], "branches": [1, 2], "packs": { } }
```
- `chambers` [min, max]: chambers on the main path before the boss, the start chamber included.
- `branches` [min, max]: dead-end side chambers.
- `packs`: vex's germ-pack plan, passed through untouched (opaque for now).
- Biome (`data/world/biomes/<id>.json`): `rooms` = the chamber templates (picked at random per chamber), `bossRoom` = the boss chamber. Biome tints/decor apply as before.
- Without `level` an incursion plays the old room-by-room run (`rooms`); tests force it with `run.scene.legacyRooms = true`.

## Generator
```ts
import { generateLevel, validateLevel } from 'src/world/level';
const level = generateLevel(world, 'lungs', inc.level, inc.features, seed);   // pure, seeded: same seed = same level
```
World metres, x right, z down the screen, the start chamber centred on (0, 0). Layout: a grid of cells (pitch = biggest chamber + 10 m);
the main path walks N/E/W only (never south, nothing hides behind the camera-side wall) and prefers turning; branches hang off middle chambers.
Templates may be mirrored left-right. Obstacles/hazards/chests in front of a corridor mouth are dropped. Walls are built around the union of floors.
`validateLevel` floods the free floor from the player spawn; `generateLevel` tries up to 24 derived seeds until everything is reachable (tests assert 0 retries on 360 seeds).

`LevelDef`:
- `chambers[]` `{id, kind: start|combat|branch|boss, template, cx, cz, halfX, halfZ, section 0..1 (along the path), onPath, cell}`
- `corridors[]` `{from, to, rect}`; `floors[]` (all walkable rects); `walls[]` `{box, height, side}`
- `obstacles[] / hazards[] / chests[] / nodes[]` in world coordinates (ids prefixed by the chamber id)
- `slots[]` `{x, z, chamber, section, branch}`: free floor spots for germ packs (the template's enemy spawns; none in the start chamber; the boss chamber's are its adds)
- `playerSpawn`, `bossChamber`, `bossSpawn`, `gate` (plug in the corridor into the boss chamber), `sealRect`, `exitPad`, `bounds`

## Runtime
`LevelRuntime(level)`: `track(x, z)` each tick (emits `chamber {chamber, first}`, seals the boss chamber when the player is inside `sealRect`),
`seal()`, `clear()` (boss dead → `cleared`, the pad is live), `exitAt(x, z)`, plus the same `stepHazards / floorAt / hitChests / colliders / syncPhysics` as `RoomRuntime`.
`LevelView(level, biome)`: floor/walls/obstacles merged (3 draw calls), decor instanced per chamber, `setSealed`, `setCleared`, `breakChest`.

## RunScene (level mode)
- Camera: the fixed angle follows the player (eased), clamped to the level. `scene.overview = true` frames the whole level (debug/screenshots).
- Packs: `PackSpawn {who, x, z, chamber}[]` is planned at generation (`stubPacks` in src/scenes/levelPacks.ts, to be replaced by vex's `planPacks`)
  and spawned when the player is within 24 m of one of its spots (`PACK_WAKE`). No waves, no door locks.
- Boss: entering the boss chamber seals the gate and starts the encounter's boss room (boss alone at `bossSpawn`); boss dead → exit pad glows → stand on it = run won.
- Events: `roomStart` (boss only), `roomCleared` (boss dead), `chestBroken`, `hazardHit`, `end` as before. `state()` → `{room: chamber id | 'corridor', index, total, locked}`.
- Debug: `scene.levelSeed = n` (before `go('run')`) replays a level; `debugClear()` = boss dead; `debugExitPoint()` = the exit pad.
