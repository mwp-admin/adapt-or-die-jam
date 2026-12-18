import { Group, Vector3 } from 'three';
import { RunRenderer, wantsLowFx } from '../game/render/RunRenderer';
import { Emitter } from '../core/events';
import type { Character, ContentStore, Registry } from '../core';
import type { CombatWorld, FeelSink } from '../game/combat/CombatWorld';
import { HealthComponent } from '../game/combat/HealthComponent';
import { spawnGerm } from '../game/ai';
import type { PhysicsWorld } from '../game/physics/World';
import type { SceneParams } from '../app/SceneManager';
import { getMeta, rollDnaOffer, rollRunLoot } from '../meta';
import { DnaSystem, dropOnDeath } from '../game/dna/DnaSystem';
import { RunLoot } from '../game/run/RunLoot';
import { RigidbodyComponent } from '../game/RigidbodyComponent';
import {
  RoomRuntime, RoomView, RunFlow, applyBiome, exitZone, formatWorldError, loadWorld, pickSpawns, planRun, resolveRoom, worldFiles,
  type BiomeDef, type HazardHit, type RoomDef, type WorldContent,
} from '../world/rooms';
import { rectBox } from '../world/level/walls';
import type { ColliderShapes } from '../debug/ColliderOverlay';
import { generateLevel, LevelRuntime, LevelView, type LevelDef } from '../world/level';
import { BlockoutScene, type CameraRig } from './BlockoutScene';
import type { LiquidLookDef } from '../core/content/schema';
import { liquidLook } from '../game/render/Liquid';
import { rollPacks } from '../game/encounter/packs';
import { floorOk, placePacks } from './levelPacks';
import { layoutPack } from '../game/encounter/packs';
import { RunEncounter } from './RunEncounter';
import { RunSim } from './RunSim';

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
  /** the cell picked up resource drops (id -> amount, this step only) */
  lootPicked: Record<string, number>;
  /** the player took a DNA pick (an adaptation at `rank`, or a special in Q) */
  dnaPicked: { kind: 'adaptation' | 'special'; id: string; rank: number };
};

const FALLBACK = { biome: 'lungs', rooms: 2 };
/** Seconds between the player's death and the summary (lets the die skill play). */
const DEATH_DELAY = 1.2;

const rectOf = (b: { halfX: number; halfZ: number }) => ({ x0: -b.halfX, x1: b.halfX, z0: -b.halfZ, z1: b.halfZ });

/** Block-out run: walks the incursion's room list (data/world), locking doors until each room is cleared. */
export class RunScene extends BlockoutScene {
  readonly id = 'run' as const;
  label = 'Run';
  readonly events = new Emitter<RunEvents>();
  hooks: RunHooks = {};
  /** Spawn the incursion's encounter (data/encounters) in each room. Tests that drive the room by hand switch it off. */
  encounters = true;
  /** Offer a DNA pick (1 of 3) whenever the DNA meter fills. Tests that don't want the panel switch it off. */
  dnaOffers = true;
  /** Germ sandbox (`go('run', { sandbox: true })`): no encounter, no DNA offer, doors open. Spawn by id with `spawnNearPlayer`. */
  sandbox = false;
  /** Where shake/vfx/fx/sfx go (the renderer, audio). Set before entering the run; silent by default. */
  feel?: FeelSink;

