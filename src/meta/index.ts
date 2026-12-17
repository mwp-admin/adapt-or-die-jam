// Public API of the town/economy layer. Import from 'src/meta'.
export { loadMeta, formatMetaError, type MetaContent, type MetaError, type MetaLoadOptions } from './loader';
export { Town, rollRunLoot, spreadLoot, type BlueprintStatus, type BuyResult, type Bonuses, type Loadout, type RunReport, type RunReward, type Rng } from './town';
export { SaveStore, readSave, SAVE_KEY, type KeyValueStorage, type LoadStatus } from './save';
export type { ArmorDef, BlueprintDef, BossMetaDef, MedicineDef, BuildingDef, CostDef, IncursionDef, MetaConfigDef, ResourceDef, SaveDataT, UnlockKind, UpgradeDef, WeaponDef, BonusStat } from './schema';
export { UNLOCK_KINDS, BONUS_STATS } from './schema';
export { rollDnaOffer, type DnaChoice, type DnaOfferInput } from './dna';
export { getTown, getMeta, skillName, skillInfo, prettifyId } from './session';
