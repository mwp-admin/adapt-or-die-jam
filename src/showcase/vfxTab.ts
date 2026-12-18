// VFX tab: owned by echo. One button per effect in `vfx` of public/samples/showcase.json, played with the game's own
// Fx / Particles / Smear on the stage, at game scale, between the block-out player and a germ stand-in.
// An effect is a timed list of steps (data, see VfxEntry); this file only knows how to fire each kind of step.
import * as THREE from 'three';
import afterimage from '../../data/tuning/afterimage.json';
import impactTuning from '../../data/tuning/impact.json';
import killpop from '../../data/tuning/killpop.json';
import particlesTuning from '../../data/tuning/particles.json';
import readability from '../../data/tuning/readability.json';
import smearTuning from '../../data/tuning/smear.json';
import telegraph from '../../data/tuning/telegraph.json';
import { ActionController, type Action } from '../core/actions';
import { Character } from '../core/character';
import type { ParticlesTuning, ReadabilityTuning, SmearTuning } from '../core/content/schema';
import { Fx } from '../game/render/Fx';
import { Particles } from '../game/render/Particles';
import { Shockring } from '../game/render/Shockring';
import { Smear } from '../game/render/Smear';
import './echo.css';
import type { Tab } from './tabs';

type Who = 'germ' | 'player';

export interface Step {
  /** seconds from the start; `every` + `n` repeat the step */
  t?: number;
  every?: number;
  n?: number;
  /** emit: a particle recipe; smear: a swing arc; hit/hurt: the germ/player flash + numbers; fx: a named Fx look; kill: gibs + pop; dash: the player runs at the germ; lob: a shot flies and lands */
  do: 'emit' | 'ring' | 'smear' | 'hit' | 'hurt' | 'fx' | 'kill' | 'dash' | 'lob';
  recipe?: string;
  name?: string;
  style?: string;
  at?: Who | 'mid' | 'floor';
  who?: Who;
  /** aim the burst: along the player -> germ line (`fwd`) or back (`back`) */
  dir?: 'fwd' | 'back';
  color?: string;
  scale?: number;
  height?: number;
  amount?: number;
  /** hit: the impact weight (else the damage picks it) */
  weight?: 'light' | 'heavy' | 'finisher' | 'boss';
  radius?: number;
  arc?: number;
  /** fx telegraph: shape (arc | circle | ring | rect) and its sizes */
  shape?: string;
  inner?: number;
  outer?: number;
  length?: number;
  width?: number;
  dist?: number;
  time?: number;
  land?: string[];
  tick?: string;
}

export interface VfxEntry {
  id: string;
  name: string;
  group?: string;
  /** the concept frame this effect is judged against (path under the site base), shown next to the playing effect */
  concept?: string;
  note?: string;
  /** how long one play lasts (s); loop restarts after it */
  dur: number;
  /** the germ stand-in's colour, size (radius) and distance from the player */
  germ?: string;
  size?: number;
  gap?: number;
  /** no germ stand-in (effects that are about the cell alone) */
  noGerm?: boolean;
  steps: Step[];
  /** show the button but say "coming" */
  coming?: boolean;
}

const GERM_HOME = new THREE.Vector3();