  private world: WorldContent | null = null;
  private incursionId = '';
  /** the boss rolled for this visit (Town.bossFor), shown on the card before Go */
  private bossId: string | undefined;
  /** the incursion's room features (undefined = all on, for runs without an incursion def) */
  private features: readonly string[] | undefined;
  private flow: RunFlow | null = null;
  private biome: BiomeDef | null = null;
  private view: RoomView | null = null;
  private runtime: RoomRuntime | null = null;
  /** GDD 0.7: the run is one generated level (when the incursion has `level`); null = the old room-by-room run */
  private level: LevelDef | null = null;
  private lrt: LevelRuntime | null = null;
  private lview: LevelView | null = null;
  /** debug: frame the whole level from above (screenshots, the level map) */
  overview = false;
  /** set before entering the run to replay a level (tests, debug) */
  levelSeed: number | undefined;
  /** play the old room-by-room run even if the incursion has a `level` (the room kit's own tests) */
  legacyRooms = false;
  private overviewCam: CameraRig | null = null;
  private ending = false;
  private sim: RunSim | null = null;
  private lastRender = 0;
  private devKeys: (() => void) | null = null;
  private deathTimer = -1;
  private encounter: RunEncounter | null = null;
  /** loot from broken chests this run, added to the haul at the end */
  private chestLoot: Record<string, number> = {};
  /** DNA on the floor + the meter toward the next pick */
  private dna!: DnaSystem;
  /** the incursion's resource budget, dropping out of the germs and collected by walking into it */
  private loot!: RunLoot;
  /** a germ died this tick: the DNA offer waits a beat (tuning/dna.json offer.afterDeath) so the kill reads first */
  private killedNow = false;

  protected background = () => '#1c1f24';
  protected bounds = () => (this.level ? this.level.bounds : this.runtime ? rectOf(this.runtime.room.bounds) : null);
  protected override overviewRig = () => this.overviewCam;
  protected override shakeOffset(): Vector3 {
    return this.sim?.shakeOffset ?? super.shakeOffset();
  }

  protected build(params: SceneParams): void {
    if (!this.world) {
      const { world, errors } = loadWorld(worldFiles);
      if (!world) throw new Error(`data/world is invalid:\n${errors.map(formatWorldError).join('\n')}`);
      this.world = world;
    }
    this.incursionId = String(params.incursion ?? 'lungs');
    this.bossId = this.ctx.town.bossFor(this.incursionId) ?? undefined;
    this.sandbox = params.sandbox === true;
    const inc = getMeta().incursions.get(this.incursionId);
    const biome = this.world.biomes.get(inc?.biome ?? FALLBACK.biome) ?? this.world.biomes.get(FALLBACK.biome)!;
    this.biome = biome;
    this.features = inc ? inc.features : undefined;
    this.label = `Run: ${inc?.name ?? this.incursionId}`;
    this.flow = new RunFlow(planRun(biome, inc?.rooms ?? FALLBACK.rooms));
    this.level = inc?.level && !this.legacyRooms ? generateLevel(this.world, biome.id, inc.level, this.features, Number(params.seed ?? this.levelSeed ?? Math.floor(Math.random() * 2 ** 32))) : null;
    this.ctx.ui.closeAll();
    this.ctx.ui.hud.setRun(true); // HUD counts this run's haul and shows the DNA meter, whichever way we got here
    this.ending = false;
    this.deathTimer = -1;
    this.chestLoot = {};
    const meta = this.ctx.town.meta;
    const colors: Record<string, string> = {};
    for (const r of meta.resources.values()) colors[r.id] = r.color;
    this.dna = new DnaSystem(() => this.sim!.game.store.content.tuning.dna);
    const budget = meta.incursions.has(this.incursionId) ? rollRunLoot(meta, this.incursionId) : {};
    this.loot = new RunLoot(budget, this.level ? 1 : Math.max(1, this.flow.plan.length - 1), Math.random, colors);
    this.player.visible = false; // the sim draws the player
    this.sim?.dispose();
    const simGroup = new Group();
    this.three.add(simGroup);
    this.sim = new RunSim(
      simGroup,
      { camera: () => this.camera, mouse: () => this.ctx.input.mouse, element: this.ctx.renderer.domElement },
      { x: 0, z: 0 },
      this.feel,
      this.ctx.town.weapon(),
      new RunRenderer(this.three, { lowfx: wantsLowFx(location.search, this.ctx.renderer), screenCanvas: this.ctx.renderer.domElement, ...(this.feel ? { sfx: this.feel.sfx } : {}) }),
    );
    this.ctx.ui.slots.set('special', null);
    // Puddles that hatch (a zone with `hatch`): the hatchlings join the fight and the room is not clear until they are dead.
    this.hatchlings.clear();
    this.sim.game.combat.transients.hatcher = (who, x, z) => {
      if ((this.encounter?.alive() ?? 0) > 0) this.hatchlings.add(this.spawnGerm(who, x, z));
    };
    this.addDevKeys();
    this.sim.player.ch.events.on('death', () => (this.deathTimer = DEATH_DELAY));
    this.sim.player.ch.events.on('strike', (st) => {
      // the swept disc of the strike: a full ring is centred on the player, a sector on its middle
      const mid = st.arc >= 360 ? 0 : st.radius * 0.5;
      this.hitChests(st.pos.x + st.dir.x * mid, st.pos.z + st.dir.z * mid, st.radius * (st.arc >= 360 ? 1 : 0.6));
    });
    this.encounter?.dispose();
    const layer = new Group();
    this.three.add(layer);
    this.encounter = new RunEncounter(this, layer, this.sim.game.store, this.incursionId, inc?.threat ?? 1, this.bossId);
    if (this.level) this.loadLevel();
    else this.loadRoom();
  }

