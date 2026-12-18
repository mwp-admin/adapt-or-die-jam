# Data format v0.3

Owner: rex (Systems Lead). v0.1 03:45, v0.2 04:00 (ivy's adds), **v0.3 approved by Gale** (tap on press, hold interrupts the press's action; `data/` aligned in ef475fa). The validator in `src/core/content` is the source of truth; this file explains it.

Goal: Gale writes the player, germs, skills and the 8 adaptations as JSON; engineers only add building blocks (tag behaviours, effect types, AI brains). Every file is validated on load with `file › field: why`.

## 1. Files
```
data/characters/*.json    player + germs (same shape)
data/skills/*.json        every action: swings, jump, dash, slam, stagger, death, germ attacks
data/adaptations/*.json   rules: proc / mod / rewrite / bind
data/tuning/*.json        arena, waves, dna, camera, gen, sfx (each has its own schema)
data/config.json          global knobs: inputBuffer 0.12, procScale 0.5, maxProcDepth 2, fixedHz 60, volume 0.6 (master volume of the sound effects, 0..1)
```
One object per file. `id` must equal the file name. Unknown fields are errors (catches typos).
**`extends`**: `{ "id": "swing_2", "extends": "swing_1", ... }` deep-merges onto the parent: objects merge by key, arrays merge by index (so `states[1].effects[0].damage` can be changed alone). No chains deeper than 3.

## 2. Values
Any number field accepts:
- a number: `10`
- an expression string: `"9 + 7*charge"` (vars: `charge` 0..1, `rank` 1..n, `fallHeight` m; ops `+ - * / ( )`, `min max clamp`). Parsed and checked on load, no `eval`.
- a per-rank array (adaptations only): `[0.3, 0.4, 0.5]` = rank 1, 2, 3.

## 3. Tags: one word, three uses
A **tag** is a lowercase word. It is used to:
1. **Describe** a skill/effect/character (`primary`, `melee`, `projectile`, `spore`, `germ`). Procs and mods find things by these.
2. **Drive behaviour** while a state runs, when the tag is a registered behaviour (`velocity`, `lunge`, `charge`, `invulnerable`...). These carry data.
3. **Mark status** on a character (`infected`, `burning`) for a time.

Tag query (used by `match`, `target`): array = all must be present; `"!x"` = must not. `["projectile", "!drawback"]`.

## 4. Character
```jsonc
// data/characters/player.json
{ "id": "player",
  "tags": ["player"],
  "team": "player",                     // who can hurt whom
  "input": "player",                    // or { "ai": "chaser", "attackRange": 2.2, "attackCooldown": 1.4 } (other keys = brain params)
  "model": { "shape": "blob", "color": "#f4f4ff", "radius": 0.6 },
  "stats": { "maxHp": 100, "moveSpeed": 8, "accel": 60, "decel": 50, "airControl": 0.6, "turnRate": 20,
             "gravity": 30, "fallGravityMul": 1.6, "coyoteTime": 0.08, "size": 1 },  // only maxHp + moveSpeed required; "poise": 8 = hits with knockback <= 8 neither stagger nor push (big germs); "knockTime" 0.1 / "knockScale" 0.12 = a hit shoves knockback x knockScale metres over knockTime s, then stops
  "slots": {
    "jump":    { "tap": ["jump"] },
    "dash":    { "tap": ["dash"] },
    "primary": { "tap": ["swing_1", "swing_2", "swing_3"], "repeat": true,
                 "airTap": "air_slam", "holdTime": 0.2, "comboGrace": 0.15 }
  },
  "reactions": { "damaged": "stagger", "death": "die" },   // event -> skill
  "dna": 0,                                                   // germs: DNA dropped on death
  "dnaTags": [],                                              // what eating it teaches: offer weight x(1 + share x tuning/dna.json weightBoost) for adaptations with a matching `tags`
  "adaptations": [],                                          // start-owned (elite germs later)
  "resist": { "swing": 0.2, "proc": 1.5 } }                   // damage multiplier by attacking tag
```


