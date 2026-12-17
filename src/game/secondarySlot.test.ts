import { Vector2, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { arena, DATA } from './ai/aitestkit';
import { AIInput } from './input/AIInput';
import { withLoadout } from './loadout';
import { spawnCharacter } from './spawn';
import { stepCharacter } from './combat/HitstopComponent';
import { readDataDir } from '../core/content/readDataDir';
import { DT } from './testkit';

const RAW = readDataDir('data') as Record<string, any>;
const weapon = (id: string) => Object.entries(RAW).find(([k, v]) => k.includes('meta/weapons/') && v?.id === id)![1];

function player(weaponId: string) {
  const a = arena();
  a.fx.combat.remove(a.player.ch);
  const input = new AIInput();
  const body = spawnCharacter(withLoadout(DATA.characters.get('player')!, weapon(weaponId)), a.store, a.registry, input, a.world, new Vector3(0, 0, 0), a.fx.combat);
  a.fx.combat.add(body.ch);
  input.setAim(new Vector2(0, 1));
  const started: string[] = [];
  body.ch.events.on('actionStart', (p: any) => started.push(p.id));
  const run = (s: number) => { for (let t = 0; t < s; t += DT) { a.fx.combat.step(DT); stepCharacter(body.ch, DT); } };
  return { input, started, run };
}

describe('secondary from neutral', () => {
  it('a tap on the secondary button starts the weapon\'s own secondary with nothing else running', () => {
    for (const [w, sec] of [['sword', 'heavy_slam'], ['spear', 'harpoon'], ['bow', 'volley']] as const) {
      const p = player(w);
      p.run(0.2);
      p.input.tap('secondary');
      p.run(0.1);
      expect(p.started, w).toContain(sec);
    }
  });
  it('a press-and-release tap (like a real mouse click) also starts it', () => {
    const p = player('sword');
    p.run(0.2);
    p.input.press('secondary');
    p.run(0.08);
    p.input.release('secondary');
    p.run(0.1);
    expect(p.started).toContain('heavy_slam');
  });
  it('the sword\'s Heavy Slam cuts a swing at any point, not only in its follow window', () => {
    for (const at of [0.03, 0.12, 0.22]) {
      const p = player('sword');
      p.run(0.2);
      p.input.tap('primary');
      p.run(at);
      p.input.tap('secondary');
      p.run(0.1);
      expect(p.started, `at ${at}`).toContain('heavy_slam');
    }
  });
});