  /** The combat world, physics world, registry and store of this run (null outside it). Spawn germs with `spawnGerm(def, store, registry, world, at, combat)` + `combat.add`. */
  get game(): { combat: CombatWorld; world: PhysicsWorld; registry: Registry; store: ContentStore } | null {
    const g = this.sim?.game;
    return g && this.sim ? { combat: g.combat, world: this.sim.world, registry: g.registry, store: g.store } : null;
  }

  /** The player character and where they stand (null outside a run). */
  playerState(): { ch: Character; x: number; z: number; hp: number; maxHp: number } | null {
    if (!this.sim) return null;
    const { hp, maxHp } = this.sim.hp;
    return { ch: this.sim.player.ch, ...this.sim.position(), hp, maxHp };
  }

  /** Germs hatched from puddles this room (the encounter does not count them). */
  private hatchlings = new Set<Character>();

  /** Spawn the germ `id` (a characters/ file) at (x, z), registered in the combat world. */
  spawnGerm(id: string, x: number, z: number): Character {
    const g = this.sim!.game;
    const def = g.store.content.characters.get(id);
    if (!def) throw new Error(`spawnGerm: no character "${id}"`);
    const ch = spawnGerm(def, g.store, g.registry, this.sim!.world, new Vector3(x, 0, z), g.combat).ch;
    const rb = ch.get(RigidbodyComponent);
    const boss = def.tags.includes('boss');
    // Every germ leaves DNA; a planned germ of a combat room also leaves its slice of the run's resource budget.
    dropOnDeath(this.dna, ch, def, () => rb.position);
    ch.events.on('death', () => {
      this.killedNow = true;
      if (!boss && !this.sandbox) this.loot.kill(rb.position);
    });
    // The incursion's boss drives the HP bar (bossStart/bossHp/bossPhase/bossDead on its events).
    if ((this.bossId ?? g.store.content.encounters.get(this.incursionId)?.boss) === id || (this.sandbox && g.store.content.bosses.has(id))) this.ctx.ui.bossBar.track({ on: (type, cb) => ch.events.on(type, cb) });
    return ch;
  }

  /** Sandbox/debug: spawn `id` `dist` m in front of the player (facing), or beside them if that is outside the room. */
  spawnNearPlayer(id: string, dist = 5): Character {
    const p = this.sim!.position();
    const f = this.sim!.facing();
    const len = Math.hypot(f.x, f.z) || 1;
    return this.spawnGerm(id, p.x + (f.x / len) * dist, p.z + (f.z / len) * dist);
  }

  /** Sandbox/debug: remove every germ (and boss) still in play. */
  killAllGerms(): number {
    const g = this.sim?.game;
    if (!g) return 0;
    const germs = [...g.combat.characters].filter((c) => c !== this.sim!.player.ch && c.defId !== 'player');
    for (const c of germs) this.sim!.removeCharacter(c);
    this.ctx.ui.bossBar.detach();
    return germs.length;
  }