**Models** (`model`, built by `src/game/render/Model.ts`): `body` is `{ kind: sphere|capsule|lobed, axes, lobes, noise: {amount, freq}, material: {kind: matte|membrane, opacity, sheen, clearcoat, rim: {color, power, strength}} }`. `noise` is seeded per spawn, so no two germs are the same. `parts` is a list of `{ part, color?, count?, size?, length?, at? }` with `part` one of `nucleus, tail, cilia, tentacles, pore, bubbles, bumps, shell, pseudopod`. Sizes and lengths are relative to the body radius. Animatable parts are named nodes inside the body group (`view.userData.squash`): `tail`, `cilia_N`, `tentacle_N`, `nucleus`, `pore`, `bubble_N`. Each sits at its attach point with identity rotation and the mesh hangs below it, so setting `rotation.x/y/z` by name pivots at the attach point. A new part is one builder in `PARTS` plus its name in `MODEL_PARTS` (schema.ts).
**Resist (weakness model):** `resist` maps a tag to a damage multiplier (<1 resists, >1 is a weakness). A hit's tags are its effect's type + the effect's `tags` + the skill's tags, or for a proc: `proc` + the adaptation id (so `swing`, `shockwave`, `projectile`, `ring`, `dash`, `proc`, `spore`...). The **largest** matching entry wins, so a weakness beats a resistance. `self` damage ignores it. The `damaged` event carries `mul`; a hit with `mul < 1` shows a grey "resist" number and plays the `resist` sfx event. See `data/characters/shelled.json`.
**Slots:** `tap` = combo list. Pressing again while the current step's state is `interruptible` (or within `comboGrace` after it ends) plays the next step; otherwise the combo resets. The last step gets the `finisher` tag automatically. **Tap always fires on press.** If the button is still held at `holdTime`, the slot's `hold` skill starts and **interrupts the action that press started**, whatever its state or priority (no `interruptible` needed). In the air, `air_slam` hangs for 0.2 s, then `charged_slam` takes over. `airTap` / `airHold` replace tap/hold while airborne (chosen at press time). Jump is tap-only.
**Repeat** (`"repeat": true`, grounded only): while the button stays down, the slot presses the tap combo again each time the running step reaches its `interruptible` window, so holding = keep attacking (combo loops). Attack rate is set by the skill states, not by click speed. A slot uses `hold` or `repeat`, not both (hold wins). The player has no ground hold now; `spin` stays in data for binds.
**Release** (`exitOn: release`) always means the button that started the action, with or without `hold` (variable jump height).
**Air variants** replace tap/hold when the slot defines any (no `airHold` = no hold in the air); `coyoteTime` counts as grounded. **Tick order:** input → `SlotController` → `ActionController` (so a release lands in the same tick).
**Input buffer:** if `tryStart` fails, the press is kept for `config.inputBuffer` (0.12 s) and retried every tick.

Stats are the character's **properties**: mods change them by name (§7).

## 5. Skill = states, each with tags and effects
```jsonc
// data/skills/swing_1.json
{ "id": "swing_1",
  "tags": ["primary", "melee"],        // what it is
  "priority": 0,                       // dash 1, stagger 5, death 10
  "cooldown": 0,
  "requires": ["grounded"],            // optional tag query vs the character's status tags
  "states": [
    { "name": "windup",  "duration": 0.06, "steer": 0.2, "face": "aim" },
    { "name": "strike",  "duration": 0.10, "steer": 0,
      "effects": [ { "type": "swing", "damage": 10, "radius": 2, "arc": 120, "knockback": 6 } ] },
    { "name": "recover", "duration": 0.20, "steer": 0.3, "interruptible": true } ] }
```
**State fields**
- `duration` (required, always a cap: nothing can run forever)
- `exitOn`: `["release", "landed", "hitWall", "hitTarget"]`, ends the state early
- `steer` 0..1 (how much move input still drives you; default 1), `gravity` multiplier (default 1), `face`: `aim | move | target | lock`
- `interruptible`: same-priority actions may cut in (combo window)
- `tags`: behaviour tags active in this state, with data: `{ "velocity": { "up": 9 }, "invulnerable": true }`
- `effects`: spawned when the state starts (or `"at": 0.05` seconds in)

