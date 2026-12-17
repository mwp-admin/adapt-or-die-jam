import type { Group } from 'three';
import type { Character, ContentStore } from '../core';
import { TelegraphMark } from '../game/render/Telegraph';
import { RoomEncounter, type EncounterHost, type RoomInfo } from '../game/encounter/RoomEncounter';
import type { SpawnCmd, TelegraphCmd } from '../game/encounter/EncounterRunner';

/** The slice of RunScene the encounter drives (so it can be tested without a renderer). */
export interface EncounterScene {
  spawnGerm(id: string, x: number, z: number): Character;
  despawn(ch: Character): void;
  playerState(): { x: number; z: number } | null;
}

interface Marker {
  mark: TelegraphMark;
  age: number;
  tell: number;
}

/**
 * Hosts the incursion's encounter (`data/encounters/<incursion>.json`) in a run: one RoomEncounter per room, ground
 * telegraph markers (block-out rings that fill up) before each spawn. RunScene feeds it `start`/`update`/`alive`/`end`.
 */
export class RunEncounter {
  private enc: RoomEncounter | null = null;
  private markers: Marker[] = [];

  constructor(
    private readonly scene: EncounterScene,
    private readonly layer: Group,
    private readonly store: Pick<ContentStore, 'content'>,
    private readonly incursion: string,
    private readonly difficulty: number,
    /** the boss rolled for this visit; default is the encounter file's */
    private readonly boss?: string,
    private readonly rng?: () => number,
  ) {}

  /** True if the incursion has an encounter file (otherwise the room opens at once). */
  get has(): boolean {
    return this.store.content.encounters.has(this.incursion);
  }

  start(room: RoomInfo): void {
    this.end();
    const def = this.store.content.encounters.get(this.incursion);
    if (!def) return;
    const { spawnMinDist, spawnTell } = this.store.content.tuning.waves;
    const host: EncounterHost = {
      spawn: (cmd: SpawnCmd) => this.scene.spawnGerm(cmd.who, cmd.x, cmd.z),
      telegraph: (cmd) => this.mark(cmd),
      despawn: (ch) => this.scene.despawn(ch),
      player: () => this.scene.playerState() ?? { x: 0, z: 0 },
    };
    const { characters, tuning } = this.store.content;
    this.enc = new RoomEncounter(host, { def, chars: characters, tune: tuning.encounter, minDist: spawnMinDist, tell: spawnTell, difficulty: this.difficulty, threat: this.difficulty, ...(this.boss ? { boss: this.boss } : {}), ...(this.rng ? { rng: this.rng } : {}) });
    this.enc.start(room);
  }

  update(dt: number): void {
    this.enc?.update(dt);
    for (const m of this.markers) {
      m.age += dt;
      m.mark.update(Math.min(1, m.age / m.tell), dt); // the same telegraph as every attack: it fills up to its edge
    }
    this.markers = this.markers.filter((m) => {
      if (m.age < m.tell) return true;
      m.mark.dispose();
      return false;
    });
  }

  /** Germs the current combat room spawns in all (0 outside an encounter or in the boss room). */
  get planned(): number {
    return this.enc?.planned ?? 0;
  }

  alive(): number {
    return this.enc?.alive() ?? 0;
  }

  end(): void {
    this.enc?.end();
    this.enc = null;
    for (const m of this.markers) m.mark.dispose();
    this.markers = [];
  }

  dispose(): void {
    this.end();
  }

  private mark(cmd: TelegraphCmd): void {
    const boss = this.store.content.characters.get(cmd.who)?.tags.includes('boss');
    const mark = new TelegraphMark({ kind: 'circle', radius: boss ? 2.2 : 0.9 }, this.store.content.tuning.telegraph, '#ff5a4a');
    mark.holder.position.set(cmd.x, 0.05, cmd.z);
    this.layer.add(mark.holder);
    this.markers.push({ mark, age: 0, tell: Math.max(cmd.tell, 0.01) });
  }
}
