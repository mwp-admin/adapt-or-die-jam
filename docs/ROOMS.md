# Run rooms, biomes and the town (atlas)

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
  "obstacles": [ { "x": -6, "z": -3.5, "w": 2, "d": 2, "h": 3 } ],   // axis-aligned blocks, pillars are small blocks
  "doors": [ { "id": "in",  "side": "south", "offset": 0, "width": 4, "role": "entry" },
             { "id": "out", "side": "north", "offset": 0, "width": 4, "role": "exit" } ],
  "spawns": { "player": {"x":0,"z":8}, "enemies": [ {"x":-10,"z":-6}, ... ], "boss": {"x":0,"z":-5} },
  "enemyCount": [4, 6],                                // optional: how many enemy points a visit uses
  "nodes": [ { "x": -11, "z": 6.5, "rare": false } ] } // crystal-node spots; rare = scarce crystal
```
Rules (checked on load, errors read `file › path: why`): nothing spawns outside bounds or inside an obstacle,
exactly one `entry` door and at least one `exit`, doors fit their wall, the player starts within 5 m of the entry door,
boss rooms need `spawns.boss` (their `enemies` are where its adds appear).

## Biome (`data/world/biomes/*.json`)
`floor, wall, obstacle, door{locked,open}, node, background, fog{color,near,far}, ambient{color,intensity}, sun{color,intensity,position}`,
`rooms` (combat templates, used in order, cycled), `bossRoom`. Biome id = `biome` in `data/meta/incursions/*.json` (lungs, gut, marrow).

## A run
`planRun(biome, incursion.rooms)` = the first N combat rooms (cycled) + the boss room. `RunScene` loads them one by one:
doors lock on entry, open when the room is cleared, walk into the exit strip to go on. After the boss room the run is won.

Hooks for whoever spawns germs (vex / ivy), set on `RunScene.hooks`:
- `onRoomStart({ room, runtime, enemySpawns, bossSpawn?, nodes, isBoss, index, total })`: spawn the germs here.
- `enemiesAlive(): number`: polled while locked; the room opens at 0. Or call `runtime.clear()` yourself. Default: 0 (an empty room opens at once).
- `onRoomEnd()`: remove leftovers.
- `runtime.colliders()` (XZ boxes for the block-out mover) and `runtime.syncPhysics(world)` (AABBs into the combat `PhysicsWorld`; call again after the doors change).
Events on `RunScene.events`: `roomStart`, `roomCleared`, `end {incursion, won}`. Player death: `runScene.finish(false)`.
Debug: `__game.run.state()`, `__game.run.clearRoom()`.

## Town
`town.layout.json` (pix) is the footprint; `TownScene(levelSource)` paints each building at L0 rubble / L1 frame / L2 built / L3 glowing + roof props.
`townLevels(getTown())` is the adapter for rex's Town. E spots fire `townScene.interact` with `tree | npc | <building id>`.

## Perf notes
Rooms are ~25 meshes, the town ~150, one shadowless sun + ambient. Static geometry is not merged yet; revisit only if a laptop drops under 60 fps.