**Built-in status tags** (ivy's Rigidbody keeps them on the TagSet): `grounded` (held for `coyoteTime` after leaving a ledge), `airborne`.
**`velocity` tag:** `{ forward?, up?, down?, dir?: "move"|"aim"|"facing"|"target", hold?: bool }`. No `hold` = one impulse at state start; `hold` = set every tick. `dir: "move"` falls back to facing.
`velocity` sets only the axes listed: `{ "up": 0, "forward": 0, "hold": true }` = hang in place.
**`passThrough` tag:** `true` = no collision with characters (dash goes through germs).
Germ wind-ups use a `vfx` effect (`flash_red`, `swell`).

Everything a state changes (steer, gravity, velocity mode, invulnerable) is **restored automatically in End** (finish, interrupt or death). Tag behaviours get `start/update/end` and must undo in `end`; the runtime enforces it with an override stack, not discipline.

**Air slam + charge example**
```jsonc
// data/skills/charged_slam.json
{ "id": "charged_slam", "tags": ["slam"], "priority": 0,
  "states": [
    { "name": "charge", "duration": 3, "exitOn": ["release"], "steer": 0.2, "gravity": 0.1,
      "tags": { "charge": { "fill": 0.6, "min": 0.2 } } },          // writes `charge`; release < min cancels
    { "name": "fall", "duration": 2, "exitOn": ["landed"], "steer": 0.4,
      "tags": { "velocity": { "down": 30, "hold": true } } },
    { "name": "impact", "duration": 0.15, "steer": 0,
      "effects": [
        { "type": "shockwave", "radius": "2 + 2*charge", "damage": "20 + 30*charge", "knockback": 8 },
        { "type": "shake", "amount": 0.4 }, { "type": "hitstop", "time": 0.08 } ] } ] }
```

## 6. Effects (what gets spawned)
`type` = a code building block. Every effect has **stats** that mods understand:
`damage count spread size speed range duration chain pierce bounce knockback homing radius arc`
plus `tags` (extra tags), `at` (seconds into the state, default 0), look fields `vfx` (name), `color`, `time`/`amount` (hitstop/shake), `status`/`dps` (status), and children `onHit` / `onExpire` (lists of effects; `onHit` is how a swing gets hitstop/shake only when it connects).

An effect's final tags = its `type` + its `tags` + the skill's tags (or, if spawned by a proc: `proc` + the adaptation id). Example: Spore Shot's spore has `projectile spore proc spore_shot`.

**`hitstop`** freezes the attacker and victim only (per character), never global time.

Starter types: `swing`, `hitbox`, `projectile`, `shockwave`, `ring`, `lob`, `engulf`, `zone`, `area`, `status` (adds a timed tag to the target, optional `dps`), `damageSelf`, `shake`, `hitstop`, `vfx`, `sfx`.

**`projectile.pull`** drags the germ it hits up to `pull` metres toward the owner (never past touching; germs with `poise` are not pulled): the spear's harpoon. **`engulf`** `{ range, arc, below, heal }` swallows the nearest germ in front whose HP is at or below `below` x max HP (germs with `poise` can't be swallowed): it dies, the owner gets `heal` HP, `onHit` runs on it, and its `hit`/`kill` events carry the tag `engulf` so DNA rules can pay double. No germ weak enough = a whiff.

**Loadout:** `withLoadout(playerDef, weapon, special?)` (`src/game/loadout.ts`) fills the slots from a meta weapon: `primary` = combo + hold, `secondary` = `secondary` + `secondaryHold` (holdTime 0.25), `special` = the DNA-picked special, none = empty. Keys: LMB primary, RMB secondary, Q special, Space/Shift dash.

**`lob`** throws a shot along an arc to a point on the floor and does nothing on the way: `{ "type": "lob", "time": 1.1, "arc": 3.2, "range": 14, "size": 0.45, "color": "#b6ff3a", "vfx": "lob_trail", "impactSfx": "glob_splat", "onGround": [ ... ] }`. It is `time` s in the air and rises `arc` m above the straight line (so gravity = 8 x arc / time²). It lands on the enemy nearest the aim line within `range` (a 60-degree cone), else `range` x 0.75 ahead, never closer than 1.5 m. `onGround` effects spawn at the landing point, through the normal pipeline (tags, procs, mods): a `shockwave` blast and a `zone` puddle, as in `data/skills/lob_acid.json` (the lobber germ) and `data/adaptations/acid_grenade.json` (the same JSON as a proc on `finisher`). The renderer draws a circle on the landing spot that fills as the shot comes down (red when the owner is hostile); `vfx` is a particle recipe trailing the shot.

