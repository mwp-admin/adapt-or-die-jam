import { describe, expect, it } from 'vitest';
import { readDataDir } from '../core/content/readDataDir';
import { formatMetaError, loadMeta, type MetaContent } from './loader';
import { SAVE_KEY, SaveStore, readSave, type KeyValueStorage } from './save';
import { Town, rollRunLoot, spreadLoot } from './town';

const files = () => readDataDir('data/meta');
const load = (f: Record<string, unknown> = files()): MetaContent => {
  const { meta, errors } = loadMeta(f);
  expect(errors.map(formatMetaError)).toEqual([]);
  return meta!;
};
const errorsOf = (mutate: (f: Record<string, any>) => void) => {
  const f = files() as Record<string, any>;
  mutate(f);
  return loadMeta(f).errors.map(formatMetaError);
};
const mem = (): KeyValueStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};
/** deterministic rng: always the midpoint */
const mid = () => 0.5;

describe('meta data', () => {
  it('real data loads clean and the core characters it names exist', async () => {
    const meta = load();
    expect(meta.resources.size).toBe(5);
    expect(meta.buildings.size).toBe(5);
    expect(meta.incursions.size).toBe(3);
    const { loadContent } = await import('../core/content/loader');
    const content = loadContent(readDataDir('src/core/fixtures')).content!;
    // germs of the prototype set exist in core; bosses are ivy's and not yet in the repo
    const germs = new Set(content.characters.keys());
    for (const inc of meta.incursions.values()) for (const e of inc.enemies) expect(germs.has(e), `${inc.id}: ${e}`).toBe(true);
  });

  it('rejects typos, unknown refs and unreachable content with file › path: why', () => {
    expect(errorsOf((f) => (f['buildings/tree.json'].levels[1].cost.oxigen = 5))).toContain('data/meta/buildings/tree.json › levels.1.cost: unknown resource "oxigen"');
    expect(errorsOf((f) => (f['incursions/lungs.json'].colour = 'x'))[0]).toMatch(/incursions\/lungs.json/);
    expect(errorsOf((f) => (f['incursions/lungs.json'].requires = 'tree:9'))).toContain('data/meta/incursions/lungs.json › requires: tree only has levels 0-3');
    expect(errorsOf((f) => (f['incursions/gut.json'].id = 'other'))).toContain('data/meta/incursions/gut.json › id: must equal the file name "gut" (got "other")');
    expect(errorsOf((f) => (f['buildings/bone_forge.json'].levels[0].cost = { iron: 1 }))[0]).toMatch(/level 0 is the ruin/);
    expect(errorsOf((f) => (f['weapons/spear.json'].craft.level = 2))[0]).toMatch(/does not list "weapon:spear"/);
    expect(errorsOf((f) => delete f['config.json'])).toContain('data/meta/config.json: missing');
    expect(errorsOf((f) => (f['buildings/bone_forge.json'].levels[1].unlocks = []))[0]).toMatch(/weapon:spear|unobtainable/);
  });

  it('checks skill and character ids when core content is supplied', () => {
    const { errors } = loadMeta(files(), { skillIds: ['sword_1'], characterIds: ['chaser'] });
    const text = errors.map(formatMetaError).join('\n');
    expect(text).toMatch(/unknown skill "sword_2"/);
    expect(text).toMatch(/unknown character "brute"/);
  });
});

