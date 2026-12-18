import { CapsuleGeometry, type Group, Mesh, MeshStandardMaterial, type PerspectiveCamera, Plane, Raycaster, Vector2, Vector3 } from 'three';
import { type Adaptations, type Character, type CharacterDef, SlotController, num } from '../core';
import { bootGame, type Game } from '../game/boot';
import type { FeelSink } from '../game/combat/CombatWorld';
import { spawnGerm } from '../game/ai';
import { HealthComponent } from '../game/combat/HealthComponent';
import { stepCharacter } from '../game/combat/HitstopComponent';
import { MoverComponent } from '../game/MoverComponent';
import { PlayerInput } from '../game/input/PlayerInput';
import { type WeaponSlots, withLoadout } from '../game/loadout';
import { PhysicsWorld } from '../game/physics/World';
import { RigidbodyComponent } from '../game/RigidbodyComponent';
import { RunRenderer } from '../game/render/RunRenderer';
import { type Body, spawnCharacter } from '../game/spawn';
import { type Box, clampToBounds, pushOutOfBox } from './collide';

const GROUND = new Plane(new Vector3(0, 1, 0), 0);

/** Seconds a slain germ stays in the combat world (death reaction, kill fx) before it is taken out. */
export const CORPSE_SECONDS = 2.5;

/**
 * The fight inside a run: ivy's combat world, the physics world the room solids go into, the player character and a
 * body for every character in play: models via a RunRenderer, or block-out capsules without one (tests). RunScene owns one per run.
 */
export class RunSim {
  readonly game: Game;
  readonly world = new PhysicsWorld();
  readonly player: Body;
  private readonly group: Group;
  private readonly views = new Map<Character, Mesh>();
  private readonly ray = new Raycaster();
  private readonly hit = new Vector3();
  private mouse = new Vector2();
  /** the player's def for this run: a copy, so a DNA special in Q never leaks into the shared content */
  private readonly def: CharacterDef;
  private readonly look: RunRenderer | undefined;
  private readonly base: CharacterDef;
  private weapon: WeaponSlots | undefined;
  /** slain germs and the sim time they died, until `step` sweeps them out of the combat world */
  private readonly corpses = new Map<Character, number>();
  private clock = 0;

  constructor(
    group: Group,
    private readonly view: { camera: () => PerspectiveCamera; mouse: () => { x: number; y: number }; element: HTMLElement },
    at: { x: number; z: number },
    feel?: FeelSink,
    /** the weapon in the player's hands (data/meta/weapons): LMB combo, RMB secondary */
    weapon?: WeaponSlots,
    /** draws characters as models with animation and fx; without it they are capsules */
    look?: RunRenderer,
  ) {
    this.group = group;
    this.look = look;
    this.weapon = weapon;
    this.game = bootGame(look?.feel ?? feel);
    const { store, registry, combat } = this.game;
    look?.attach(this.game, this.world);
    combat.summoner = (who, x, z) => {
      const def = store.content.characters.get(who);
      return def ? spawnGerm(def, store, registry, this.world, new Vector3(x, 0, z), combat).ch : null;
    };
    const input = new PlayerInput({
      element: view.element,
      cameraYaw: () => 0, // the run camera is fixed, looking down -z
      cursorGround: () => this.cursorGround(),
    });
    const base = store.content.characters.get('player')!;
    this.base = base;
    this.def = weapon ? withLoadout(base, weapon) : { ...base, slots: { ...base.slots } };
    this.player = spawnCharacter(this.def, store, registry, input, this.world, new Vector3(at.x, 0, at.z), combat);
    combat.add(this.player.ch);
    input.clearStartPress();
  }

  /** The run's DNA adaptations (ranks, grant, revoke). */
  get adaptations(): Adaptations {
    return this.player.ad;
  }

  /** The skill id in the Q slot, or null. */
  get special(): string | null {
    return this.def.slots.special?.tap?.[0] ?? null;
  }

  /** Put `id` in the Q slot (replacing what was there), or empty it with null. The slot is read on the next press. */
  setSpecial(id: string | null): void {
    if (id) this.def.slots.special = { ...this.def.slots.special, tap: [id] };
    else delete this.def.slots.special;
  }

  /** Seconds until the Q special can be used again, and its full cooldown (for the HUD fill). */
  specialCooldown(): { left: number; total: number } {
    const id = this.special;
    if (!id) return { left: 0, total: 0 };
    const total = num(this.player.ad.skill(id).cooldown, {});
    return { left: this.player.ch.get(SlotController).cooldownLeft(id), total };
  }

  get hp(): HealthComponent {
    return this.player.ch.get(HealthComponent);
  }

  position(): { x: number; z: number } {
    const p = this.player.rb.position;
    return { x: p.x, z: p.z };
  }

  position3(): { x: number; y: number; z: number } {
    const p = this.player.rb.position;
    return { x: p.x, y: 0, z: p.z };
  }

  teleport(x: number, z: number): void {
    this.player.rb.teleport(new Vector3(x, 0, z));
  }