**`zone`** is a patch of floor that works on whoever stands in it for `duration` s: `{ "type": "zone", "radius": 2.2, "duration": 4, "dps": 6, "slow": 0.55, "targets": "all", "playerDamageMul": 0.4, "status": "acid", "vfx": "splash", "sfx": "puddle_sizzle", "color": "#b6ff3a" }`. Each tick it refreshes a short `status` (a tag, default `acid`) with the `dps` (damage over time in half-second ticks, kills count for the owner) and a `slow` (x walk speed; dashes are not slowed; stacking puddles slow once). `targets: "all"` hits everyone alive, the owner too; `playerDamageMul` scales the dps on the player's team. `vfx` is the particle recipe played where it opens, `sfx` loops (re-triggered every 2.4 s). The decal is drawn by `src/game/render/Hazards.ts`. The same `slow` works on a plain `status` effect.

**`sfx`** plays a sound preset: `{ "type": "sfx", "sfx": "hit", "pitch": 1.2, "volume": 0.8 }` (`pitch` and `volume` take numbers or expressions, e.g. `"1.15 - 0.45*charge"`). As an `onHit` child it sounds only when the strike lands; use `pitch` per hit to climb a combo.

**Sounds** live in `data/tuning/sfx.json`: no audio files, every sound is synthesized. A preset is a list of `layers` (`wave` sine/square/sawtooth/triangle/noise, `freq` Hz or `[from, to]` sweep, optional `filter`, `attack`/`decay` seconds, `gain`, `delay`), plus `gain`, `pitch`, `jitter` (random pitch, +-fraction), `cooldown` (min seconds between plays) and `chain` (`{step, window, max}`: repeats within `window` s climb `step` semitones each, used by DNA pickups). `maxVoices` caps simultaneous sounds (the oldest is cut). `events` maps game events (`kill hurt playerDeath pickup meterFull cardPick waveStart waveClear`) to presets, so remapping a sound is a JSON edit. A new sound = a new preset + an `sfx` effect (or an event entry). Unknown preset names fail at load. M mutes (remembered); the AudioContext starts on the first click or key.

**Hints** live in `data/tuning/hints.json`: `list` maps an id to `{on, text, life, color}`. `on: "resisted"` fires on the first player hit in a run that meets a `resist` multiplier below 1; the tip floats over that germ for `life` seconds and does not show again until the run restarts. A new tip is a JSON entry.

## 7. Adaptations = rules
```jsonc
{ "id": "spore_shot", "name": "Spore Shot", "desc": "Primary attacks may fire a spore.",
  "kind": "proc", "risk": "safe", "maxRank": 3,
  "rules": [ ... ] }
```
Four rule kinds:

**proc**: when event X happens and filters pass, maybe spawn Y.
`{ "proc": { "on": "cast", "match": ["primary"], "target": ["infected"], "chance": 0.3, "cooldown": 0, "every": 3,
             "spawn": { effect }, "at": "self|target|event", "dir": "aim|facing|event|nearestEnemy" } }`
`match` = source tags of the event, `target` = tags on the hit/killed character, `min` = event numbers (`"min": { "fallHeight": 1 }`).

**Scope:** every rule only sees things **owned by the character that has the adaptation** (its skills, its effects, its procs, its events). A germ's `projectile` is never touched by your Mitosis.

**mod**: change named stats on everything whose tags match. Applies to effects (when spawned), procs (`chance`, `cooldown`, matched by `proc` + their spawn tags), and characters (`match: ["player"]`, any stat).
`{ "mod": { "match": ["projectile"], "add": { "count": 1, "spread": 15 }, "mul": { "damage": 1.2 } } }`
Order: base, + all adds, × all muls. `chance` clamps to 1.

**rewrite**: change skills that match.
`{ "rewrite": { "match": ["primary", "melee"], "states": "first|last|all|<name>",
                "addTags": { "lunge": { "speed": 18 } }, "addEffects": [ ... ], "addSkillTags": ["lunging"] } }`

**bind**: put a skill on a slot. `{ "bind": { "slot": "primary", "airHold": "charged_slam" } }`

**Events** (each carries source tags, target, position, direction, depth): `cast hit kill finisher chargeFull jump land dash damaged eat proc stateStart`.

**Stacking:** picking again = rank + 1 (per-rank arrays / `rank` var). Proc spawns carry `depth`; procs don't fire at depth ≥ 2; chances × 0.5 per depth (`procScale`, tunable in `data/config.json`). Owned skills are rebuilt as a pure function `base defs + adaptations`, so removing one (debug toggle) is always clean.