describe('town economy', () => {
  it('fresh town: ruins, empty stash, sword, only Lungs open', () => {
    const t = new Town(load());
    expect(t.state.resources).toEqual({});
    expect(t.buildingLevel('bone_forge')).toBe(0);
    expect(t.unlockedIds('weapon')).toEqual(['sword']);
    expect(t.openIncursions()).toEqual(['lungs']);
    expect(t.loadout.weapon).toBe('sword');
  });

  it('upgradeBuilding spends the cost, reports what is missing, and stops at max', () => {
    const t = new Town(load());
    expect(t.upgradeBuilding('bone_forge')).toEqual({ ok: false, reason: 'cantAfford', missing: { oxygen: 10, iron: 3 } });
    t.add({ oxygen: 12, iron: 3 });
    expect(t.upgradeBuilding('bone_forge')).toEqual({ ok: true });
    expect(t.state.resources).toEqual({ oxygen: 2, iron: 0 });
    expect(t.unlockedIds('weapon').sort()).toEqual(['spear', 'sword']);
    t.debugGive(1000);
    t.upgradeBuilding('bone_forge');
    t.upgradeBuilding('bone_forge');
    expect(t.upgradeBuilding('bone_forge')).toEqual({ ok: false, reason: 'maxed' });
    expect(t.upgradeBuilding('nope')).toEqual({ ok: false, reason: 'unknown' });
    expect(t.nextBuildingLevel('bone_forge')).toBeNull();
  });

  it('a failed purchase changes nothing and emits nothing', () => {
    const t = new Town(load());
    let n = 0;
    t.onChange(() => n++);
    t.upgradeBuilding('tree');
    expect(n).toBe(0);
    expect(t.state.resources).toEqual({});
  });

  it('tree levels open incursions', () => {
    const t = new Town(load());
    t.debugGive(100);
    t.upgradeBuilding('tree');
    expect(t.openIncursions()).toEqual(['lungs', 'gut']);
    t.upgradeBuilding('tree');
    expect(t.openIncursions()).toEqual(['lungs', 'gut', 'marrow']);
  });

  it('upgrades need their Gym level, stack, and sum into bonuses', () => {
    const t = new Town(load());
    t.debugGive(500);
    expect(t.buyUpgrade('membrane')).toEqual({ ok: false, reason: 'locked' });
    t.upgradeBuilding('marrow_gym');
    expect(t.buyUpgrade('membrane').ok).toBe(true);
    expect(t.buyUpgrade('membrane').ok).toBe(true);
    expect(t.buyUpgrade('enzymes').ok).toBe(true);
    expect(t.buyUpgrade('cilia')).toEqual({ ok: false, reason: 'locked' });
    expect(t.bonuses()).toEqual({ maxHp: 40, damage: 0.1, dashCharges: 0, dnaGain: 0 });
    t.buyUpgrade('membrane');
    expect(t.buyUpgrade('membrane')).toEqual({ ok: false, reason: 'maxed' });
  });

  it('equip only unlocked things', () => {
    const t = new Town(load());
    expect(t.equip('weapon', 'spear')).toBe(false);
    expect(t.equip('secondary', 'heavy_slam')).toBe(false);
    t.debugGive(100);
    t.upgradeBuilding('bone_forge');
    t.upgradeBuilding('gene_lab');
    expect(t.equip('weapon', 'spear')).toBe(true);
    expect(t.equip('secondary', 'heavy_slam')).toBe(true);
    expect(t.equip('special', 'engulf')).toBe(false); // gene lab L2
    expect(t.equip('secondary', null)).toBe(true);
    expect(t.loadout.secondary).toBeUndefined();
    expect(t.equip('weapon', null)).toBe(false); // always a weapon
  });

  it('finishRun: win keeps all + boss loot, death keeps half (floored); production pays either way', () => {
    const win = new Town(load());
    expect(win.finishRun({ incursion: 'lungs', won: true, loot: { oxygen: 7, iron: 1 } }).total).toEqual({ oxygen: 11, iron: 3, stem_crystal: 1 });
    expect(win.state.wins).toEqual({ lungs: 1 });
    const dead = new Town(load());
    dead.state.buildings.mitochondrion = 1;
    const r = dead.finishRun({ incursion: 'lungs', won: false, loot: { oxygen: 7, iron: 1 } });
    expect(r.kept).toEqual({ oxygen: 3 }); // iron 0.5 -> 0, dropped
    expect(r.boss).toEqual({});
    expect(r.produced).toEqual({ oxygen: 2, glucose: 2 });
    expect(dead.state.resources).toEqual({ oxygen: 5, glucose: 2 });
    expect(dead.state.runs).toBe(1);
    expect(dead.state.wins).toEqual({});
    expect(() => dead.finishRun({ incursion: 'x', won: true, loot: {} })).toThrow(/unknown incursion/);
  });

  it('rollRunLoot stays inside the table; spreadLoot keeps the exact total', () => {
    const meta = load();
    for (let i = 0; i < 50; i++) {
      const l = rollRunLoot(meta, 'lungs');
      expect(l.oxygen).toBeGreaterThanOrEqual(6);
      expect(l.oxygen).toBeLessThanOrEqual(10);
      expect(l.iron ?? 0).toBeLessThanOrEqual(3);
    }
    expect(rollRunLoot(meta, 'marrow', () => 0).stem_crystal).toBeUndefined();
    expect(rollRunLoot(meta, 'marrow', () => 0.999).stem_crystal).toBe(1);
    const drops = spreadLoot({ oxygen: 9, iron: 2 }, 4);
    expect(drops).toHaveLength(4);
    const sum: Record<string, number> = {};
    for (const d of drops) for (const [r, n] of Object.entries(d)) sum[r] = (sum[r] ?? 0) + n;
    expect(sum).toEqual({ oxygen: 9, iron: 2 });
    expect(spreadLoot({ oxygen: 3 }, 0)).toEqual([]);
  });

  it('M1 loop: first Lungs win affords the Forge, then spear is equipped', () => {
    const meta = load();
    const t = new Town(meta);
    t.finishRun({ incursion: 'lungs', won: true, loot: rollRunLoot(meta, 'lungs', mid) });
    expect(t.upgradeBuilding('bone_forge')).toEqual({ ok: true });
    expect(t.equip('weapon', 'spear')).toBe(true);
  });

  it('pacing: a player who farms the incursion that pays what the next building lacks has every L1 within 12 runs', () => {
    const meta = load();
    const t = new Town(meta);
    let runs = 0;
    const order = ['bone_forge', 'tree', 'gene_lab', 'mitochondrion', 'marrow_gym'];
    const next = () => order.find((b) => t.buildingLevel(b) === 0);
    while (next() && runs < 30) {
      const lack = Object.keys(t.missing(t.nextBuildingLevel(next()!)!.cost));
      // "choose your fight": the open incursion whose loot table covers the most missing resources
      const score = (id: string) => lack.filter((r) => r in meta.incursions.get(id)!.loot).length;
      const inc = t.openIncursions().sort((a, b) => score(b) - score(a))[0]!;
      t.finishRun({ incursion: inc, won: true, loot: rollRunLoot(meta, inc, mid) });
      runs++;
      for (const b of order) if (t.buildingLevel(b) === 0) t.upgradeBuilding(b);
    }
    expect(next()).toBeUndefined();
    expect(runs).toBeLessThanOrEqual(12);
  });
});

