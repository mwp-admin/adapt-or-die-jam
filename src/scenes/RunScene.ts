import { Emitter } from '../core/events';
import type { SceneParams } from '../app/SceneManager';
import { getMeta, rollRunLoot } from '../meta';
import {
  RoomRuntime, RoomView, RunFlow, applyBiome, formatWorldError, loadWorld, pickSpawns, planRun, roomCamera, worldFiles,
  type BiomeDef, type HazardHit, type RoomDef, type WorldContent,
} from '../world/rooms';
import { BlockoutScene, type CameraRig } from './BlockoutScene';

/** What whoever spawns the germs gets when a room starts. Call `runtime.clear()` (or return 0 from `enemiesAlive`) when it's over. */
export interface RoomStart {
  room: RoomDef;
  biome: BiomeDef;
  runtime: RoomRuntime;
  /** which of the room's enemy spawn points this visit uses */
  enemySpawns: { x: number; z: number }[];
  /** boss rooms only; `enemySpawns` are then where its adds appear */
  bossSpawn?: { x: number; z: number };
  nodes: { x: number; z: number; rare: boolean }[];
  isBoss: boolean;
  /** 0-based index in the run, and how many rooms there are in total */
  index: number;
  total: number;
}

export interface RunHooks {
  /** Spawn the germs. Fires every time a room is entered, after the doors lock. */
  onRoomStart?(r: RoomStart): void;
  /** Polled every tick while the room is locked; the room opens when it reaches 0. Default: 0 (an empty room clears at once). */
  enemiesAlive?(): number;
  /** Fires when a room is torn down (next room or leaving the run). Remove its germs here. */
  onRoomEnd?(): void;
}

export type RunEvents = {
  roomStart: RoomStart;
  roomCleared: { index: number };
  end: { incursion: string; won: boolean };
  /** a floor hazard hurt `target` ("player" for the player); whoever owns its HP applies `damage` */
  hazardHit: HazardHit;
  chestBroken: { index: number; loot: Record<string, number> };
};

const FALLBACK = { biome: 'lungs', rooms: 2 };

/** Block-out run: walks the incursion's room list (data/world), locking doors until each room is cleared. */
export class RunScene extends BlockoutScene {
  readonly id = 'run' as const;
  label = 'Run';
  readonly events = new Emitter<RunEvents>();
  hooks: RunHooks = {};

  private world: WorldContent | null = null;
  private incursionId = '';
  private flow: RunFlow | null = null;
  private biome: BiomeDef | null = null;
  private view: RoomView | null = null;
  private runtime: RoomRuntime | null = null;
  private currentRig: CameraRig = { x: 0, y: 24, z: 20, lookAt: { x: 0, y: 0, z: 0 }, fov: 38 };
  private ending = false;
  /** loot from broken chests this run, added to the roll at the end */
  private chestLoot: Record<string, number> = {};

  protected background = () => '#1c1f24';
  protected rig = () => this.currentRig;

  protected build(params: SceneParams): void {
    if (!this.world) {
      const { world, errors } = loadWorld(worldFiles);
      if (!world) throw new Error(`data/world is invalid:\n${errors.map(formatWorldError).join('\n')}`);
      this.world = world;
    }
    this.incursionId = String(params.incursion ?? 'lungs');
    const inc = getMeta().incursions.get(this.incursionId);
    const biome = this.world.biomes.get(inc?.biome ?? FALLBACK.biome) ?? this.world.biomes.get(FALLBACK.biome)!;
    this.biome = biome;
    this.label = `Run: ${inc?.name ?? this.incursionId}`;
    this.flow = new RunFlow(planRun(biome, inc?.rooms ?? FALLBACK.rooms));
    this.ending = false;
    this.chestLoot = {};
    this.loadRoom();
  }

  /** Test/debug: where the run is. */
  state(): { room: string; index: number; total: number; locked: boolean } | null {
    if (!this.flow || !this.runtime) return null;
    return { room: this.flow.roomId, index: this.flow.index, total: this.flow.plan.length, locked: this.runtime.locked };
  }

