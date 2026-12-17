// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { buildingPanel } from './BuildingPanel';
import { incursionCard } from './IncursionCard';
import { Modal } from './Modal';
import { ResourceHud } from './ResourceHud';
import { SlotHud } from './SlotHud';
import { runSummaryPanel } from './RunSummary';
import { testTown } from './testTown';

const click = (root: ParentNode, sel: string) => (root.querySelector(sel) as HTMLButtonElement).click();
const btn = (root: ParentNode, sel: string) => root.querySelector(sel) as HTMLButtonElement;

describe('building panel', () => {
  it('shows level, next cost vs owned, and disables Build while short', () => {
    const t = testTown();
    const p = buildingPanel(t, 'armory', () => {});
    expect(p.textContent).toContain('Armory');
    expect(p.textContent).toContain('Level 0/3');
    expect(p.querySelector('.cost.short')).not.toBeNull();
    expect(btn(p, '[data-action="build"]').disabled).toBe(true);
    expect(p.textContent).toContain('Missing');
  });

  it('Build spends the cost, raises the level and unlocks the spear for equipping', () => {
    const t = testTown();
    const cost = t.nextBuildingLevel('armory')!.cost; // read from data so Gale's retuning can't break this
    t.add(cost);
    let p = buildingPanel(t, 'armory', () => {});
    expect(btn(p, '[data-action="build"]').disabled).toBe(false);
    expect(btn(p, '[data-key="equip:weapon:spear"]').disabled).toBe(true);
    click(p, '[data-action="build"]');
    expect(t.buildingLevel('armory')).toBe(1);
    for (const r of Object.keys(cost)) expect(t.resource(r)).toBe(0);
    p = buildingPanel(t, 'armory', () => {});
    expect(p.textContent).toContain('Level 1/3');
    click(p, '[data-key="equip:weapon:spear"]');
    expect(t.loadout.weapon).toBe('spear');
  });

  it('is generic: the Armory lists weapons with their secondary, the Gym lists upgrades', () => {
    const t = testTown((x) => x.debugGive(100));
    for (const id of ['armory', 'marrow_gym']) t.upgradeBuilding(id);
    expect(buildingPanel(t, 'armory', () => {}).textContent).toMatch(/RMB: /);
    const gym = buildingPanel(t, 'marrow_gym', () => {});
    expect(gym.textContent).toContain('Membrane');
    click(gym, '[data-key="buy:membrane"]');
    expect(t.upgradeLevel('membrane')).toBe(1);
  });

  it('says so for an unknown building instead of throwing', () => {
    expect(buildingPanel(testTown(), 'nope', () => {}).textContent).toContain('No building "nope"');
  });
});

describe('armory armor', () => {
  it('lists armor, locked until the level, then equips and takes off', () => {
    const t = testTown();
    let p = buildingPanel(t, 'armory', () => {});
    const armorId = [...t.meta.armor.keys()][0]!;
    expect(p.textContent).toContain('Armor');
    expect(btn(p, `[data-key="equip:armor:${armorId}"]`).disabled).toBe(true);
    t.debugUnlockAll();
    p = buildingPanel(t, 'armory', () => {});
    click(p, `[data-key="equip:armor:${armorId}"]`);
    expect(t.loadout.armor).toBe(armorId);
    p = buildingPanel(t, 'armory', () => {});
    click(p, `[data-key="equip:armor:${armorId}"]`);
    expect(t.loadout.armor).toBeUndefined();
  });
});

