import { Vector2 } from 'three';
import { ActionController, type BossDef, type BossPhaseDef } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { movementStats } from '../stats';
import { registerBrain, senseTarget } from './brains';

/** What a boss says about itself, on its own `ch.events`: the health bar (nova) and phase banners listen here. */
export interface BossStatus {
  name: string;
  hp: number;
  max: number;
  /** index into the boss's phases */
  phase: number;
}

declare module '../../core/character' {
  interface CharacterEvents {
    bossStart: BossStatus;
    bossHp: BossStatus;
    bossPhase: BossStatus;
    bossDead: BossStatus;
  }
}

/** Weighted pick among the phase's patterns whose range holds `dist`; `roll` is 0..1. Null when none fit. */
export function pickPattern(phase: BossPhaseDef, dist: number, roll: number): BossPhaseDef['patterns'][number] | null {
  const fit = phase.patterns.filter((p) => dist >= p.minRange && dist <= p.maxRange);
  const total = fit.reduce((n, p) => n + p.weight, 0);
  if (total <= 0) return null;
  let at = roll * total;
  for (const p of fit) {
    at -= p.weight;
    if (at < 0) return p;
  }
  return fit[fit.length - 1]!;
}

/** The phase a boss at this HP fraction is in (never earlier than `from`: phases only advance). */
export function phaseFor(boss: BossDef, frac: number, from = 0): number {
  let i = from;
  while (i + 1 < boss.phases.length && frac < boss.phases[i + 1]!.hpBelow) i++;
  return i;
}

const move = new Vector2();
/** Walk-up band: the boss closes in beyond 80% of its shortest reach and backs off inside its closest minRange. */
const CLOSE_IN = 0.8;
const RETRY = 0.25;

/**
 * Data-driven boss (`data/bosses/<id>.json`, named by the character's `input.boss`). Between attacks it walks into
 * range; then it picks a pattern by weight from those whose range fits and presses its slot. After the action ends it
 * rests the pattern's `gap` (the player's punish window). At an HP threshold it moves to the next phase: new pattern list,
 * speed, and an optional `enter` slot (an invulnerable roar) that cuts in whatever it is doing.
 */
registerBrain('boss', (self, def, combat, ctx) => {
  const bossId = def.input === 'player' ? undefined : def.input.boss;
  if (typeof bossId !== 'string') throw new Error(`character "${def.id}": the boss brain needs input.boss (a data/bosses id)`);
  const bossOf = (): BossDef => {
    const b = ctx.content().bosses.get(bossId);
    if (!b) throw new Error(`character "${def.id}": unknown boss "${bossId}"`);
    return b;
  };
  bossOf();
  const health = self.get(HealthComponent);
  const ac = self.get(ActionController);
  const rb = self.get(RigidbodyComponent);
  let phase = -1;
  let gap = 1;
  let restAfter = 0;
  let wasActing = false;
  let enter: BossPhaseDef['enter'];
  let started = false;
  const status = (): BossStatus => ({ name: bossOf().name, hp: health.hp, max: health.maxHp, phase: Math.max(phase, 0) });
  self.events.on('damaged', () => {
    if (started) self.events.emit('bossHp', status());
  });
  self.events.on('death', () => self.events.emit('bossDead', status()));

  return (ai, dt) => {
    const boss = bossOf();
    if (!started) {
      started = true;
      self.events.emit('bossStart', { ...status(), phase: 0 });
    }
    const next = phaseFor(boss, health.hp / health.maxHp, Math.max(phase, 0));
    if (next !== phase) {
      const first = phase < 0;
      phase = next;
      const p = boss.phases[phase]!;
      rb.stats.moveSpeed = movementStats(def).moveSpeed * p.speedMul;
      if (!first) {
        enter = p.enter;
        gap = 0;
        self.events.emit('bossPhase', status());
      }
    }
    const p = boss.phases[phase]!;
    const t = senseTarget(self, combat);
    if (!t) return ai.setMove(move.set(0, 0));

    if (enter) {
      ai.tap(enter);
      enter = undefined;
    }
    if (ac.current) {
      wasActing = true;
      ai.setMove(move.set(0, 0));
      return ai.setAim(t.dir);
    }
    if (wasActing) {
      wasActing = false;
      gap = restAfter;
    }
    ai.setAim(t.dir);
    gap = Math.max(0, gap - dt);
    if (gap > 0) return ai.setMove(move.set(0, 0));

    const pick = pickPattern(p, t.dist, Math.random());
    if (pick) {
      ai.setMove(move.set(0, 0));
      ai.tap(pick.slot);
      restAfter = pick.gap;
      gap = RETRY; // if the skill is still cooling down the press does nothing: try again soon
      return;
    }
    const reach = Math.min(...p.patterns.map((q) => q.maxRange)) * CLOSE_IN;
    const closest = Math.min(...p.patterns.map((q) => q.minRange));
    if (t.dist > reach) ai.setMove(move.copy(t.dir));
    else if (t.dist < closest) ai.setMove(move.copy(t.dir).negate());
    else ai.setMove(move.set(0, 0));
  };
});
