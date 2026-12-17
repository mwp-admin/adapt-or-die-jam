// Weapon pass sim (dev tool): a bot clears Lungs tier-1 combat rooms with each weapon through the real slots/germ AI/encounter.
// Skipped unless WEAPON_PASS=1. Results go to test-results/weapon-pass.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { Vector2, Vector3 } from 'three';
import { describe, it } from 'vitest';
import { arena, DATA } from './ai/aitestkit';
import { spawnGerm } from './ai/spawnGerm';
import { HealthComponent } from './combat/HealthComponent';
import { AIInput } from './input/AIInput';
import { withLoadout } from './loadout';
import { RigidbodyComponent } from './RigidbodyComponent';
import { spawnCharacter } from './spawn';
import { RoomEncounter } from './encounter/RoomEncounter';
import { stepCharacter } from './combat/HitstopComponent';
import { DT } from './testkit';
import { readDataDir } from '../core/content/readDataDir';

const RAW = readDataDir('data') as Record<string, any>;
const rawById = (dir: string, id: string) => Object.entries(RAW).find(([k, v]) => k.includes(dir) && v?.id === id)?.[1];

interface Bot { engage: number; retreat: number; secondaryRange: number; secondaryMin: number; secondaryMinDist?: number; useHold?: boolean }
const BOTS: Record<string, Bot> = {
  sword: { engage: 1.5, retreat: 0, secondaryRange: 2.6, secondaryMin: 2 },
  spear: { engage: 2.7, retreat: 1.2, secondaryRange: 9, secondaryMin: 1, secondaryMinDist: 4.5 },
  bow: { engage: 6, retreat: 4.5, secondaryRange: 8, secondaryMin: 2 },
};
const ROOMS = ['open_pillars', 'cross_walls', 'split_hall'] as const;