describe('save', () => {
  it('fresh -> autosaves on change -> loads back identical', () => {
    const meta = load();
    const s = mem();
    const a = new SaveStore(s).load(meta);
    expect(a.status).toBe('fresh');
    a.town.add({ oxygen: 12, iron: 3 });
    a.town.upgradeBuilding('bone_forge');
    a.town.equip('weapon', 'spear');
    a.town.setFlag('introSeen');
    const b = new SaveStore(s).load(meta);
    expect(b.status).toBe('loaded');
    expect(b.town.state).toEqual(a.town.state);
    expect(b.town.flag('introSeen')).toBe(true);
  });

  it('corrupt, wrong-shape and future-version saves reset to fresh and keep the bad text', () => {
    const meta = load();
    for (const bad of ['{not json', '[]', JSON.stringify({ version: 1, resources: 'x' }), JSON.stringify({ ...Town.freshState(meta), version: 99 })]) {
      const s = mem();
      s.setItem(SAVE_KEY, bad);
      const r = new SaveStore(s).load(meta);
      expect(r.status).toBe('reset');
      expect(r.town.state).toEqual(Town.freshState(meta));
      expect(s.getItem(`${SAVE_KEY}.bad`)).toBe(bad);
    }
  });

  it('sanitises against changed data: unknown ids dropped, levels clamped, locked loadout falls back', () => {
    const meta = load();
    const st = Town.freshState(meta);
    st.resources = { oxygen: 5, unobtainium: 9 };
    st.buildings = { tree: 99, ghost_hut: 2 };
    st.wins = { lungs: 1, atlantis: 3 };
    st.loadout = { weapon: 'spear', secondary: 'heavy_slam' }; // nothing built, so not unlocked
    const out = readSave(meta, JSON.stringify(st))!;
    expect(out.resources).toEqual({ oxygen: 5 });
    expect(out.buildings.tree).toBe(3);
    expect(out.buildings.ghost_hut).toBeUndefined();
    expect(out.wins).toEqual({ lungs: 1 });
    expect(out.loadout).toEqual({ weapon: 'sword' });
  });

  it('a throwing storage never breaks the game', () => {
    const meta = load();
    const boom: KeyValueStorage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('quota'); }, removeItem: () => { throw new Error('x'); } };
    const store = new SaveStore(boom);
    const { town, status } = store.load(meta);
    expect(status).toBe('fresh');
    expect(() => { town.add({ oxygen: 1 }); store.clear(); }).not.toThrow();
  });

  it('debugReset wipes and the wipe is saved', () => {
    const meta = load();
    const s = mem();
    const { town } = new SaveStore(s).load(meta);
    town.debugGive();
    town.debugUnlockAll();
    expect(town.buildingLevel('tree')).toBe(3);
    town.debugReset();
    expect(JSON.parse(s.getItem(SAVE_KEY)!)).toEqual(Town.freshState(meta));
  });
});