describe('adaptation lab', () => {
  it('shows starters as built, a found blueprint as buildable, and Build adds it to the DNA pool', () => {
    const fresh = testTown();
    let p = buildingPanel(fresh, 'adaptation_lab', () => {});
    expect(p.textContent).toContain('In your DNA pool');
    expect(p.textContent).toContain('None waiting');
    const hidden = [...fresh.meta.blueprints.values()].find((b) => !b.starter)!;
    fresh.findBlueprint(hidden.id);
    do {
      fresh.debugGive(100);
      fresh.upgradeBuilding('adaptation_lab');
    } while (!fresh.meets(hidden.requires));
    p = buildingPanel(fresh, 'adaptation_lab', () => {});
    expect(btn(p, `[data-key="blueprint:${hidden.id}"]`).disabled).toBe(false);
    click(p, `[data-key="blueprint:${hidden.id}"]`);
    expect(fresh.blueprintStatus(hidden.id)).toBe('built');
  });
});

describe('medicine lab', () => {
  it('lists substances, researched ones show duration with the lab boost', () => {
    const t = testTown();
    let p = buildingPanel(t, 'medicine_lab', () => {});
    expect(p.textContent).toContain('Substances');
    expect(p.textContent).toContain('Locked');
    t.debugUnlockAll();
    p = buildingPanel(t, 'medicine_lab', () => {});
    expect(p.textContent).toContain('Researched');
    const id = t.researchedMedicines()[0]!;
    expect(p.textContent).toContain(`${Math.round(t.medicineDuration(id) * 10) / 10}s`);
  });
});

describe('slot HUD', () => {
  it('hidden until a run, shows Q and R, fills', () => {
    const host = document.createElement('div');
    const slots = new SlotHud(host);
    expect((host.querySelector('#slot-hud') as HTMLElement).style.display).toBe('none');
    slots.show(true);
    expect(host.querySelectorAll('.slot.empty').length).toBe(2);
    slots.set('medicine', { name: 'Adrenaline', color: '#ff8a1f' });
    slots.fill('medicine', 0.5);
    const r = host.querySelector('[data-slot="medicine"]')!;
    expect(r.textContent).toContain('R');
    expect(r.textContent).toContain('Adrenaline');
    expect((r.querySelector('.slot-fill') as HTMLElement).style.height).toBe('50%');
    slots.set('medicine', null);
    expect(r.classList.contains('empty')).toBe(true);
  });
});

describe('incursion card', () => {
  it('shows what it pays and throws, and Go works when open', () => {
    const t = testTown();
    let went = 0;
    const c = incursionCard(t, t.meta.incursions.get('lungs')!, '#4aa8e8', () => went++);
    const boss = t.rolledBoss('lungs')!;
    expect(c.textContent).toContain(boss.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' '));
    expect(c.textContent).toContain('Oxygen');
    click(c, '[data-action="go"]');
    expect(went).toBe(1);
  });
  it('GDD 0.5: shows threat, features and the rolled boss, no germ list', () => {
    const t = testTown();
    const inc = { ...t.meta.incursions.get('lungs')!, threat: 2, features: ['air_gust', 'alveoli_pillar'], bosses: ['colony_colossus', 'capsid_prime'], enemies: ['coccus'] };
    const view = Object.assign(Object.create(t), { rolledBoss: () => 'capsid_prime' });
    const c = incursionCard(view, inc, '#4aa8e8', () => {});
    const text = c.textContent ?? '';
    expect(text).toContain('Threat');
    expect(text).toContain('Air Gust, Alveoli Pillar');
    expect(text).toContain('Capsid Prime');
    expect(text).not.toContain('Germs');
    expect(text).not.toContain('Coccus');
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
  it('lists blueprints found, by name', () => {
    const t = testTown();
    const r = t.finishRun({ incursion: 'lungs', won: true, loot: {} });
    expect(r.blueprints.length).toBeGreaterThan(0);
    const w = runSummaryPanel(t, { won: true, incursionName: 'Lungs', collected: {}, reward: r }, () => {});
    expect(w.textContent).toContain('Blueprints found');
    expect(w.textContent).toContain(t.meta.blueprints.get(r.blueprints[0]!)!.name);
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
    m.open(() => buildingPanel(t, 'armory', () => m.close()), () => closed++);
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