const trace: string[] = [];
function run(weapon: string, roomId: string, roomIndex: number, seed: number) {
  const a = arena();
  a.fx.combat.remove(a.player.ch);
  const def = DATA.characters.get('player')!;
  const w = rawById('meta/weapons/', weapon);
  const input = new AIInput();
  const slots = withLoadout(def, w);
  const hp0 = 1e6;
  const body = spawnCharacter({ ...slots, stats: { ...def.stats, maxHp: hp0 } }, a.store, a.registry, input, a.world, new Vector3(0, 0, 8), a.fx.combat);
  a.fx.combat.add(body.ch);
  const bodies = [body];
  let s = seed >>> 0;
  const rng = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const room = rawById('world/rooms/', roomId);
  const rd = room ? { bounds: room.bounds, spawns: room.spawns } : { bounds: { halfX: 14, halfZ: 10 }, spawns: { enemies: [{ x: -10, z: -6 }, { x: 0, z: -7 }, { x: 10, z: -6 }, { x: -11, z: 0 }, { x: 11, z: 0 }, { x: 0, z: -1 }] } };
  const { halfX, halfZ } = rd.bounds;
  const spawned: any[] = [];
  const enc = new RoomEncounter({
    spawn: (cmd) => { const b = spawnGerm(DATA.characters.get(cmd.who)!, a.store, a.registry, a.world, new Vector3(cmd.x, 0, cmd.z), a.fx.combat); bodies.push(b); spawned.push(b); return b.ch; },
    telegraph: () => {},
    despawn: (ch) => a.fx.combat.remove(ch),
    player: () => ({ x: body.rb.position.x, z: body.rb.position.z }),
  }, { def: DATA.encounters.get('lungs')!, minDist: DATA.tuning.waves.spawnMinDist, tell: DATA.tuning.waves.spawnTell, difficulty: 1, threat: 1, chars: DATA.characters, tune: DATA.tuning.encounter, rng });
  enc.start({ enemySpawns: rd.spawns.enemies, isBoss: false, index: roomIndex });
  const casts: Record<string, number> = {};
  body.ch.events.on('actionStart', (p: any) => { casts[p.id] = (casts[p.id] ?? 0) + 1; });
  const bot = BOTS[weapon]!;
  let lastSec = -99;
  const secCd = Number(DATA.skills.get(w.secondary)!.cooldown ?? 0);
  const secReady = () => t - lastSec >= secCd;
  body.ch.events.on('actionStart', (p: any) => { if (p.id === w.secondary) lastSec = t; });
  let t = 0;
  let dir = new Vector2();
  const hpOf = () => body.ch.get(HealthComponent).hp;
  let done = -1;
  const brain = () => {
    const me = body.rb.position;
    let best: { d: number; x: number; z: number } | null = null;
    for (const c of a.fx.combat.characters) {
      if (c === body.ch || !c.get(HealthComponent).alive) continue;
      const p = c.get(RigidbodyComponent).position;
      const d = Math.hypot(p.x - me.x, p.z - me.z);
      if (!best || d < best.d) best = { d, x: p.x, z: p.z };
    }
    input.release('primary'); input.release('secondary');
    if (!best) { input.setMove(new Vector2()); return; }
    dir.set(best.x - me.x, best.z - me.z).normalize();
    input.setAim(dir);
    const mv = new Vector2();
    if (best.d > bot.engage) mv.copy(dir);
    else if (best.d < bot.retreat) {
      mv.copy(dir).multiplyScalar(-1);
      // cornered: slide along the wall toward open floor instead of pushing into it
      const nearX = Math.abs(me.x) > halfX - 3, nearZ = Math.abs(me.z) > halfZ - 3;
      if (nearX || nearZ) {
        const tang = new Vector2(-dir.y, dir.x);
        if (tang.dot(new Vector2(-me.x, -me.z)) < 0) tang.multiplyScalar(-1);
        mv.add(tang.multiplyScalar(1.5)).add(new Vector2(-me.x, -me.z).normalize().multiplyScalar(0.5)).normalize();
      }
    }
    input.setMove(mv);
    let near = 0;
    for (const c of a.fx.combat.characters) if (c !== body.ch && c.get(HealthComponent).alive && Math.hypot(c.get(RigidbodyComponent).position.x - me.x, c.get(RigidbodyComponent).position.z - me.z) < bot.secondaryRange) near++;
    // the player picks the secondary on purpose when it can hit a group; otherwise the primary
    if (near >= bot.secondaryMin && best.d >= (bot.secondaryMinDist ?? 0) && secReady()) { input.tap('secondary'); }
    else if (best.d <= bot.engage + 1.1 || (weapon === 'bow' && best.d < 14)) input.tap('primary');
  };
  const limit = 120;
  while (t < limit) {
    brain();
    enc.update(DT);
    if (process.env.FLOOR) for (const c of a.fx.combat.characters) if (c !== body.ch) c.get(HealthComponent).damage(1e6, { source: body.ch, dir: { x: 0, z: 1 }, tags: [] });
    a.fx.combat.step(DT);
    for (const b of bodies) stepCharacter(b.ch, DT);
    const p = body.rb.position;
    if (Math.abs(p.x) > halfX - 1 || Math.abs(p.z) > halfZ - 1) body.rb.teleport(new Vector3(Math.max(-halfX + 1, Math.min(halfX - 1, p.x)), 0, Math.max(-halfZ + 1, Math.min(halfZ - 1, p.z))));
    t += DT;
    if (process.env.TRACE && Math.round(t / DT) % 300 === 0) trace.push(`${t.toFixed(0)}s alive=${enc.alive()} live=${[...a.fx.combat.characters].filter((c) => c !== body.ch && c.get(HealthComponent).alive).map((c) => c.defId + '@' + c.get(RigidbodyComponent).position.x.toFixed(0) + ',' + c.get(RigidbodyComponent).position.z.toFixed(0) + ':' + c.get(HealthComponent).hp).join(' ')} me=${p.x.toFixed(1)},${p.z.toFixed(1)} dmg=${hp0 - hpOf()} act=${body.ac.current?.id ?? '-'}`);
    if (enc.alive() === 0) { done = t; break; }
  }
  return { casts, time: done, planned: enc.planned, damageTaken: hp0 - hpOf() };
}

describe.skipIf(!process.env.WEAPON_PASS)('weapon pass', () => {
  it('clears tier-1 rooms with every weapon', () => {
    const out: any[] = [];
    for (const weapon of (process.env.W ?? Object.keys(BOTS).join(',')).split(',')) for (const [i, room] of ROOMS.slice(0, 2).entries()) {
      const rs = (process.env.TRACE ? [1] : [1, 2, 3, 4, 5, 6]).map((seed) => run(weapon, room, i, seed));
      const ok = rs.filter((r) => r.time > 0);
      const avg = (k: 'time' | 'damageTaken') => +(ok.reduce((n, r) => n + r[k], 0) / Math.max(1, ok.length)).toFixed(1);
      out.push({ weapon, room, roomIndex: i, planned: rs[0]!.planned, cleared: `${ok.length}/${rs.length}`, time: avg('time'), damageTaken: avg('damageTaken'), casts: rs[0]!.casts, times: rs.map((r) => +r.time.toFixed(1)) });
    }
    mkdirSync('test-results', { recursive: true });
    writeFileSync('test-results/weapon-trace.txt', trace.join('\n'));
    writeFileSync('test-results/weapon-pass.json', JSON.stringify(out, null, 1));
  }, 600000);
});