  /** Test/debug: kill every living germ for real (death reaction, drops, encounter counts it), unlike `killAllGerms`. Returns how many. */
  slayAllGerms(): number {
    const g = this.sim?.game;
    if (!g) return 0;
    let n = 0;
    for (const c of [...g.combat.characters]) {
      if (c === this.sim!.player.ch) continue;
      const hp = c.find(HealthComponent);
      if (hp?.alive && hp.damage(1e9, { source: null, dir: { x: 0, z: 0 }, tags: ['debug'], stagger: false }) > 0) n++;
    }
    return n;
  }

  /** Take a germ out of the world (the room ended with it alive). */
  despawn(ch: Character): void {
    this.sim?.removeCharacter(ch);
  }

  /** The fight, for tests and the debug panel (null outside a run). */
  get fight(): RunSim | null {
    return this.sim;
  }

  /** `?dev`: keys 1/2/3 swap sword/spear/bow mid-run, for feel tuning (the Armory is the real way). */
  private addDevKeys(): void {
    this.devKeys?.();
    this.devKeys = null;
    if (!/[?&]dev\b/.test(location.search)) return;
    const onKey = (e: KeyboardEvent) => {
      const id = { Digit1: 'sword', Digit2: 'spear', Digit3: 'bow' }[e.code];
      const w = id && getMeta().weapons.get(id);
      if (w) this.sim?.equip(w);
    };
    window.addEventListener('keydown', onKey);
    this.devKeys = () => window.removeEventListener('keydown', onKey);
  }

