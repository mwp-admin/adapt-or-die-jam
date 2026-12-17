import type { Character, EffectContext, EffectDef, Registry } from '../../core';
import type { CombatWorld } from '../combat/CombatWorld';
import { HealthComponent } from '../combat/HealthComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { stat } from './projectile';

/** Germs an owner has summoned that are still alive. They die with it. */
const minions = new WeakMap<Character, Set<Character>>();

/** Nearest an add may appear to an enemy of its summoner (so a pack never spawns on top of the player). */
const CLEAR = 2.5;

function liveMinions(owner: Character): Set<Character> {
  let set = minions.get(owner);
  if (!set) {
    const mine = (set = new Set<Character>());
    minions.set(owner, mine);
    owner.events.on('death', () => {
      for (const m of mine) {
        const h = m.find(HealthComponent);
        if (h?.alive) h.damage(h.maxHp * 100, { source: owner, dir: { x: 0, z: 1 }, tags: ['summon_end'], stagger: false });
      }
      mine.clear();
    });
  }
  for (const m of set) if (!m.find(HealthComponent)?.alive) set.delete(m);
  return set;
}

/**
 * `summon`: `count` germs `who` appear in a ring `radius` m around the owner (never within 2.5 m of an enemy), the way a boss
 * calls its adds: `{ "type": "summon", "who": "coccus", "count": 6, "radius": 5 }`. At most `cap` (default 16) of the owner's
 * adds live at once, and they all die when it does. Needs a host: `combat.summoner` (the run scene) puts the germ into the world.
 */
export function registerSummon(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('summon', {
    defaults: { count: 1, radius: 4, cap: 16 },
    spawn: (ctx, def) => summon(combat, ctx, def),
  });
}

function summon(combat: CombatWorld, ctx: EffectContext, def: EffectDef): void {
  const owner = ctx.ch;
  const who = def.who;
  if (typeof who !== 'string' || !combat.summoner) return;
  const rb = owner.get(RigidbodyComponent);
  const alive = liveMinions(owner);
  const count = Math.min(Math.round(stat(def, ctx, 'count', 1)), Math.max(0, Math.round(stat(def, ctx, 'cap', 16)) - alive.size));
  const radius = stat(def, ctx, 'radius', 4);
  const foes = combat.enemiesOf(owner).map((c) => c.get(RigidbodyComponent).position);
  const turn = Math.random() * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    // golden-angle spacing round two rings; step the angle on until the spot is clear of the player
    let x = rb.position.x;
    let z = rb.position.z;
    for (let tries = 0; tries < 12; tries++) {
      const a = turn + (i + tries * 0.37) * 2.399963;
      const r = radius * (i % 2 === 0 ? 1 : 0.65) + tries * 0.15;
      x = rb.position.x + Math.cos(a) * r;
      z = rb.position.z + Math.sin(a) * r;
      if (foes.every((p) => Math.hypot(p.x - x, p.z - z) >= CLEAR)) break;
    }
    const ch = combat.summoner(who, x, z);
    if (ch) alive.add(ch);
  }
}
