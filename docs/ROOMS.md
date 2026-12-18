# Run rooms, biomes and the town (atlas)

> GDD 0.7: a run is now ONE generated level built from these rooms as chambers. See **LEVELS.md**. The room-by-room flow below still works for incursions without `level`.

Everything here is data under `data/world/` plus `src/world/`. New room = new JSON file, no code.

```
data/world/rooms/<id>.json    a room template (reused by every biome)
data/world/biomes/<id>.json   colours + lights + which rooms, in what order
src/world/rooms/              schema (zod), loader, geometry, RoomRuntime, RoomView, RunFlow
src/world/                    town: townModel (colliders/E spots), buildingVisual (L0..L3), levels (LevelSource)
src/scenes/{Town,Run}Scene.ts scenes that use them
```
Coordinates: metres, x right, z down the screen, y up. A room is centred on the origin.

## Room (`data/world/rooms/*.json`)
```json
{ "id": "open_pillars", "kind": "combat" | "boss",
  "bounds": { "halfX": 14, "halfZ": 10 },
  "wallHeight": 3.2, "frontWallHeight": 0.9,           // optional; south (camera side) wall stays low
  "obstacles": [ { "x": -6, "z": -3.5, "w": 2, "d": 2, "h": 3, "feature": "alveoli_pillar" } ],   // axis-aligned blocks; `feature` (optional) = only when the incursion lists it
  "doors": [ { "id": "in",  "side": "south", "offset": 0, "width": 4, "role": "entry" },
             { "id": "out", "side": "north", "offset": 0, "width": 4, "role": "exit" } ],
  "spawns": { "player": {"x":0,"z":8}, "enemies": [ {"x":-10,"z":-6}, ... ], "boss": {"x":0,"z":-5} },
  "enemyCount": [4, 6],                                // optional: how many enemy points a visit uses
  "nodes": [ { "x": -11, "z": 6.5, "rare": false } ], // crystal-node spots; rare = scarce crystal
  "hazards": [ { "id": "pool", "kind": "acid" | "spikes" | "gust" | "mucus", "x": 0, "z": 2.5, "w": 6, "d": 3,
                 "damage": 4, "interval": 0.5,               // acid, spikes
                 "push": {"x": -3.2, "z": 0},                // gust: m/s shove while inside
                 "grip": 0.3 } ],                            // mucus: traction 0..1 (1 = normal)
  "chests": [ { "id": "crate", "x": -11, "z": -3, "hp": 3, "size": 1.4, "loot": { "oxygen": 3 } } ] }  // breakable, loot = resource id -> amount
```
Extras: a hazard hurts a target on entry, then every `interval` s while it stays (`acid` = damage pool, `spikes` = contact membrane;
same rule, different look). A chest is solid until `hp` hits land, then drops `loot` into the run's haul (added to the summary).
Not solid or blocking: hazards.
**Features (GDD 0.5):** the incursion lists `features`; a room visit keeps only the hazards/obstacles of those features (`resolveRoom`, src/world/rooms/features.ts).
Hazard kind decides its feature: `acid`=acid_pool, `spikes`=bone_spike, `gust`=air_gust, `mucus`=mucus_floor. Obstacles carry `feature` (`alveoli_pillar`, `pillar_lanes`) or none (base layout, always on).
Lungs = air_gust + alveoli_pillar, Gut = acid_pool + mucus_floor, Brain = bone_spike + pillar_lanes. Gust shoves the player each tick (RunSim.nudge, stops at walls); `rt.floorAt(x, z)` returns `{pushX, pushZ, grip}`. Mucus grip is reported but not applied to movement yet. Checked on load: inside bounds, not on the player spawn, chests not on obstacles/spawns/nodes/hazards.
Rules (checked on load, errors read `file › path: why`): nothing spawns outside bounds or inside an obstacle,
exactly one `entry` door and at least one `exit`, doors fit their wall, the player starts within 5 m of the entry door,
boss rooms need `spawns.boss` (their `enemies` are where its adds appear).

## Arena knobs (`data/world/arena.json`)
```json
{ "scale": 1.66, "obstacleScale": 1.25, "hazardScale": 1.3, "wall": { "thickness": 0.4 } }
```
Applied to every room when the world loads (after validation, so room files stay authored at 1x). `scale` is linear: floor area = scale² (1.66 → 2.75x). It moves bounds, door offsets, spawns, nodes, chests and the positions of obstacles and hazards (door widths stay). `obstacleScale` / `hazardScale` grow their footprints. `wall.thickness` is the rim wall depth for rooms and generated levels (`RoomDef.wallThickness`, `LevelDef.wallThickness`). The level generator sizes chambers and the grid from the scaled bounds, so it follows. Legacy e2e specs multiply their authored spots by `K` (`tests/e2e/arena.ts`).

## Biome (`data/world/biomes/*.json`)
`floor, wall, obstacle, door{locked,open}, node, rareNode, hazard{acid,spikes,gust,mucus}, chest, background, fog{color,near,far}, ambient{color,intensity}, sun{color,intensity,position}`,
`rooms` (combat templates, used in order, cycled), `bossRoom`. Biome id = `biome` in `data/meta/incursions/*.json` (lungs, gut, brain).