  /** The solids the player's rigidbody really collides with (the physics world), and the level's floors. */
  override colliderShapes(): ColliderShapes | null {
    const world = this.sim?.world;
    if (!world) return null;
    const boxes = world.boxes.map((b) => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2, hx: (b.max.x - b.min.x) / 2, hz: (b.max.z - b.min.z) / 2 }));
    const floors = this.level?.floors.map(rectBox);
    return { boxes, ...(floors ? { floors } : {}) };
  }

  /** Test/debug: put the player at (x, z). */
  teleport(x: number, z: number): void {
    this.sim?.teleport(x, z);
    this.mover.reset(x, z);
    this.snapCamera();
  }

  /** Test/debug: where the run is. */
  state(): { room: string; index: number; total: number; locked: boolean } | null {
    if (this.level && this.lrt) {
      const path = this.level.chambers.filter((c) => c.onPath);
      return { room: this.lrt.chamber?.id ?? 'corridor', index: path.findIndex((c) => c.id === this.lrt!.chamber?.id), total: path.length, locked: this.lrt.sealed && !this.lrt.cleared };
    }
    if (!this.flow || !this.runtime) return null;
    return { room: this.flow.roomId, index: this.flow.index, total: this.flow.plan.length, locked: this.runtime.locked };
  }

  /** Test/debug: open the current room's doors as if every germ were dead. */
  debugClear(): void {
    this.lrt?.clear();
    this.runtime?.clear();
  }

  /** Test/debug: the middle of the current room's exit zone, to teleport into instead of walking there. */
  debugExitPoint(): { x: number; z: number } | null {
    if (this.level) return { x: this.level.exitPad.x, z: this.level.exitPad.z };
    const rt = this.runtime;
    const door = rt?.room.doors.find((d) => d.role === 'exit');
    if (!rt || !door) return null;
    const { x, z } = exitZone(rt.room, door);
    return { x, z };
  }

  /**
   * A strike landed at (x, z): chip any breakable chest in reach. Combat calls this from the player's attack hits.
   * Returns how many chests broke (their loot is added to the run's haul).
   */
  hitChests(x: number, z: number, radius: number, damage = 1): number {
    return (this.lrt ?? this.runtime)?.hitChests(x, z, radius, damage).length ?? 0;
  }

  /**
   * The DNA offer: roll up to 3 picks from the town's pools, show them, apply the one taken (adaptation = `grant`, so rank-ups
   * too; special = into Q, replacing the old one). The fight is frozen while the panel is up. False = nothing to offer.
   */
  offerDna(): boolean {
    const sim = this.sim;
    if (!sim || this.ending) return false;
    const { town, ui } = this.ctx;
    const { adaptations } = sim.game.store.content;
    // Unknown or never-offered adaptations count as maxed, so a blueprint pointing at a missing file can't crash the run.
    const maxRank = (id: string) => {
      const def = adaptations.get(id);
      return def && def.offered ? def.maxRank : 0;
    };
    const choices = rollDnaOffer(town, { owned: sim.adaptations.owned(), maxRank, special: sim.special });
    return ui.openDnaOffer(choices, { adaptation: (id) => adaptations.get(id) }, (c) => {
      if (c.kind === 'special') {
        sim.setSpecial(c.id);
        ui.slots.set('special', { name: ui.dnaName(c) });
      } else {
        sim.adaptations.grant(c.id);
      }
      this.events.emit('dnaPicked', { kind: c.kind, id: c.id, rank: c.rank });
    });
  }

  /** Magnet and collect the floor drops; a full DNA meter opens the pick (the fight freezes while it is up). */
  private stepDrops(dt: number, x: number, z: number): void {
    const sim = this.sim!;
    const tune = sim.game.store.content.tuning.dna;
    const at = { x, y: 0.5, z };
    if (this.dna.step(dt, at) > 0) sim.dnaLanded();
    const got = this.loot.step(dt, at, tune);
    if (Object.keys(got).length) this.events.emit('lootPicked', got);
    const dying = this.killedNow;
    this.killedNow = false;
    if (this.dna.pending > 0 && this.dna.offerReady(dt, dying) && this.dnaOffers && !this.sandbox) {
      this.dna.consume(); // an empty pool (no adaptation built yet) skips the pick rather than asking again every tick
      this.offerDna();
    }
  }

  /** The DNA meter for the HUD: 0..1 fill toward the next pick, picks taken, DNA eaten. */
  dnaMeter(): { fill: number; taken: number; collected: number } {
    return { fill: this.dna.fill, taken: this.dna.taken, collected: this.dna.collected };
  }

  /** What the cell has picked up this run (resource id -> amount). */
  haul(): Readonly<Record<string, number>> {
    return this.loot.haul;
  }

  /** What lies on the floor now: DNA orbs and resource drops (tests, debug). */
  floorDrops(): { dna: number; loot: number } {
    return { dna: this.dna.drops.length, loot: this.loot.drops.length };
  }

  /** Test/debug: kill every germ in play (they drop as if the player had killed them). Returns how many. */
  debugKillGerms(): number {
    const g = this.sim?.game;
    if (!g) return 0;
    let n = 0;
    for (const c of [...g.combat.characters]) {
      if (c === this.sim!.player.ch) continue;
      c.find(HealthComponent)?.damage(1e6, { source: null, dir: { x: 0, z: 0 }, tags: ['debug'], stagger: false });
      n++;
    }
    return n;
  }

  /** Test/debug: eat `n` DNA at once (a full meter opens the pick on the next tick). */
  debugAddDna(n: number): void {
    this.dna.add(n);
  }

  /** Test/debug: the player dies now (the summary follows after the death animation). */
  debugKillPlayer(): void {
    const hp = this.sim?.hp;
    hp?.damage(hp.maxHp * 100, { source: null, dir: { x: 0, z: 0 }, tags: ['self'], stagger: true });
  }

  /** Test/debug: smash every chest in the room. */
  debugBreakChests(): void {
    for (const c of this.level?.chests ?? this.runtime?.room.chests ?? []) (this.lrt ?? this.runtime)!.hitChests(c.x, c.z, 0, c.hp);
  }

  /** Leave the run. Player death calls `finish(false)`; the boss room's exit calls `finish(true)`. */
  finish(won: boolean): void {
    if (this.ending) return;
    this.ending = true;
    this.encounter?.end();
    this.ctx.ui.bossBar.detach();
    this.hooks.onRoomEnd?.();
    this.events.emit('end', { incursion: this.incursionId, won });
    // What the cell picked up is the haul (a death keeps part of it, Town.finishRun); then the summary (nova's UI) and home.
    const { ui } = this.ctx;
    const loot = { ...this.loot.haul };
    for (const [id, n] of Object.entries(this.chestLoot)) loot[id] = (loot[id] ?? 0) + n;
    ui.endRun({ incursion: this.incursionId, won, loot, ...(this.bossId ? { boss: this.bossId } : {}) }, () => this.ctx.go('town'));
  }

  /** GDD 0.7: build the generated level, put the player at its entrance, place the germ packs. No waves, no door locks. */
  private loadLevel(): void {
    const level = this.level!;
    const biome = this.biome!;
    this.view?.dispose();
    this.view = null;
    this.runtime = null;
    this.lview?.dispose();
    const rt = new LevelRuntime(level);
    const view = new LevelView(level, biome, this.acidLook());
    this.lrt = rt;
    this.lview = view;
    this.three.add(view.group);
    applyBiome(this.three, biome, this.ambient, this.sun);
    rt.syncPhysics(this.sim!.world);
    rt.events.on('sealed', () => {
      view.setSealed(true);
      rt.syncPhysics(this.sim!.world);
      this.startBoss();
    });
    rt.events.on('cleared', () => {
      view.setCleared(true);
      this.events.emit('roomCleared', { index: this.level!.chambers.filter((c) => c.onPath).length - 1 });
      if (!this.sandbox) {
        this.loot.clear(this.sim!.position3());
        this.dna.vacuum = true;
      }
    });
    rt.events.on('chest', (b) => {
      view.breakChest(b.index);
      rt.syncPhysics(this.sim!.world);
      for (const [id, n] of Object.entries(b.loot)) this.chestLoot[id] = (this.chestLoot[id] ?? 0) + n;
      this.events.emit('chestBroken', { index: b.index, loot: b.loot });
    });
    rt.events.on('hazard', (h) => {
      if (h.target === 'player') this.sim!.hp.damage(h.damage, { source: null, dir: { x: 0, z: 0 }, tags: ['hazard'], stagger: false });
      this.events.emit('hazardHit', h);
    });
    this.teleport(level.playerSpawn.x, level.playerSpawn.z);
    this.planPacks();
    this.dna.vacuum = false;
    if (this.sandbox) rt.clear();
  }

  /** The boss chamber sealed behind the player: the boss fight (the encounter's boss room, alone at the boss spawn). */
  private startBoss(): void {
    const level = this.level!;
    const boss = level.chambers.find((c) => c.kind === 'boss')!;
    const adds = level.slots.filter((s) => s.chamber === boss.id);
    const start: RoomStart = {
      room: { id: boss.template, kind: 'boss' } as RoomDef,
      biome: this.biome!,
      runtime: this.runtime as unknown as RoomRuntime,
      enemySpawns: adds,
      bossSpawn: level.bossSpawn,
      nodes: level.nodes.filter((n) => n.chamber === boss.id),
      isBoss: true,
      index: level.chambers.filter((c) => c.onPath).length - 1,
      total: level.chambers.filter((c) => c.onPath).length,
    };
    if (this.encounters && !this.sandbox) this.encounter?.start(start);
    this.hooks.onRoomStart?.(start);
    this.events.emit('roomStart', start);
  }

  /** The liquid look of acid hazards (data/tuning/liquid.json); none before the content is loaded. */
  private acidLook(): LiquidLookDef | undefined {
    const t = this.sim?.game.store.content.tuning.liquid;
    return t ? liquidLook(t, 'acid') : undefined;
  }

  /** vex's packs, rolled for this incursion and placed on the level; they wake as the player nears (RunEncounter.startPacks). */
  private planPacks(): void {
    const level = this.level!;
    if (!this.encounters || this.sandbox || !this.encounter) return;
    const { content } = this.sim!.game.store;
    const inc = getMeta().incursions.get(this.incursionId);
    const chambers = level.chambers.filter((c) => c.kind === 'combat' || c.kind === 'branch').length;
    const def = content.encounters.get(this.incursionId);
    const specs = rollPacks(content.characters, content.tuning.packs, { threat: inc?.threat ?? 1, packs: level.spec.packs ?? chambers, difficulty: inc?.threat ?? 1, ...(def ? { def } : {}) });
    const ok = floorOk(level);
    const placed = placePacks(level, specs, Math.random, def?.finale).map((p) => ({ ...p, germs: layoutPack(p.spec, p.at, content.tuning.packs, Math.random, ok) }));
    this.encounter.startPacks(placed);
    this.loot.startRoom(this.encounter.packGerms);
  }

  /** Debug overview: frame the whole level from above; otherwise the base class's follow camera runs. */
  private updateOverview(): void {
    const level = this.level;
    if (!level || !this.overview) {
      this.overviewCam = null;
      return;
    }
    const b = level.bounds;
    const h = Math.max((b.x1 - b.x0) * 0.95, (b.z1 - b.z0) * 1.5);
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    this.overviewCam = { x: cx, y: h, z: cz + h * 0.35, lookAt: { x: cx, y: 0, z: cz }, fov: 38 };
    this.three.fog = null;
    this.camera.far = 1000;
  }

  private loadRoom(): void {
    const flow = this.flow!;
    const biome = this.biome!;
    const room = resolveRoom(this.world!.rooms.get(flow.roomId)!, this.features);
    this.view?.dispose();

    const runtime = new RoomRuntime(room);
    const view = new RoomView(room, biome, this.acidLook());
    this.runtime = runtime;
    this.view = view;
    this.three.add(view.group);
    applyBiome(this.three, biome, this.ambient, this.sun);

    view.setLocked(true);
    runtime.syncPhysics(this.sim!.world);
    runtime.events.on('doors', (locked) => {
      view.setLocked(locked);
      runtime.syncPhysics(this.sim!.world);
    });
    runtime.events.on('cleared', () => {
      this.events.emit('roomCleared', { index: flow.index });
      if (!this.sandbox) {
        this.loot.clear(this.sim!.position3());
        this.dna.vacuum = true;
      }
    });
    runtime.events.on('chest', (b) => {
      view.breakChest(b.index);
      runtime.syncPhysics(this.sim!.world);
      for (const [id, n] of Object.entries(b.loot)) this.chestLoot[id] = (this.chestLoot[id] ?? 0) + n;
      this.events.emit('chestBroken', { index: b.index, loot: b.loot });
    });
    runtime.events.on('hazard', (h) => {
      if (h.target === 'player') this.sim!.hp.damage(h.damage, { source: null, dir: { x: 0, z: 0 }, tags: ['hazard'], stagger: false });
      this.events.emit('hazardHit', h);
    });
    this.teleport(room.spawns.player.x, room.spawns.player.z);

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
    if (this.encounters && !this.sandbox) this.encounter?.start(start);
    this.dna.vacuum = false;
    if (!flow.isBoss) this.loot.startRoom(this.encounter?.planned ?? 0);
    this.hooks.onRoomStart?.(start);
    this.events.emit('roomStart', start);
    if (this.sandbox) runtime.clear();
  }

  override exit(): void {
    this.devKeys?.();
    this.devKeys = null;
    this.encounter?.dispose();
    this.encounter = null;
    this.ctx.ui.bossBar.detach();
    this.hooks.onRoomEnd?.();
    this.sim?.dispose();
    this.sim = null;
    this.view?.dispose();
    this.view = null;
    this.runtime = null;
    this.lview?.dispose();
    this.lview = null;
    this.lrt = null;
    this.level = null;
    this.ctx.prompt.show(null);
    super.exit();
  }

  override render(alpha: number, aspect: number): void {
    const now = performance.now();
    const dt = this.lastRender ? Math.min(0.1, (now - this.lastRender) / 1000) : 0;
    this.lastRender = now;
    this.sim?.render(alpha, dt);
    if (this.sim) this.sim.drops(this.dna.drops, this.loot.drops, dt);
    this.view?.update(now / 1000);
    this.lview?.update(now / 1000);
    this.updateOverview();
    super.render(alpha, aspect);
  }

  /** One tick of a generated level: the fight, floor effects, packs waking, the boss seal, the exit pad. */
  private updateLevel(dt: number): void {
    const rt = this.lrt;
    const sim = this.sim;
    if (!rt || !sim || this.ending) return;
    if (this.ctx.ui.blocking) return;
    sim.step(dt);
    const cd = sim.specialCooldown();
    this.ctx.ui.slots.fill('special', cd.total > 0 ? cd.left / cd.total : 0);
    const { x, z } = sim.position();
    this.mover.reset(x, z);
    if (this.deathTimer >= 0) {
      this.deathTimer -= dt;
      if (this.deathTimer < 0) this.finish(false);
      return;
    }
    this.stepDrops(dt, x, z);
    this.ctx.ui.dna.set(this.dnaMeter());
    this.ctx.ui.hud.setHaul(this.haul());
    rt.stepHazards(dt, [{ id: 'player', x, z, radius: 0.4 }]);
    const floor = rt.floorAt(x, z, 0.4);
    if (floor.pushX !== 0 || floor.pushZ !== 0) sim.nudge(floor.pushX * dt, floor.pushZ * dt, rt.colliders(), 1e5, 1e5);
    rt.track(x, z);
    this.encounter?.update(dt);
    if (rt.sealed && !rt.cleared) {
      let hatched = 0;
      for (const h of this.hatchlings) if (h.find(HealthComponent)?.alive) hatched++;
      if ((this.encounter?.alive() ?? 0) + hatched + (this.hooks.enemiesAlive?.() ?? 0) <= 0) rt.clear();
    }
    if (rt.exitAt(x, z)) this.finish(true);
  }

  update(dt: number): void {
    if (this.level) return this.updateLevel(dt);
    const rt = this.runtime;
    const sim = this.sim;
    if (!rt || !sim || this.ending) return;
    // A panel or dialog is up: the fight freezes (PlayerInput listens to the window itself, so Input.blocked can't stop it).
    if (this.ctx.ui.blocking) return;
    sim.step(dt);
    const cd = sim.specialCooldown();
    this.ctx.ui.slots.fill('special', cd.total > 0 ? cd.left / cd.total : 0);
    const { x, z } = sim.position();
    this.mover.reset(x, z);
    if (this.deathTimer >= 0) {
      this.deathTimer -= dt;
      if (this.deathTimer < 0) this.finish(false);
      return;
    }
    this.stepDrops(dt, x, z);
    this.ctx.ui.dna.set(this.dnaMeter());
    this.ctx.ui.hud.setHaul(this.haul());
    rt.stepHazards(dt, [{ id: 'player', x, z, radius: 0.4 }]);
    const floor = rt.floorAt(x, z, 0.4);
    if (floor.pushX !== 0 || floor.pushZ !== 0) {
      const { halfX, halfZ } = rt.room.bounds;
      sim.nudge(floor.pushX * dt, floor.pushZ * dt, rt.colliders(), halfX, halfZ);
    }

    this.encounter?.update(dt);
    let hatched = 0;
    for (const h of this.hatchlings) if (h.find(HealthComponent)?.alive) hatched++;
    if (rt.locked && (this.encounter?.alive() ?? 0) + hatched + (this.hooks.enemiesAlive?.() ?? 0) <= 0) rt.clear();

    const door = rt.exitAt(x, z);
    if (!door) return;
    // Taking the exit: next room, or the run is won after the boss room.
    if (this.flow!.advance()) {
      this.encounter?.end();
      this.hooks.onRoomEnd?.();
      this.loadRoom();
    } else {
      this.finish(true);
    }
  }
}