  /** Shift the player by (dx, dz) on top of their own movement (wind, currents), stopped by `boxes` and the room bounds. */
  nudge(dx: number, dz: number, boxes: readonly Box[], halfX: number, halfZ: number): void {
    const rb = this.player.rb;
    const r = rb.radius;
    let p = { x: rb.position.x + dx, z: rb.position.z + dz };
    for (const b of boxes) p = pushOutOfBox({ ...p, r }, b);
    p = clampToBounds({ ...p, r }, halfX, halfZ);
    // prevPosition moves too, so the render interpolation doesn't smear the shove
    rb.prevPosition.x += p.x - rb.position.x;
    rb.prevPosition.z += p.z - rb.position.z;
    rb.position.x = p.x;
    rb.position.z = p.z;
  }

  facing(): { x: number; z: number } {
    const f = this.player.ch.get(MoverComponent).facing;
    return { x: f.x, z: f.y };
  }

  /** One fixed tick: combat transients, then every character in tick order. */
  step(dt: number): void {
    const { combat } = this.game;
    combat.step(dt);
    for (const ch of [...combat.characters]) stepCharacter(ch, dt);
    this.clock += dt;
    this.sweepCorpses();
  }

  /** Slain germs leave the combat world `CORPSE_SECONDS` after dying, so a long run does not grow the set (and every per-tick scan of it). */
  private sweepCorpses(): void {
    for (const ch of this.game.combat.characters) {
      if (ch === this.player.ch || this.corpses.has(ch)) continue;
      if (ch.find(HealthComponent)?.alive === false) this.corpses.set(ch, this.clock);
    }
    for (const [ch, at] of this.corpses) {
      if (!this.game.combat.characters.has(ch)) this.corpses.delete(ch);
      else if (this.clock - at >= CORPSE_SECONDS) this.removeCharacter(ch);
    }
  }

  /** The weapon in hand changes: LMB combo + hold, RMB secondary + charged; the DNA special in Q stays. Takes effect at once. */
  equip(weapon: WeaponSlots): void {
    this.weapon = weapon;
    const { slots } = withLoadout(this.base, weapon, this.special ?? undefined);
    for (const k of Object.keys(this.def.slots) as (keyof typeof slots)[]) delete this.def.slots[k];
    Object.assign(this.def.slots, slots);
  }

  /** Draw the floor drops (DNA, resources); a no-op without a renderer. */
  drops(dna: Iterable<{ x: number; y: number; z: number; color?: string }>, loot: Iterable<{ x: number; y: number; z: number; color?: string }>, dt: number): void {
    this.look?.drops(dna, loot, dt);
  }

  /** DNA reached the cell (the pop). */
  dnaLanded(): void {
    const p = this.player.rb.position;
    this.look?.dnaLanded({ x: p.x, y: p.y + 0.9, z: p.z });
  }

  /** Where the camera is pushed by screen shake (zero without a renderer). */
  get shakeOffset(): Vector3 | null {
    return this.look?.shakeOffset ?? null;
  }

  /** Draw the characters at `alpha` between ticks; `dt` is real time since the last draw. */
  render(alpha: number, dt = 0): void {
    if (this.look) {
      this.look.camera = this.view.camera();
      this.look.render(alpha, dt);
      return;
    }
    const { characters } = this.game.combat;
    for (const ch of characters) {
      let m = this.views.get(ch);
      if (!m) {
        m = this.makeView(ch);
        this.views.set(ch, m);
        this.group.add(m);
      }
      const rb = ch.get(RigidbodyComponent);
      const x = rb.prevPosition.x + (rb.position.x - rb.prevPosition.x) * alpha;
      const y = rb.prevPosition.y + (rb.position.y - rb.prevPosition.y) * alpha;
      const z = rb.prevPosition.z + (rb.position.z - rb.prevPosition.z) * alpha;
      m.position.set(x, y + rb.height / 2, z);
      m.rotation.y = ch.get(MoverComponent).facingAngle;
      m.visible = ch.find(HealthComponent)?.alive ?? true;
    }
    // Drop views of characters that left the world.
    for (const [ch, m] of this.views) {
      if (characters.has(ch)) continue;
      this.group.remove(m);
      m.geometry.dispose();
      (m.material as MeshStandardMaterial).dispose();
      this.views.delete(ch);
    }
  }

  dispose(): void {
    this.look?.dispose();
    for (const ch of [...this.game.combat.characters]) this.removeCharacter(ch);
    for (const m of this.views.values()) {
      this.group.remove(m);
      m.geometry.dispose();
      (m.material as MeshStandardMaterial).dispose();
    }
    this.views.clear();
    this.group.removeFromParent();
  }

  /** Take a character out of play (room ended with it alive). */
  removeCharacter(ch: Character): void {
    this.corpses.delete(ch);
    this.game.combat.remove(ch);
  }

  /** The cursor projected on the ground, for mouse aim. */
  private cursorGround(): Vector3 | null {
    const m = this.view.mouse();
    this.mouse.set(m.x, m.y);
    this.ray.setFromCamera(this.mouse, this.view.camera());
    return this.ray.ray.intersectPlane(GROUND, this.hit);
  }

  private makeView(ch: Character): Mesh {
    const rb = ch.get(RigidbodyComponent);
    const def = this.game.store.content.characters.get(ch.defId);
    const color = (def?.model as { color?: string } | undefined)?.color ?? (ch === this.player.ch ? '#f2f4f8' : '#e5484d');
    const r = rb.radius;
    return new Mesh(new CapsuleGeometry(r, Math.max(0.01, rb.height - r * 2), 4, 12), new MeshStandardMaterial({ color }));
  }
}
