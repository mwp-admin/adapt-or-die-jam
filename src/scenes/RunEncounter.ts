import { CircleGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, RingGeometry } from 'three';
import type { Character, ContentStore } from '../core';
import { RoomEncounter, type EncounterHost, type RoomInfo } from '../game/encounter/RoomEncounter';
import type { SpawnCmd, TelegraphCmd } from '../game/encounter/EncounterRunner';

/** The slice of RunScene the encounter drives (so it can be tested without a renderer). */
export interface EncounterScene {
  spawnGerm(id: string, x: number, z: number): Character;
  despawn(ch: Character): void;
  playerState(): { x: number; z: number } | null;
}

interface Marker {
  group: Group;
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
  private readonly ring = new RingGeometry(0.85, 1, 32).rotateX(-Math.PI / 2);
  private readonly disc = new CircleGeometry(1, 32).rotateX(-Math.PI / 2);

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
      const k = Math.min(1, m.age / m.tell);
      m.group.children[1]!.scale.setScalar(Math.max(0.05, k)); // the disc fills up to the ring
    }
    this.markers = this.markers.filter((m) => {
      if (m.age < m.tell) return true;
      this.layer.remove(m.group);
      (m.group.children as Mesh[]).forEach((c) => (c.material as MeshBasicMaterial).dispose());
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
    for (const m of this.markers) this.layer.remove(m.group);
    this.markers = [];
  }

  dispose(): void {
    this.end();
    this.ring.dispose();
    this.disc.dispose();
  }

  private mark(cmd: TelegraphCmd): void {
    const group = new Group();
    const mat = () => new MeshBasicMaterial({ color: '#ff5a4a', transparent: true, opacity: 0.55, side: DoubleSide, depthWrite: false });
    group.add(new Mesh(this.ring, mat()), new Mesh(this.disc, mat()));
    group.position.set(cmd.x, 0.05, cmd.z);
    group.scale.setScalar(this.store.content.characters.get(cmd.who)?.tags.includes('boss') ? 2.2 : 0.9);
    this.layer.add(group);
    this.markers.push({ group, age: 0, tell: Math.max(cmd.tell, 0.01) });
  }
}
