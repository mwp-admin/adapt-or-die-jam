# Town / economy data (`data/meta/`)

Owner: rex. Code: `src/meta/` (import from `src/meta`). Validated on load like core content (`file › path: why`, unknown fields are errors, `id` = file name). Combat data (characters, skills, adaptations) stays in `data/` and is described in `DATA_FORMAT.md`.

```
data/meta/config.json                 keepOnDeath, startResources, startUnlocks, startLoadout
data/meta/resources/<id>.json         { id, name, rarity: common|uncommon|scarce, color }
data/meta/buildings/<id>.json         { id, name, text?, levels: [ {cost, unlocks[], produces?, text?} ] }
data/meta/incursions/<id>.json        { id, name, biome, rooms, enemies[], boss, loot{res:[min,max]}, bossLoot{res:n}, difficulty, requires?, text? }
data/meta/weapons/<id>.json           { id, name, combo[skill ids], hold?, starter?, craft?{building, level} }
data/meta/upgrades/<id>.json          { id, name, requires "building:level", stat, perLevel, levels:[{cost}] }
```

- **Buildings:** `levels[0]` is the ruin (free). `levels[i].cost` is the price to reach level i. A level can `unlock` tokens `kind:id` (kinds: `weapon secondary special adaptation incursion`) and, for Mitochondrion, `produces` resources after every run (not cumulative: the current level's output).
- **Requirements** read `"building:level"` and mean "at that level or higher".
- **Incursions** are open when `requires` is met and, if a building level lists `incursion:<id>`, that level is reached. `loot` is the per-run budget (spread over germs/nodes with `spreadLoot`); `bossLoot` is added on a win only.
- **Weapons:** `starter: true` or a building level lists `weapon:<id>`. `craft` is cross-checked against that list.
- **Upgrades** (Marrow Gym): `levels.length` is the max; `stat` is one of `maxHp damage dashCharges dnaGain`; `Town.bonuses()` sums `perLevel x level` per stat (maxHp +60, damage +0.3 means +30%). The game applies the numbers.
- **Cross-checks on load:** unknown resources/buildings/weapons/incursions, level 0 not free, requirement past a building's max level, unobtainable weapons, start loadout not unlocked. Pass `skillIds` / `characterIds` from core content to also check weapon skills and incursion germs/bosses.

## API (`src/meta`)
```ts
const { meta, errors } = loadMeta(metaFiles, { skillIds, characterIds });   // metaFiles from src/meta/dataFiles.ts
const { town, status } = new SaveStore(localStorage).load(meta);            // 'fresh' | 'loaded' | 'reset'; autosaves on every change
town.resource('oxygen'); town.canAfford(cost); town.missing(cost);
town.buildingLevel(id); town.nextBuildingLevel(id)  // {cost, unlocks, text} | null  (for the panel)
town.upgradeBuilding(id)  // {ok:true} | {ok:false, reason:'cantAfford'|'maxed'|'unknown', missing?}
town.buyUpgrade(id)       // same, plus reason 'locked'
town.openIncursions(); town.unlockedIds('weapon'|'secondary'|'special'); town.equip(slot, id|null); town.loadout
town.bonuses()            // {maxHp, damage, dashCharges, dnaGain}
rollRunLoot(meta, 'lungs'); spreadLoot(budget, nGerms)
town.finishRun({ incursion, won, loot })  // win keeps all + bossLoot, death keeps keepOnDeath (floored); Mitochondrion pays either way -> RunReward
town.onChange(fn); town.flag('introSeen'); town.setFlag('introSeen')
town.debugGive(n); town.debugUnlockAll(); town.debugReset()             // kai's panel
```
Saves live in `localStorage['adapt-or-die/save']`, versioned (`SAVE_VERSION`), sanitised against current data on load (removed ids dropped, levels clamped, locked loadout reset). A corrupt save is kept under `…save.bad` and a fresh town starts.

## Numbers are placeholders for Gale
Costs, loot ranges and boss drops are a first pass. `src/meta/meta.test.ts` pins Gale's pacing targets (greedy player, every 2nd run a death, mid rolls): run 1 buys the Forge win or die; all five L1s within 5 runs; first L2 on run 6-8; no Stem Crystal on any L1. Re-run `npm test` after changing numbers.