export const vfxTab: Tab = {
  id: 'vfx',
  label: 'VFX',
  mount(panel, stage, data) {
    const list = data.vfx as VfxEntry[];
    const scene = stage.scene;
    const right = stage.right.clone();
    const yaw = Math.atan2(right.x, right.z);
    const player = stage.player;
    const home = player.position.clone();
    const homeYaw = player.rotation.y;
    player.rotation.y = yaw; // the cell faces screen-right, where the germ stands

    const particles = new Particles(scene, particlesTuning as unknown as ParticlesTuning);
    const smear = new Smear(scene, () => smearTuning as unknown as SmearTuning, { particles, textureUrl: `${import.meta.env.BASE_URL}vfx/slash_ribbons.png` });
    const ring = new Shockring(scene);
    const fx = new Fx(scene, {
      particles,
      killPop: () => killpop as never,
      impact: () => impactTuning as never,
      ribbon: (name, at, length, yaw, color) => smear.spawn(name, at, length, 0, yaw, color),
      telegraph: () => telegraph as never,
      afterimage: () => afterimage as never,
      hitFlash: () => (readability as unknown as ReadabilityTuning).hitFlash,
      light: true,
    });
    fx.warm(stage.renderer, stage.iso.camera);

    // the germ stand-in: a squash group like the game's bodies, a sphere in the family colour with a face dot
    const germ = new THREE.Group();
    const squash = new THREE.Group();
    germ.userData.squash = squash;
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshStandardMaterial({ color: '#7ed321', roughness: 0.45 }));
    body.position.y = 1;
    body.castShadow = true;
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshStandardMaterial({ color: '#241020' }));
    eye.position.set(0, 1.15, 0.9);
    squash.add(body, eye);
    germ.add(squash);
    scene.add(germ);
    const germCh = new Character('germ');
    // a telegraph vanishes when its character's action changes: a stand-in action lets a new effect cut a wind-up still running
    const germAc = germCh.add(new ActionController());
    const windup = (): Action => ({ id: 'showcase_windup', priority: 1, interruptible: false, done: false, start() {}, update() {}, end() {} });
    const playerCh = new Character('player');
    fx.bind(germCh, germ);
    fx.bind(playerCh, player);

    const pos = (who: Who): THREE.Vector3 => (who === 'germ' ? germ.position : player.position);
    const place = (e: VfxEntry | undefined): void => {
      const size = e?.size ?? 0.5;
      GERM_HOME.copy(right).multiplyScalar(e?.gap ?? 2.6);
      germ.position.copy(GERM_HOME);
      germ.rotation.y = yaw + Math.PI;
      germ.scale.setScalar(size / 1);
      germ.visible = !e?.noGerm;
      (body.material as THREE.MeshStandardMaterial).color.set(e?.germ ?? '#7ed321');
      fx.bind(germCh, germ); // re-binding also restores what a kill left on the body
      fx.bind(playerCh, player);
      player.position.copy(home);
    };
    place(undefined);

    // ---- playback state ----
    let cur: VfxEntry | null = null;
    let steps: Step[] = [];
    let t = 0;
    let playing = false;
    let loop = false;
    let slow = false;
    const lobs: { from: THREE.Vector3; to: THREE.Vector3; age: number; time: number; s: Step }[] = [];
    const puddles: { at: THREE.Vector3; age: number; time: number; recipe: string; next: number }[] = [];
    let dashing: { age: number; time: number; dist: number } | null = null;

    const expand = (e: VfxEntry): Step[] => {
      const out: Step[] = [];
      for (const s of e.steps) {
        const n = s.n ?? 1;
        for (let i = 0; i < n; i++) out.push({ ...s, t: (s.t ?? 0) + i * (s.every ?? 0) });
      }
      return out.sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
    };

    const where = (s: Step): THREE.Vector3 => {
      const a = s.at ?? 'germ';
      const p = a === 'mid' ? player.position.clone().lerp(germ.position, 0.5) : pos(a === 'floor' ? 'germ' : a).clone();
      p.y = s.height ?? 0;
      return p;
    };
    const aim = (s: Step): { x: number; z: number } | undefined => (s.dir ? { x: right.x * (s.dir === 'back' ? -1 : 1), z: right.z * (s.dir === 'back' ? -1 : 1) } : undefined);

    const fire = (s: Step): void => {
      const target = s.who === 'player' ? playerCh : germCh;
      switch (s.do) {
        case 'emit':
          particles.emit(s.recipe!, where(s), { dir: aim(s), color: s.color ?? cur?.germ, scale: s.scale });
          break;
        case 'ring': {
          // an area slam: the floor ring at the real radius, and the particle recipe scaled to it
          const radius = s.radius ?? 3.2;
          const at = { x: player.position.x, y: 0.02, z: player.position.z };
          ring.spawn(at, radius, s.color);
          particles.emit(s.recipe ?? 'slam', at, { color: s.color, scale: radius / 3.2 });
          break;
        }
        case 'smear': {
          const radius = s.radius ?? 2.2;
          const at = { x: player.position.x, y: 0.1, z: player.position.z };
          particles.emit('swing_burst', { x: at.x + right.x * radius * 0.6, y: at.y, z: at.z + right.z * radius * 0.6 }, { dir: { x: right.x, z: right.z }, color: s.color, scale: Math.max(0.7, radius / 2) });
          smear.spawn(s.style ?? 'arc_right', at, radius, s.arc ?? 110, yaw, s.color);
          break;
        }
        case 'hit':
          fx.hit(germCh, { amount: s.amount ?? 12, dir: { x: right.x, z: right.z }, onPlayer: false, quiet: false, weight: s.weight });
          break;
        case 'hurt':
          fx.hit(playerCh, { amount: s.amount ?? 8, dir: { x: -right.x, z: -right.z }, onPlayer: true, quiet: false });
          break;
        case 'fx':
          if (s.name === 'telegraph' && s.who !== 'player') germAc.tryStart(windup(), { force: true });
          fx.play(s.name!, target, { duration: s.time, color: s.color, radius: s.radius, arc: s.arc, shape: s.shape, inner: s.inner, outer: s.outer, length: s.length, width: s.width });
          break;
        case 'kill':
          fx.hit(germCh, { amount: s.amount ?? 30, dir: { x: right.x, z: right.z }, onPlayer: false, quiet: true });
          fx.play('gibs', germCh, { color: s.color ?? cur?.germ });
          fx.play('kill_pop', germCh, {});
          germ.visible = false;
          break;
        case 'dash':
          dashing = { age: 0, time: s.time ?? 0.22, dist: s.dist ?? 4 };
          break;
        case 'lob': {
          const to = player.position.clone().addScaledVector(right, 0.9);
          lobs.push({ from: germ.position.clone().setY(1.2), to, age: 0, time: s.time ?? 0.7, s });
          break;
        }
      }
    };

    const start = (e: VfxEntry): void => {
      cur = e;
      steps = expand(e);
      t = 0;
      playing = true;
      lobs.length = 0;
      puddles.length = 0;
      dashing = null;
      germAc.forceEnd();
      place(e);
    };

    let sink = 0;
    const off = stage.onFrame((rawDt) => {
      const dt = slow ? rawDt * 0.25 : rawDt;
      if (playing && cur) {
        const prev = t;
        t += dt;
        for (const s of steps) {
          const st = s.t ?? 0;
          if (st >= prev && st < t) fire(s);
        }
        if (t >= cur.dur) {
          if (loop) start(cur);
          else {
            playing = false;
            // let the tail finish, then put the germ back for the next try
            sink = 1.4;
          }
        }
      } else if (sink > 0) {
        sink -= dt;
        if (sink <= 0 && cur) place(cur);
      }
      if (dashing) {
        dashing.age += dt;
        const k = Math.min(1, dashing.age / dashing.time);
        player.position.copy(home).addScaledVector(right, dashing.dist * (1 - (1 - k) * (1 - k)));
        if (dashing.age < dashing.time + 0.35 && dashing.age >= dashing.time) player.position.lerp(home, (dashing.age - dashing.time) / 0.35);
        if (dashing.age >= dashing.time + 0.35) {
          player.position.copy(home);
          dashing = null;
        }
      }
      for (let i = lobs.length - 1; i >= 0; i--) {
        const l = lobs[i]!;
        l.age += dt;
        const k = Math.min(1, l.age / l.time);
        const p = l.from.clone().lerp(l.to, k);
        p.y += Math.sin(k * Math.PI) * 2.2;
        if (l.s.recipe) particles.emit(l.s.recipe, p, { color: l.s.color });
        if (k >= 1) {
          for (const r of l.s.land ?? []) particles.emit(r, { x: l.to.x, y: 0.1, z: l.to.z }, { color: l.s.color, scale: l.s.scale });
          if (l.s.tick) puddles.push({ at: l.to.clone(), age: 0, time: 3, recipe: l.s.tick, next: 0.3 });
          lobs.splice(i, 1);
        }
      }
      for (let i = puddles.length - 1; i >= 0; i--) {
        const p = puddles[i]!;
        p.age += dt;
        if (p.age >= p.next) {
          p.next += 0.45;
          particles.emit(p.recipe, { x: p.at.x, y: 0.1, z: p.at.z }, { scale: 1 });
        }
        if (p.age >= p.time) puddles.splice(i, 1);
      }
      fx.update(dt);
      smear.update(dt);
      ring.update(dt);
      particles.update(dt);
    });

    // ---- UI ----
    stage.setView('game', right.clone().multiplyScalar(1.3).setY(0.9));
    const bar = document.createElement('div');
    bar.className = 'sc-sticky';
    const row = document.createElement('div');
    row.className = 'sc-row';
    const mkToggle = (label: string, set: (on: boolean) => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.className = 'sc-btn';
      b.textContent = label;
      b.onclick = () => {
        const on = !b.classList.contains('on');
        b.classList.toggle('on', on);
        set(on);
      };
      return b;
    };
    row.append(
      mkToggle('Loop', (on) => (loop = on)),
      mkToggle('Slow 0.25×', (on) => (slow = on)),
    );
    const info = document.createElement('div');
    info.className = 'sc-note';
    info.textContent = 'Tap an effect. It plays between the cell and a germ stand-in, at game size.';
    // the concept frame to match, beside the live effect (hidden for effects without one)
    const ref = document.createElement('div');
    ref.className = 'fx-ref';
    ref.hidden = true;
    const refImg = document.createElement('img');
    refImg.alt = 'concept';
    const refCap = document.createElement('span');
    refCap.textContent = 'Concept';
    ref.append(refImg, refCap);
    bar.append(row, ref, info);
    panel.append(bar);

    const buttons = new Map<string, HTMLButtonElement>();
    let group = '';
    let grid: HTMLElement | null = null;
    for (const e of list) {
      if ((e.group ?? '') !== group || !grid) {
        group = e.group ?? '';
        const h = document.createElement('div');
        h.className = 'sc-h';
        h.textContent = group || 'Effects';
        grid = document.createElement('div');
        grid.className = 'sc-grid sc-vgrid';
        panel.append(h, grid);
      }
      const b = document.createElement('button');
      b.className = 'sc-btn sc-fxbtn';
      b.textContent = e.coming ? `${e.name} (coming)` : e.name;
      b.disabled = !!e.coming;
      b.onclick = () => {
        buttons.forEach((x, id) => x.classList.toggle('on', id === e.id));
        info.textContent = e.note ?? e.name;
        ref.hidden = !e.concept;
        if (e.concept) refImg.src = `${import.meta.env.BASE_URL}${e.concept}`;
        start(e);
      };
      buttons.set(e.id, b);
      grid.append(b);
    }
    if (!list.length) panel.append(Object.assign(document.createElement('div'), { className: 'sc-coming', textContent: 'VFX: coming' }));

    return () => {
      off();
      loop = false;
      playing = false;
      scene.remove(germ, particles.mesh);
      germ.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      fx.unbind(germCh);
      fx.unbind(playerCh);
      player.position.copy(home);
      player.rotation.y = homeYaw;
    };
  },
};
