// Test helpers for src/game specs (not a test file itself).
import { Vector2, Vector3 } from 'three';
import { type CharacterDef, loadContent, Registry, SkillAction } from '../core';
import { readDataDir } from '../core/content/readDataDir';
import { CombatWorld } from './combat/CombatWorld';
import { stepCharacter } from './combat/HitstopComponent';
import { registerCombatEffects } from './effects';
import { AIInput } from './input/AIInput';
import { PhysicsWorld } from './physics/World';
import { spawnCharacter } from './spawn';
import { registerCharge } from './tags/charge';
import { registerMovementTags } from './tags/movement';

export const CONTENT = loadContent(readDataDir('src/core/fixtures')).content!;
export const DT = 1 / CONTENT.config.fixedHz;
export const PLAYER: CharacterDef = CONTENT.characters.get('player')!;

/** A combat world whose feel sinks record what was asked of them. */
export function makeCombat() {
  const shakes: number[] = [];
  const vfx: string[] = [];
  const fx: string[] = [];
  const sfx: { name: string; pitch?: number }[] = [];
  const combat = new CombatWorld({
    shake: (a) => shakes.push(a),
    vfx: (name) => vfx.push(name),
    fx: (name) => fx.push(name),
    sfx: (name, info) => sfx.push({ name, pitch: info.pitch }),
  });
  return { combat, shakes, vfx, fx, sfx };
}

/** A registry with ivy's tags and effects. */
export function makeRegistry(combat = makeCombat().combat): { registry: Registry } {
  const registry = new Registry();
  registerMovementTags(registry, combat);
  registerCombatEffects(registry, combat);
  registerCharge(registry);
  return { registry };
}

/** A player-def character driven by AIInput, so tests can press buttons. */
export function makeBody(
  world = new PhysicsWorld(),
  at = new Vector3(),
  def: CharacterDef = PLAYER,
  fx = makeCombat(),
) {
  const input = new AIInput();
  const { registry } = makeRegistry(fx.combat);
  const body = spawnCharacter(def, { content: CONTENT, onChange: () => () => {} }, registry, input, world, at, fx.combat);
  const { ch, rb } = body;
  fx.combat.add(ch);
  const events: string[] = [];
  for (const e of ['landed', 'hitWall']) ch.events.on(e, () => events.push(e));
  ch.events.on('actionStart', (p) => events.push(p.id));
  const fallHeights: number[] = [];
  ch.events.on('landed', (p) => fallHeights.push(p.fallHeight));
  const run = (seconds: number, each?: () => void) => {
    const n = Math.round(seconds / DT);
    for (let i = 0; i < n; i++) {
      each?.();
      stepCharacter(ch, DT);
    }
  };
  /** Start a skill from data/ directly (what the slot layer will do on a press). */
  const cast = (id: string) => body.ac.tryStart(new SkillAction(CONTENT.skills.get(id)!, ch, { registry }));
  const hspeed = () => Math.hypot(rb.velocity.x, rb.velocity.z);
  const count = (e: string) => events.filter((x) => x === e).length;
  return { ...body, input, registry, world, fx, cast, events, fallHeights, run, hspeed, count, v2: (x: number, y: number) => new Vector2(x, y) };
}

export type TestBody = ReturnType<typeof makeBody>;
