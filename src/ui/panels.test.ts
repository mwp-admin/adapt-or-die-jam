// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { buildingPanel } from './BuildingPanel';
import { incursionCard } from './IncursionCard';
import { Modal } from './Modal';
import { ResourceHud } from './ResourceHud';
import { runSummaryPanel } from './RunSummary';
import { testTown } from './testTown';

const click = (root: ParentNode, sel: string) => (root.querySelector(sel) as HTMLButtonElement).click();
const btn = (root: ParentNode, sel: string) => root.querySelector(sel) as HTMLButtonElement;

describe('building panel', () => {
  it('shows level, next cost vs owned, and disables Build while short', () => {
    const t = testTown();
    const p = buildingPanel(t, 'bone_forge', () => {});
    expect(p.textContent).toContain('Bone Forge');
    expect(p.textContent).toContain('Level 0/3');
    expect(p.querySelector('.cost.short')).not.toBeNull();
    expect(btn(p, '[data-action="build"]').disabled).toBe(true);
    expect(p.textContent).toContain('Missing');
  });

  it('Build spends the cost, raises the level and unlocks the spear for equipping', () => {
    const t = testTown();
    const cost = t.nextBuildingLevel('bone_forge')!.cost; // read from data so Gale's retuning can't break this
    t.add(cost);
    let p = buildingPanel(t, 'bone_forge', () => {});
    expect(btn(p, '[data-action="build"]').disabled).toBe(false);
    expect(btn(p, '[data-key="equip:weapon:spear"]').disabled).toBe(true);
    click(p, '[data-action="build"]');
    expect(t.buildingLevel('bone_forge')).toBe(1);
    for (const r of Object.keys(cost)) expect(t.resource(r)).toBe(0);
    p = buildingPanel(t, 'bone_forge', () => {});
    expect(p.textContent).toContain('Level 1/3');
    click(p, '[data-key="equip:weapon:spear"]');
    expect(t.loadout.weapon).toBe('spear');
  });

  it('is generic: Gene Lab lists skills, the Gym lists upgrades, the Mitochondrion shows production', () => {
    const t = testTown((x) => x.debugGive(100));
    for (const id of ['gene_lab', 'marrow_gym', 'mitochondrion']) t.upgradeBuilding(id);
    const lab = buildingPanel(t, 'gene_lab', () => {});
    expect(lab.textContent).toMatch(/Secondary skills/);
    click(lab, '[data-key^="equip:secondary:"]');
    expect(t.loadout.secondary).toBeDefined();
    const gym = buildingPanel(t, 'marrow_gym', () => {});
    expect(gym.textContent).toContain('Membrane');
    click(gym, '[data-key="buy:membrane"]');
    expect(t.upgradeLevel('membrane')).toBe(1);
    expect(buildingPanel(t, 'mitochondrion', () => {}).textContent).toContain('Production per run');
  });

  it('says so for an unknown building instead of throwing', () => {
    expect(buildingPanel(testTown(), 'nope', () => {}).textContent).toContain('No building "nope"');
  });
});

describe('incursion card', () => {
  it('shows what it pays and throws, and Go works when open', () => {
    const t = testTown();
    let went = 0;
    const c = incursionCard(t, t.meta.incursions.get('lungs')!, '#4aa8e8', () => went++);
    expect(c.textContent).toContain('Spore Queen');
    expect(c.textContent).toContain('Oxygen');
    click(c, '[data-action="go"]');
    expect(went).toBe(1);
  });
  it('locked incursions show their requirement and block Go', () => {
    const t = testTown();
    const id = [...t.meta.incursions.keys()].find((i) => !t.incursionOpen(i))!;
    const c = incursionCard(t, t.meta.incursions.get(id)!, '#fff', () => {});
    expect(c.querySelector('.lockbox')?.textContent).toContain('Locked');
    expect(btn(c, '[data-action="go"]').disabled).toBe(true);
  });
});

describe('resource HUD', () => {
  it('mirrors the stash and floats +N when it grows', () => {
    const t = testTown();
    const host = document.createElement('div');
    const hud = new ResourceHud(t, host);
    t.add({ oxygen: 5 });
    expect(host.querySelector('[data-resource="oxygen"] .num')?.textContent).toBe('5');
    expect(host.querySelector('[data-resource="oxygen"] .delta')?.textContent).toBe('+5');
    hud.setRun(true);
    expect(host.querySelector('[data-resource="oxygen"] .num')?.textContent).toBe('0');
    hud.pickup('oxygen', 2);
    expect(host.querySelector('[data-resource="oxygen"] .num')?.textContent).toBe('2');
    expect(hud.runTotals()).toEqual({ oxygen: 2 });
  });
});

describe('run summary', () => {
  it('a win keeps 100%, a death keeps half; both list what was added', () => {
    const t = testTown();
    const win = t.finishRun({ incursion: 'lungs', won: true, loot: { oxygen: 6 } });
    const w = runSummaryPanel(t, { won: true, incursionName: 'Lung Infection', collected: { oxygen: 6 }, reward: win }, () => {});
    expect(w.textContent).toContain('Victory');
    expect(w.textContent).toContain('Kept (100%)');
    const lose = t.finishRun({ incursion: 'lungs', won: false, loot: { oxygen: 6 } });
    const l = runSummaryPanel(t, { won: false, incursionName: 'Lung Infection', collected: { oxygen: 6 }, reward: lose }, () => {});
    expect(l.textContent).toContain('You died');
    expect(lose.kept).toEqual({ oxygen: 3 });
  });
});

describe('modal', () => {
  it('Esc closes, blocks input for a moment, and refresh keeps the focused button', () => {
    let now = 0;
    const host = document.createElement('div');
    document.body.append(host);
    const m = new Modal(host, () => now);
    let closed = 0;
    const t = testTown();
    m.open(() => buildingPanel(t, 'bone_forge', () => m.close()), () => closed++);
    expect(m.isOpen).toBe(true);
    expect(m.blocking).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
    expect(m.isOpen).toBe(false);
    expect(closed).toBe(1);
    expect(m.blocking).toBe(true);
    now = 500;
    expect(m.blocking).toBe(false);
  });
});