**Scenery + showcase (`decor`, `showcase`)**: a biome may list `decor` entries `{id, shape: sphere|cone|cylinder|box|octahedron, zone: behind|floor, count, color, glow, size:[min,max], height:[min,max]}`.
Each is ONE InstancedMesh (one draw call), placed by a seeded RNG (same room, same look). `behind` = outside the N/E/W walls, tall enough to show over them (alveoli, villi, bone knobs);
`floor` = flat patches kept off hazards, obstacles, spawns, nodes, chests and doors. Run rooms get it too. `showcase: {room, boss, features}` = the biome's own Scene room (`showcase_<biome>`, 8 germ spawns,
1-2 hazards) and the arena used for the Boss button, with the hazard features that switch on.
```ts
import { buildEnvRoom, loadWorld, worldFiles } from 'src/world/rooms';
const env = buildEnvRoom(world, 'gut' /* | 'lungs' | 'brain' */, 'room' /* | 'boss' */);
scene.add(env.view.group);            // floor, walls, obstacles, hazards, nodes, crate, decor; doors already open
env.grade(scene, hemiOrAmbient, sun); // background, fog, ambient/hemi, sun from the biome
env.room.spawns.player / .enemies / .boss   // where to put the player and germs (room coords, centred on 0,0)
env.dispose();                        // when switching env
```

## A run
`planRun(biome, incursion.rooms)` = the first N combat rooms (cycled) + the boss room. `RunScene` loads them one by one:
doors lock on entry, open when the room is cleared, walk into the exit strip to go on. After the boss room the run is won.

Hooks for whoever spawns germs (vex / ivy), set on `RunScene.hooks`:
- `onRoomStart({ room, runtime, enemySpawns, bossSpawn?, nodes, isBoss, index, total })`: spawn the germs here.
- `enemiesAlive(): number`: polled while locked; the room opens at 0. Or call `runtime.clear()` yourself. Default: 0 (an empty room opens at once).
- `onRoomEnd()`: remove leftovers.
- `runtime.colliders()` (XZ boxes for the block-out mover) and `runtime.syncPhysics(world)` (AABBs into the combat `PhysicsWorld`; call again after the doors change).
Events on `RunScene.events`: `roomStart`, `roomCleared`, `end {incursion, won}`. Player death: `runScene.finish(false)`.
Extras: `RunScene.events` emits `hazardHit {hazard, target, damage}` (target `"player"`; whoever owns the player's HP applies it)
and `chestBroken {index, loot}`. Combat calls `runScene.hitChests(x, z, radius, damage)` from the player's attack hits
(or `runtime.hitChests`); after a `chest` event call `runtime.syncPhysics(world)` again so the crate stops blocking. `runtime.stepHazards(dt, targets)` takes any `{id,x,z,radius}`, so germs can be hurt too.
The player is real now (src/scenes/RunSim.ts): `bootGame()` per run, ivy's player character (PlayerInput: WASD, mouse aim, click = sword, Space = dash) on a `PhysicsWorld` that holds the room solids (re-synced when doors/chests change),
block-out capsules for every character in `combat.characters` (colour = `model.color`). On `RunScene`:
- `game` -> `{combat, world, registry, store}`; `playerState()` -> `{ch, x, z, hp, maxHp}`; `spawnGerm(id, x, z)` / `despawn(ch)` for the encounter host; `teleport(x, z)`; `feel` (a `FeelSink`, set before the run) for shake/vfx/sfx.
- Acid/spikes damage the player's real HP (tag `hazard`); player death -> 1.2 s -> `finish(false)`. A non-dash/hurt/die `cast` chips chests 1.2 m ahead (radius 1.8) until strikes report their own hits.
- Encounters: `RunEncounter` (src/scenes) runs `data/encounters/<incursion>.json` per room (waves, ground tell, boss alone in the boss room) and holds the room shut until every germ is dead. `RunScene.encounters = false` switches it off for tests that drive the room by hand.
- Not done: the UI-blocking flag does not stop the player (a panel open during a run still lets WASD through).
Debug: `__game.run.scene.debugBreakChests()`, `__game.run.state()`, `__game.run.clearRoom()`.

## Town
`town.layout.json` (pix) is the footprint; `TownScene(levelSource)` paints each building at L0 rubble / L1 frame / L2 built / L3 glowing + roof props.
`townLevels(getTown())` is the adapter for rex's Town. E spots fire `townScene.interact` with `tree | npc | <building id>`.

## Perf notes
Rooms are ~25 meshes, the town ~150, one shadowless sun + ambient. Static geometry is not merged yet; revisit only if a laptop drops under 60 fps.

## Liquid and ground slam (FX_SYSTEM primitives)

- **Liquid** (`src/game/render/Liquid.ts`, `data/tuning/liquid.json`): `LiquidPool` is one shader-drawn puddle (spreading splat, wobbling edge, wet glints lit from the world's up-left, rim, bubbles). Kinds are `base` + per-kind overrides: `acid` (lob zones and the room/level acid hazards, with bubble and fume particle recipes) and `spill` (death spills, spawned by `Fx.gibs`). A `zone` effect can name another kind with `"liquid": "<kind>"`. New liquid = a new entry under `kinds`. Room/level acid fills its collision rectangle (`square`) and runs on `RoomView.update` / `LevelView.update`.
- **Ground slam** (`src/game/render/GroundAoe.ts`, `data/tuning/groundaoe.json`): any strike whose `vfx` name is listed in `cues` (today `shockwave`) gets a crack decal (only from `crack.minRadius`), the `ring` and `dust` particle recipes, thrown debris and optional shake, all sized by the strike's radius and tinted by its colour. New slam look = a new cue with overrides.

## Colliders = meshes (rule)

Every collider has a visible mesh of the same footprint, and anything with no mesh is walkable. `src/world/colliderAudit.ts` checks it by casting rays down through the real meshes of a level, a room or the town and comparing them with the real colliders (`colliders.test.ts`; set `COLLIDER_SHOTS=<dir>` to also write top-down SVGs: grey = mesh, pink = collider, red = invisible collider, yellow = walk-through mesh). Town buildings block what their level shows (`buildingSolids.ts`): a ruin only its broken walls, a frame its posts, a built one its whole body. A new solid thing = a mesh + the same footprint in the collider list, or the audit fails.
