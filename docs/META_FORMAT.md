# Town / economy data (`data/meta/`)

Owner: rex. Code: `src/meta/` (import from `src/meta`). Validated on load like core content (`file › path: why`, unknown fields are errors, `id` = file name). Combat data (characters, skills, adaptations) stays in `data/` and is described in `DATA_FORMAT.md`.

```
data/meta/config.json                 keepOnDeath, startResources, startUnlocks, startLoadout
data/meta/resources/<id>.json         { id, name, rarity: common|uncommon|scarce, color }
data/meta/buildings/<id>.json         { id, name, text?, levels: [ {cost, unlocks[], produces?, text?} ] }
data/meta/incursions/<id>.json        { id, name, biome, rooms, threat, features[], bosses[], firstBoss?, loot{res:[min,max]}, bossLoot{res:n}, requires?, text? }
data/meta/bosses/<id>.json           { id, blueprint | blueprintTier, requires? }   (the fight itself: data/bosses/<id>.json)
data/meta/weapons/<id>.json           { id, name, combo[skill ids], hold?, secondary, secondaryHold?, starter?, craft?{building, level} }
data/meta/armor/<id>.json             { id, name, tier, damageTaken (x multiplier, 0.85 = -15%), thorns?, text? }
data/meta/upgrades/<id>.json          { id, name, requires "building:level", stat, perLevel, levels:[{cost}] }
data/meta/blueprints/<id>.json        { id, name, tier 1-3, adaptation | special, cost, requires "adaptation_lab:N", starter?, text? }
data/meta/medicines/<id>.json         { id, name, duration (s), rules[core Mod rules], color?, text? }
```

GDD 0.2 buildings: `tree`, `armory`, `marrow_gym`, `adaptation_lab`, `medicine_lab` (Bone Forge, Gene Lab and Mitochondrion are gone).

- **Buildings:** `levels[0]` is the ruin (free). `levels[i].cost` is the price to reach level i. A level can `unlock` tokens `kind:id` (kinds: `weapon armor medicine incursion`), add `boosts` (`{ "medicineDuration": 0.5 }`, read with `town.boost(name)`; not cumulative) and `produces` resources after every run (no building uses it now).
- **Requirements** read `"building:level"` and mean "at that level or higher".
- **Incursions** are open when `requires` is met and, if a building level lists `incursion:<id>`, that level is reached. `loot` is the per-run budget (spread over germs/nodes with `spreadLoot`); `bossLoot` is added on a win only.
- **Weapons:** `starter: true` or a building level lists `weapon:<id>`. `craft` is cross-checked against that list. **The weapon owns its secondary** (`secondary` = RMB tap, `secondaryHold` = charged): Sword = Heavy Slam, Spear = Harpoon, Bow = Volley. There is no secondary/special slot in the loadout; it is `{ weapon, armor? }`.
- **Armor:** one slot, unlocked by a building level (`armor:<id>`). The game applies `damageTaken` (multiplier) and `thorns` (damage back to attackers).
- **Blueprints (Adaptation Lab):** an adaptation (or, with `special`, a Q-slot skill) you don't own yet. `starter: true` = in the DNA pool from the start (about 6). Others are **found** in runs (the defeated boss's `blueprint` on a win, `RunReport.blueprints` from elites/nodes, `town.rollBlueprint()` picks one) and then **built** at home for `cost` once the lab is at `requires`. Found blueprints survive death. `town.adaptationPool()` is what a run's DNA offer may draw from; `town.specialPool()` is the specials a DNA pick may put in Q.
- **Medicines (Medicine Lab):** a timed buff = core Mod `rules` + `duration`. A medicine is researched when a Medicine Lab level lists `medicine:<id>`; `town.researchedMedicines()` is what can drop in runs, `town.medicineDuration(id)` is the duration with the lab's boost. Carrying one and pressing R is run state, not save state. The rules use stats the game must know: `damage` (tags `primary`/`secondary`), `moveSpeed`, and **`attackSpeed`, `damageTaken`, which core does not have yet** (ivy).
- **Upgrades** (Marrow Gym): `levels.length` is the max; `stat` is one of `maxHp damage dashCharges dnaGain`; `Town.bonuses()` sums `perLevel x level` per stat (maxHp +60, damage +0.3 means +30%). The game applies the numbers.
- **Bosses (GDD 5.1):** `incursion.bosses` is the pool. One boss is rolled per visit from the pool entries whose `data/meta/bosses/<id>.json` `requires` is met (none = from the start). `town.bossFor(incursion)` rolls on the first ask (the card shows it) and keeps it in the save (`nextBoss`) until `finishRun` settles the run, so reopening the card never rerolls. A first visit (`visits[incursion] == 0`) gets `incursion.firstBoss` if set. The run reads the same `bossFor`. The blueprint belongs to the boss, not the body part: a win drops `bossMeta.blueprint`, or with `blueprintTier: n` one unfound blueprint of tier n (rolled); with none left in tier n it drops one tier lower, and when no tier has one it drops +1 stem_crystal with the boss loot. `finishRun` takes `report.boss`, else the rolled one.
- **Cross-checks on load:** unknown resources/buildings/weapons/incursions, level 0 not free, requirement past a building's max level, unobtainable weapons, start loadout not unlocked. Pass `skillIds` / `characterIds` from core content to also check weapon skills and incursion germs/bosses.

