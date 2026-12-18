// Scene mode data (kai): one fight timeline played in every environment, and one entry per environment saying what swaps
// with it (room look, germs, boss, music, ambient bed). All of it is `scene` in public/samples/showcase.json.
import type { MomentEntry, MomentStep } from './momentPlayer';

export interface EnvEntry {
  id: string;
  name: string;
  /** a biome in data/world/biomes (its showcase room, tint, scenery and hazards) */
  biome: string;
  /** an id from `music` in showcase.json */
  music: string;
  /** one-shot sounds repeated under the music (sample names from tuning/sfx.json) */
  ambient?: { sfx: string; every: number; volume?: number }[];
  /** the germ for each slot of the scene (same length as `scene.slots`) */
  pack: string[];
  /** the boss for the Boss button */
  boss: string;
}

export interface SceneData {
  loop: number;
  weapon?: string;
  hp?: number;
  player: { x: number; z: number };
  /** where each germ of the pack stands; the timeline names them g0, g1, ... by slot */
  slots: { x: number; z: number }[];
  script: MomentStep[];
  /** the adaptation ids shown on the pick card */
  pick: string[];
  boss: { loop: number; hp: number; player: { x: number; z: number }; at: { x: number; z: number }; script: MomentStep[] };
  envs: EnvEntry[];
}

/** The scripted fight of one environment, as a Moment the engine can play. */
export function sceneMoment(scene: SceneData, env: EnvEntry, boss = false): MomentEntry {
  if (boss) {
    return {
      id: `scene_${env.id}_boss`,
      name: `${env.name} boss`,
      loop: scene.boss.loop,
      ...(scene.weapon ? { weapon: scene.weapon } : {}),
      ...(scene.hp ? { hp: scene.hp } : {}),
      player: scene.boss.player,
      targets: [{ who: env.boss, ...scene.boss.at, hp: scene.boss.hp }],
      script: scene.boss.script,
    };
  }
  return {
    id: `scene_${env.id}`,
    name: env.name,
    loop: scene.loop,
    ...(scene.weapon ? { weapon: scene.weapon } : {}),
    ...(scene.hp ? { hp: scene.hp } : {}),
    player: scene.player,
    targets: scene.slots.map((s, i) => ({ who: env.pack[i]!, x: s.x, z: s.z })),
    // a reinforcement names its germ by pack slot ("pack:3"): the environment decides what walks in
    script: scene.script.map((st) => (st.spawn ? { ...st, spawn: { ...st.spawn, who: packWho(env, st.spawn.who) } } : st)),
  };
}

/** `pack:N` = the N-th germ of the environment's pack; anything else is a character id as written. */
export function packWho(env: EnvEntry, who: string): string {
  const m = /^pack:(\d+)$/.exec(who);
  return m ? (env.pack[Number(m[1])] ?? who) : who;
}