### Looks ("you become what you eat")

An adaptation may carry `look`: one entry or a list. The cell grows that part while it is owned (`src/game/render/CellLook.ts`).

```json
"look": { "part": "spikes", "color": "#ff4", "count": [4, 7, 10], "size": 1, "at": "around", "grow": 0.5 }
```

- `part`: `spikes`, `bumps`, `halo`, `tail`, `orbs` or `glow`. `color` is `#rgb`/`#rrggbb`. All other fields are optional.
- `count`, `size`: a number or a per-rank array (length = `maxRank`, checked by the loader). A plain number grows by `grow` per extra rank (size by 0.4 x `grow`).
- `at`: `around`, `front`, `back`, `top` (spikes, bumps). Halo, tail, orbs and glow wrap or trail the body and ignore it.
- Two looks of the same part nest (second halo is wider) and start at different angles (seeded from the adaptation id).
- Rolled adaptations: `tuning/gen.json` payloads and boosts each carry a `look`; a trigger's `look.at` decides the side ("dash" -> back, "swing" -> front); `riskyLook` is added to risky rolls. A bigger roll makes a bigger part.
- A new look is a JSON entry. A new kind of part is one builder in `PARTS` plus its name in `LOOK_PARTS` (`schema.ts`).

## 8. The 8 adaptations
The real files are in `data/adaptations/` (Gale). None of them needs adaptation-specific code: Lunge = rewrite, Charged Slam = bind + mod, Spore Shot / Shockwave Rings / Infection = procs, Mitosis / Synapse = mods, Cytokine Storm = mod + proc with a `drawback` tag.

## 9. Building blocks this needs (the only code)
- **Tag behaviours:** `velocity`, `lunge`, `charge`, `invulnerable`, `channel`. (ivy: velocity/lunge/charge feel; rex: registry + restore)
- **Effects:** `swing`, `projectile` (count/spread/chain/pierce), `shockwave`, `ring`, `status`, `damageSelf`, `shake`, `hitstop`. (ivy: look + feel; rex: stats + mods + events)
- **AI brains:** `chaser` (params `attackRange`, `attackCooldown`, optional `hurlRange` / `hurlMinRange` / `hurlCooldown` for a secondary at range), `spitter` (ivy; vex for the roster). AI presses slots like a player.

## Bosses and encounters (vex)

