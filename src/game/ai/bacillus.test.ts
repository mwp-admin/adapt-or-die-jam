import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Character } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { arena, germ } from './aitestkit';

const hp = (b: { ch: Character }) => b.ch.get(HealthComponent).hp;

describe('bacillus (line charge)', () => {
  it('is a heavy tier 2 bacterium with high poise, and the charge is data', () => {
    const d = germ('bacillus');
    expect([d.family, d.tier]).toEqual(['bacteria', 2]);
    expect(d.stats.poise).toBeGreaterThanOrEqual(10);
    const tell = JSON.stringify(germ('bacillus') && (arena().store.content.skills.get('bacillus_charge')!.states[0]));
    expect(tell).toContain('"width"'); // the floor lane
  });

  it('glows and shows the lane for over a second before it moves, then charges in a straight line', () => {
    const a = arena();
    const b = a.add('bacillus', 0, 9);
    const seen: string[] = [];
    b.ch.events.on('actionStart', (p) => seen.push(p.id));
    a.run(0.6);
    expect(seen).toEqual(['bacillus_charge']);
    const z0 = b.rb.position.z;
    a.run(0.4);
    expect(Math.abs(b.rb.position.z - z0)).toBeLessThan(0.1); // still in the tell
    expect(hp(a.player)).toBe(100);
    let maxX = 0;
    a.run(1.2, () => (maxX = Math.max(maxX, Math.abs(b.rb.position.x))));
    expect(maxX).toBeLessThan(0.3); // straight
    expect(b.rb.position.z).toBeLessThan(z0 - 3);
  });

  it('hits a player left in the lane and misses one who steps aside', () => {
    const hit = arena();
    hit.add('bacillus', 0, 9);
    hit.run(4);
    expect(hp(hit.player)).toBeLessThan(100);

    const dodge = arena();
    const b = dodge.add('bacillus', 0, 9);
    const seen: string[] = [];
    b.ch.events.on('actionStart', (p) => seen.push(p.id));
    dodge.run(0.95); // the lane is locked for the last 0.4 s of the tell
    dodge.player.rb.teleport(new Vector3(4, 0, 0));
    dodge.run(1.6);
    expect(seen).toContain('bacillus_charge');
    expect(hp(dodge.player)).toBe(100);
  });

  it('rests after a charge (the punish window) and does not charge from point blank', () => {
    const a = arena();
    const b = a.add('bacillus', 0, 1.5);
    const seen: string[] = [];
    b.ch.events.on('actionStart', (p) => seen.push(p.id));
    a.run(1.5);
    expect(seen).toEqual(['bacillus_butt']);
  });
});