  /** Test/debug: open the current room's doors as if every germ were dead. */
  debugClear(): void {
    this.runtime?.clear();
  }

  /**
   * A strike landed at (x, z): chip any breakable chest in reach. Combat calls this from the player's attack hits.
   * Returns how many chests broke (their loot is added to the run's haul).
   */
  hitChests(x: number, z: number, radius: number, damage = 1): number {
    return this.runtime?.hitChests(x, z, radius, damage).length ?? 0;
  }

  /** Test/debug: smash every chest in the room. */
  debugBreakChests(): void {
    for (const c of this.runtime?.room.chests ?? []) this.runtime!.hitChests(c.x, c.z, 0, c.hp);
  }

  /** Leave the run. Player death calls `finish(false)`; the boss room's exit calls `finish(true)`. */
  finish(won: boolean): void {
    if (this.ending) return;
    this.ending = true;
    this.hooks.onRoomEnd?.();
    this.events.emit('end', { incursion: this.incursionId, won });
    // Placeholder loot until pickups exist: roll the incursion's budget, then show the summary (nova's UI) and go home.
    const { town, ui } = this.ctx;
    const rolled = town.meta.incursions.has(this.incursionId) ? rollRunLoot(town.meta, this.incursionId) : {};
    const loot = { ...rolled };
    for (const [id, n] of Object.entries(this.chestLoot)) loot[id] = (loot[id] ?? 0) + n;
    ui.endRun({ incursion: this.incursionId, won, loot }, () => this.ctx.go('town'));
  }

  private loadRoom(): void {
    const flow = this.flow!;
    const biome = this.biome!;
    const room = this.world!.rooms.get(flow.roomId)!;
    this.view?.dispose();

    const runtime = new RoomRuntime(room);
    const view = new RoomView(room, biome);
    this.runtime = runtime;
    this.view = view;
    this.three.add(view.group);
    applyBiome(this.three, biome, this.ambient, this.sun);
    this.currentRig = roomCamera(room);
    this.applyRig();

    view.setLocked(true);
    runtime.events.on('doors', (locked) => view.setLocked(locked));
    runtime.events.on('cleared', () => this.events.emit('roomCleared', { index: flow.index }));
    runtime.events.on('chest', (b) => {
      view.breakChest(b.index);
      for (const [id, n] of Object.entries(b.loot)) this.chestLoot[id] = (this.chestLoot[id] ?? 0) + n;
      this.events.emit('chestBroken', { index: b.index, loot: b.loot });
    });
    runtime.events.on('hazard', (h) => this.events.emit('hazardHit', h));
    this.mover.reset(room.spawns.player.x, room.spawns.player.z);

    const start: RoomStart = {
      room,
      biome,
      runtime,
      enemySpawns: pickSpawns(room.spawns.enemies, room.enemyCount, Math.random),
      ...(room.spawns.boss ? { bossSpawn: room.spawns.boss } : {}),
      nodes: room.nodes,
      isBoss: flow.isBoss,
      index: flow.index,
      total: flow.plan.length,
    };
    this.hooks.onRoomStart?.(start);
    this.events.emit('roomStart', start);
  }

  override exit(): void {
    this.hooks.onRoomEnd?.();
    this.view?.dispose();
    this.view = null;
    this.runtime = null;
    this.ctx.prompt.show(null);
    super.exit();
  }

  update(dt: number): void {
    const rt = this.runtime;
    if (!rt || this.ending) return;
    const { halfX, halfZ } = rt.room.bounds;
    this.mover.step(dt, this.ctx.input.moveAxis(), { boxes: rt.colliders(), circles: [], halfX, halfZ });
    rt.stepHazards(dt, [{ id: 'player', x: this.mover.x, z: this.mover.z, radius: 0.4 }]);

    if (rt.locked && (this.hooks.enemiesAlive?.() ?? 0) <= 0) rt.clear();

    const door = rt.exitAt(this.mover.x, this.mover.z);
    if (!door) return;
    // Taking the exit: next room, or the run is won after the boss room.
    if (this.flow!.advance()) {
      this.hooks.onRoomEnd?.();
      this.loadRoom();
    } else {
      this.finish(true);
    }
  }
}