`data/bosses/<id>.json` — a boss is a normal character (`input: { "ai": "boss", "boss": "<id>" }`, slots hold its attacks) plus this file:
```
{ "id", "character", "name",
  "phases": [ { "id", "hpBelow": 1, "enter"?: "dash", "speedMul": 1,
                "patterns": [ { "slot": "primary", "weight": 3, "minRange": 5, "maxRange": 18, "gap": 1.4 } ] } ] }
```
The `boss` brain waits 1 s at the start, then repeatedly: picks a pattern by `weight` among those whose `minRange..maxRange` holds the distance to the target, presses its `slot`, and rests `gap` s after the action ends (the player's punish window). With none in range it walks in (beyond 80% of its shortest reach) or backs off. A phase starts when HP falls below `hpBelow` (first phase = 1, thresholds fall); `enter` is a slot pressed once, which should have a high `priority` and the `invulnerable` tag so it cuts in as a roar; `speedMul` scales `moveSpeed`. Loader checks: character exists, every slot is on it, thresholds fall.
Events on the boss's `ch.events` for the HUD: `bossStart | bossHp | bossPhase | bossDead` `{ name, hp, max, phase }`.

`data/encounters/<incursion>.json`: `{ id, boss, threat, hpMulPerDifficulty, countMulPerDifficulty, rooms? }`. **No `rooms` = rolled** (GDD 0.5, `rollRoom` in src/game/encounter/roll.ts): each combat room picks `tuning/encounter.json` `families` (2) families that have a germ at this `threat` (germs of tier <= threat only), then fills every wave's budget (`base + perRoom x room + perWave x wave`) with germs by their `encounter { cost, weight, cap }`, opening each wave with one germ of each picked family. Waves per room grow from `waves[0]` to `waves[1]`; `maxAlive` caps a wave. The run passes the incursion's `threat` (and the rolled boss); the file's `threat` and `boss` are the fallback. A germ is in the pool when it has `family` (bacteria | virus | fungus | parasite) and `tier` (1-3) and is not tagged `boss`. Hand-authored rooms still work: `rooms: [ { waves: [ { delay, spawn: { "<germ id>": count } } ] } ]` (the last room repeats). `delay` = seconds after the previous wave is dead (after room start for the first). Difficulty d scales germ HP by 1 + hpMul x (d-1) and counts likewise (min 1). `EncounterRunner(def, waves | 'boss', { points, minDist, tell, difficulty, boss? })` turns waves into `telegraph` / `spawn` commands: call `update(dt, aliveCount, playerPos)` each tick; spawns happen `tell` s after their telegraph, at a room spawn point >= `minDist` from the player (else the farthest). `cleared` is true when every wave has spawned and died.

**Packs (GDD 0.7: a run is one generated level, no waves, no door locks).** `src/game/encounter/packs.ts`, tuning `data/tuning/packs.json` (`families` 2, `budget { base, perSection }`, `maxGerms`, `spread`, `gap`, `wakeRadius`, `minGerms`, `maxAlive` 25, `areaPerPack`, `maxPacks`). Pack count = `packCount(tune, level.packs, floorArea)`: the authored count or one pack per `areaPerPack` m² of floor, whichever is more, capped at `maxPacks` (a bigger arena holds more packs). A pack that would push live+telegraphing germs over `maxAlive` waits at its wake radius. Spawn API for the level generator, all pure data until the scene wires it:
1. `rollPacks(chars, tune, { threat, packs, sections?, difficulty?, def?, rng })` -> `PackSpec[]` `{ index, section, families, germs: string[], cost }`, in path order (`index` 0 = nearest the entrance). `packs` = `level.packs`, `threat` = the incursion's, `sections` (default 3) cuts the path into stretches: each section has its own 2 families (never the previous section's pair when the pool allows), pack budget = `base + perSection x section`, so the level builds toward the boss. Threat = count + tier (germ `encounter.cost`). Seed `rng` per visit: same seed, same level.
2. The generator picks a pack centre per spec (a chamber or corridor point of its section) and builds `PlacedPack { spec, at: {x,z}, germs? }`. `layoutPack(spec, at, tune, rng, ok?)` spreads the germs round `at` (`ok(x,z)` rejects non-floor points); `germs` overrides it if the generator wants hand-placed ones.
3. At runtime `new PackField(host, { tune, def, tell, difficulty })`, `field.add(placed)` once the level is built, `field.update(dt)` each tick, `field.end()` on exit. Germ brains hunt the nearest enemy at any distance, so a pack stays **dormant data** (nothing spawned) until the player is within `wakeRadius` of `at`; then each germ is telegraphed for `tell` s and appears. Chamber doors never lock. `remaining()` = alive + not-yet-woken germs, `planned` = all germs (loot split), `dormant` = packs not woken. `host` is the same `EncounterHost` as RoomEncounter.

**Roster (GDD 0.5):** tier 1 = coccus (swarm; brain `chaser`), toxin_bloater (pops; `chaser`), capsid (ranged; `spitter`), puffball (lob; `spitter`), fluke (heavy smash; `chaser`); tier 2 adds bacillus (line charge: `chaser` with `hurlMinRange`/`hurlRange`, secondary = `bacillus_charge`), phage (virus stabber: `chaser`, primary = `phage_stab` lane jab, secondary = `phage_pounce` leap along a locked lane; leaps use `dir: "facing"` so the lock holds) and replicator (virus summoner: `spitter` with `burstEvery: 3`, every 3rd action = `replicator_copy`, a 1.2 s swell that splits off 2 capsids, at most 4 alive). Bosses: colony_colossus (bacteria), capsid_prime (virus: fan / ring / lance, phase 2 `prime_replicate` calls capsids), spore_queen, gut_worm.

**Line charge** (`data/skills/bacillus_charge.json`, `colossus_ram.json`): `aim` state (face aim, glow + a floor lane: `{ "type": "vfx", "vfx": "telegraph", "radius": <length>, "width": <w> }`), `locked` state (face lock: the lane stops following, this is the dodge window), `charge` (`velocity { forward, dir: "facing", hold }` plus a `hitbox`, `exitOn: ["hitTarget"]`), `recover` (the punish window).

