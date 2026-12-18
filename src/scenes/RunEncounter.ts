import type { Group } from 'three';
import type { Character, ContentStore } from '../core';
import { TelegraphMark } from '../game/render/Telegraph';
import { RoomEncounter, type EncounterHost, type RoomInfo } from '../game/encounter/RoomEncounter';
import { PackField, type PlacedPack } from '../game/encounter/packs';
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
  private field: PackField | null = null;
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
    this.endRoom();
    const def = this.store.content.encounters.get(this.incursion);
    if (!def) return;
    const { spawnMinDist, spawnTell } = this.store.content.tuning.waves;
    const host = this.host();
    const { characters, tuning } = this.store.content;
    this.enc = new RoomEncounter(host, { def, chars: characters, tune: tuning.encounter, minDist: spawnMinDist, tell: spawnTell, difficulty: this.difficulty, threat: this.difficulty, ...(this.boss ? { boss: this.boss } : {}), ...(this.rng ? { rng: this.rng } : {}) });
    this.enc.start(room);
  }

  private host(): EncounterHost {
    return {
      spawn: (cmd: SpawnCmd) => this.scene.spawnGerm(cmd.who, cmd.x, cmd.z),
      telegraph: (cmd) => this.mark(cmd),
      despawn: (ch) => this.scene.despawn(ch),
      player: () => this.scene.playerState() ?? { x: 0, z: 0 },
    };
  }

  /**
   * GDD 0.7: the germ packs of a generated level (vex's PackField). They wait as data until the player comes within the wake radius,
   * then telegraph and appear; no waves, no locks. They outlive `start()` (the boss room), and end with `end()`.
   */
  startPacks(placed: readonly PlacedPack[]): void {
    this.field?.end();
    const { tuning, encounters } = this.store.content;
    const def = encounters.get(this.incursion);
    this.field = new PackField(this.host(), {
      tune: tuning.packs,
      def: def ?? { hpMulPerDifficulty: 0 },
      tell: tuning.waves.spawnTell,
      difficulty: this.difficulty,
      ...(this.rng ? { rng: this.rng } : {}),
    });
    this.field.add(placed);
  }

  /** Germs the level's packs hold in all (for the loot split). */
  get packGerms(): number {
    return this.field?.planned ?? 0;
  }

  /** Germs of the packs still to kill (alive or not yet woken). */
  packsRemaining(): number {
    return this.field?.remaining() ?? 0;
  }

  update(dt: number): void {
    this.field?.update(dt);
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

  /** Tear down the room fight (and its markers) but leave the level's packs alone. */
  private endRoom(): void {
    this.enc?.end();
    this.enc = null;
    for (const m of this.markers) m.mark.dispose();
    this.markers = [];
  }

  end(): void {
    this.field?.end();
    this.field = null;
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