## API (`src/meta`)
```ts
const { meta, errors } = loadMeta(metaFiles, { skillIds, characterIds });   // metaFiles from src/meta/dataFiles.ts
const { town, status } = new SaveStore(localStorage).load(meta);            // 'fresh' | 'loaded' | 'reset'; autosaves on every change
town.resource('oxygen'); town.canAfford(cost); town.missing(cost);
town.buildingLevel(id); town.nextBuildingLevel(id)  // {cost, unlocks, text} | null  (for the panel)
town.upgradeBuilding(id)  // {ok:true} | {ok:false, reason:'cantAfford'|'maxed'|'unknown', missing?}
town.buyUpgrade(id)       // same, plus reason 'locked'
town.openIncursions(); town.unlockedIds('weapon'|'armor'|'medicine'|'incursion'); town.equip('weapon'|'armor', id|null); town.loadout
town.weapon()             // WeaponDef of the equipped weapon: combo, hold, secondary, secondaryHold
town.armor()              // ArmorDef | undefined
town.bonuses()            // {maxHp, damage, dashCharges, dnaGain, moveSpeed}
town.blueprintList()      // [{def, status:'found'|'built', locked}] for the lab panel (hidden ones are not listed)
town.buildBlueprint(id)   // same results as buyUpgrade, plus reason 'notFound'; town.findBlueprint(id); town.rollBlueprint(rng)
town.adaptationPool(); town.specialPool()
town.researchedMedicines(); town.medicineDuration(id); town.medicine(id); town.boost(name)
rollRunLoot(meta, 'lungs'); spreadLoot(budget, nGerms)
town.finishRun({ incursion, won, loot, blueprints? })  // win keeps all + bossLoot + bossBlueprints, death keeps keepOnDeath (floored) and every blueprint found -> RunReward {kept, boss, produced, blueprints, total}
town.onChange(fn); town.flag('introSeen'); town.setFlag('introSeen')
town.debugGive(n); town.debugUnlockAll(); town.debugReset()             // kai's panel
```
Saves live in `localStorage['adapt-or-die/save']`, versioned (`SAVE_VERSION` = 2; v1 saves migrate), sanitised against current data on load (removed ids dropped, levels clamped, locked loadout reset). A corrupt save is kept under `…save.bad` and a fresh town starts.

## Numbers are placeholders for Gale
Costs, loot ranges and boss drops are a first pass. `src/meta/meta.test.ts` pins Gale's pacing targets (greedy player, every 2nd run a death, mid rolls): run 1 buys the Armory win or die; all five L1s within 5 runs; first L2 on run 6-8; no Stem Crystal on any L1. Re-run `npm test` after changing numbers.

## DNA offer

`rollDnaOffer(town, { owned, maxRank, special?, count?, rng? })` (src/meta/dna.ts) returns up to 3 `DnaChoice { kind, id, rank, upgrade }`. Adaptations come from `town.adaptationPool()` (owned ones as rank-ups, maxed ones left out); about one offer in three swaps a slot for a special from `town.specialPool()` (never the one already in Q). The scene applies a pick with `adaptations.grant(id)` or, for a special, `withLoadout(def, weapon, id)`. `maxRank` is `id => content.adaptations.get(id)!.maxRank`.