**Telegraph shapes** (FX_SYSTEM.md: one shape language, one effect). Every germ and boss attack warns with `{ "type": "vfx", "vfx": "telegraph", "duration": <windup>, "shape": ..., "color": ... }` and nothing else (no per-attack warning effects; the look is `data/tuning/telegraph.json`, the drawing is `src/game/render/Telegraph.ts`). `shape` is one of `arc` (`radius`, `arc` degrees), `circle` (`radius`), `ring` (`inner`, `outer`: a danger band that fills outward, e.g. a boss's ring wave) or `rect` (`length`, `width`: a lane). The size is the attack's real hit area. Lob landing spots and room spawn marks use the same `TelegraphMark`. Lobs take `size` (the blob's radius) and `wobble` / `wobbleHz` (its jelly squash).

**`summon`** calls adds: `{ "type": "summon", "who": "coccus", "count": 7, "radius": 8, "cap": 14 }` puts `count` germs in a ring `radius` m round the owner (never within 2.5 m of an enemy), at most `cap` of the owner's adds alive; they die with the owner. The host sets `combat.summoner(who, x, z)` (RunSim does). Used by `colossus_burst`, the colony colossus's phase-2 `enter`.

## 10. Code API (TypeScript, for ivy + kai)
```ts
// content
loadContent(files: Record<string, unknown>): { content: Content; errors: ContentError[] }
interface ContentError { file: string; path: string; message: string }  // "states[1].duration: must be > 0"
content.reload(files)        // validates; on error keeps the old content and returns errors
content.onChange(cb)         // characters rebuild skills at the next action boundary

// runtime
class Character { tags: TagSet; events: Emitter; add(c: Component); get<T>(cls: Ctor<T>): T; update(dt) }
abstract class Component { onAdded(ch); update(dt); onRemoved() }   // updated in add order
ch.override(target, { field: value }): handle   // popped automatically in action End
// ivy's components (plain fields, read every tick, set only via override):
//   MoverComponent { steer: number; face: 'aim'|'move'|'lock' }
//   RigidbodyComponent { position; velocity; gravityScale: number; collide: boolean; grounded }
//   emits ch.events 'landed' | 'hitWall'  (used by state exitOn)
// InputComponent { axis('move'|'aim'): Vec2; down/held/up(button) }  button: jump|dash|primary|secondary|special
// Fixed 60 Hz tick: input → ActionController → Mover → Rigidbody integrate → collide/events
ActionController: tryStart(action): boolean; current; forceEnd(reason)
interface Action { priority; interruptible; start(); update(dt); end(reason: "finished"|"interrupted"|"death") }
registerTag(name, { schema, start, update, end })
registerEffect(type, { schema, stats, spawn(ctx, stats) })
bus.on(type | "*", cb); bus.emit(event)

// wiring a character (order matters: input -> slots -> actions)
const ad = new Adaptations({ store, def, registry, world });          // world: WorldQueries (position/aim/facing/nearestEnemy), ivy
ch.add(input); ch.add(ad);
ch.add(new SlotController({ input, source: ad, registry, spawn: ad.spawn }));
ch.add(new ActionController());
ad.grant('mitosis') // rank+1 (capped at maxRank), ad.revoke(id), ad.owned(), ad.rankOf(id), ad.stat('moveSpeed', 8)
// ad.skill(id) / ad.slot(name) = base + rewrites/binds, rebuilt on grant/revoke/hot reload; running actions keep their def.
// Reactions: `Reactions` component (after ActionController) maps character.reactions to skills. damaged -> normal priority rules (no stagger on the killing blow); death -> forced, adds tag `dead` (slots stop casting), emits `despawn` when the skill ends.

// effect types (ivy): registerEffect('projectile', { defaults: { count: 1, chain: 0 }, spawn(ctx, def) {...} })
//   defaults = stat values when the data omits them, so mods can add to them. Mods only touch stats an effect has (or defaults).
//   ctx.tags (final tags), ctx.depth, ctx.origin {pos, dir, target} (set for proc spawns; else use the owner's position/aim),
//   ctx.emit('hit', { target, pos }) -> owner's bus with the effect's tags + depth (this is what procs listen to),
//   ctx.spawn(childDef) for onHit/onExpire children (goes through mods too).
// events on ch.events: cast (skill, tags), finisher, landed{fallHeight} (-> land), hit/kill{target,pos,dir}, damaged, eat, chargeFull.
//   jump/dash/land/proc are derived by Adaptations. Always pass the effect's tags (ctx.emit does).

// debug panel (kai)
character.debug(): { action, state, stateTime, tags, adaptations: {id, rank}[] }
adapt.grant(ch, id) / adapt.revoke(ch, id) / adapt.list()
```

## Decisions (Gale, 17 Dec)
1. Tap fires on press; hold interrupts the press's own action. Charged Slam = primary held in the air.
2. Tag data and effects live on the **state**, not the skill (one skill can have two `velocity` phases).
3. Adaptations only touch what their owner owns (Mitosis never splits spitter blobs).

## GLB bodies (`character.model.glb`)

```json
"model": { "shape": "spiky", "color": "#b65cff", "radius": 0.6, "glb": { "file": "models/spitter.glb", "scale": 1, "yaw": 0, "offset": [0, 0, 0] }, "parts": [ ... ] }
```
- `file` is under `public/` (served at the site base). Meshopt + webp GLBs from pix's pipeline load as-is. All GLBs load before the first spawn; a file that fails to load is logged and the character keeps its procedural `body` + `parts` (so keep those as the fallback).
- Fit: the longest side of the GLB spans the body diameter (2 x `radius`), centred on the body. Then `scale` (multiplier), `yaw` (degrees about y; a GLB is expected to face +Z, and `yaw: -90` turns one that faces +X, which is what Tripo's germs do: put the model next to a +Z arrow to check), `offset` (in radii: right, up, forward). Optional `tint` (a colour multiplied into every material: one GLB reused for another germ), `opacity` (< 1 = translucent membrane) and `roughness`. Metalness is forced to 0.
- A GLB body has no procedural parts. Squash, lean, hurt, hit-flash (emissive + bodyTint on the textured material), death inflate, kill splat/gibs (use `model.color`) and CellLook adaptation parts work on it unchanged. Each actor gets its own materials; geometry is shared.
**Particles** live in `data/tuning/particles.json`: an `atlas` (image under `public/`, `grid`, the cell `cells` names row-major from the top-left) and `recipes`, each a list of `layers`. A layer is one burst of soft additive sprites: `frame` (cell name, or a list to pick from), `count`, `life`, `size`/`sizeEnd` (metres), `speed` + `spread` (degrees around the hit direction; omit for all round), `lift`, `gravity`, `drag`, `rot`/`spin` (degrees), `stretch` (elongate along motion), `flat` (lies on the floor, for rings and splats), `radius`/`height` (where it starts), `delay`, and `color`/`alpha` stops over life (`"$"` = the colour the caller passes: germ body colour, adaptation colour). Any number can be a `[min, max]` pair. `capacity` caps live sprites; `lowfxCount` is the share of every count kept on `?lowfx`. A new look = a new recipe; the game asks for it by name (`hit hit_big hurt kill shockwave pop dash dash_trail dust pickup adapt charge_full`).

## Character look (`character.model.look`, `model.glb.material`)
One shared shader look for the player, germs and bosses, GLB or procedural (`src/game/render/GlbMaterial.ts`). Every key is optional and falls back to a default (soft wrap light, a warm floor bounce, a subtle rim, a little gloss); colours default to the body's `model.color`. `glb.material` overrides `model.look` for a GLB body.
```
"look": { "wrap": 0.35, "wet": 0.25, "sheen": 0,
  "bounce": { "color": "#ffb27a", "strength": 0.22 },
  "rim": { "color": "#...", "power": 2.6, "strength": 0.45 },
  "translucency": { "color": "#...", "strength": 0.3, "power": 1.6 },
  "core": { "color": "#...", "strength": 0.5, "sharpness": 2.5, "hz": 0.55, "depth": 0.45 } }
```
- `wrap` 0..1 softens the light terminator (shadows keep colour). `wet` is a view-space glint that doesn't depend on the key light. `bounce` lights the undersides like the floor does. `rim` is the fresnel glow (strength 0 = none; keep it low in packs). `translucency` is fake subsurface at the thin edges. `core` is a pulsing glow seen through the body (not used on the player: the locked look has no core).
- Fx flashes work on top (emissive, `userData.rimScale`). Death dissolve: `setDissolve(root, 0..1, edgeColor?)` from `GlbMaterial.ts` cuts the body with noise and a hot edge.
