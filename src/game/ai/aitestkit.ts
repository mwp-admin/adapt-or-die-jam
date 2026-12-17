// Test helpers for src/game/ai specs (not a test file itself): fixtures for the shared bits + this repo's data/.
import { Vector3 } from 'three';
import { type CharacterDef, loadContent } from '../../core';
import { readDataDir } from '../../core/content/readDataDir';
import type { Body } from '../spawn';
import { stepCharacter } from '../combat/HitstopComponent';
import { PhysicsWorld } from '../physics/World';
import { CONTENT as FIXTURES, DT, makeBody, makeCombat, makeRegistry } from '../testkit';
import { spawnGerm } from './spawnGerm';
import './brains';
import './boss';
import './parasites';

/** The fixtures (tuning, player, shared skills) with data/ laid over them. */
export const DATA = loadContent({ ...readDataDir('src/core/fixtures'), ...readDataDir('data') }).content!;
export { DT };
export const germ = (id: string): CharacterDef => DATA.characters.get(id)!;

/** A player (the target) at the origin plus helpers to add germs and step the whole world like the game loop. */
export function arena() {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const player = makeBody(world, new Vector3(0, 0, 0), FIXTURES.characters.get('player')!, fx);
  const { registry } = makeRegistry(fx.combat);
  const store = { content: DATA, onChange: () => () => {} };
  const bodies: Body[] = [player];
  fx.combat.summoner = (who, x, z) => add(who, x, z).ch;
  const add = (id: string, x: number, z: number): Body => {
    const b = spawnGerm(germ(id), store, registry, world, new Vector3(x, 0, z), fx.combat);
    bodies.push(b);
    return b;
  };
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      each?.();
      fx.combat.step(DT);
      for (const b of bodies) stepCharacter(b.ch, DT);
    }
  };
  return { world, fx, player, add, run, registry, store };
}
