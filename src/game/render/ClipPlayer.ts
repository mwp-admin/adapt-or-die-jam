// Plays the skeletal clips a GLB carries (AnimationMixer), chosen from data (data/tuning/clips.json): locomotion
// (idle / run / air) when no skill runs, else the clip named for the skill (swing_1, dash, hurt, die...).
// Crossfades between them; an attack's clip is fitted to the skill's time. A body whose GLB has no clips never gets
// one of these, and a state without a clip keeps the locomotion clip: the procedural pose (Animator) always runs on top.
import * as THREE from 'three';
import type { ClipEntryDef, ClipsTuning, SkillDef } from '../../core/content/schema';

/** What the body is doing this frame. */
export interface ClipFrame {
  /** speed over the body's move speed, 0 = still */
  speed: number;
  grounded: boolean;
  /** the skill playing now, if any */
  skill: { id: string; def: SkillDef } | null;
}

/** The time a skill takes if its states have fixed durations (an expression duration makes it unknown), else null. */
export function skillTime(def: SkillDef): number | null {
  let t = 0;
  for (const s of def.states) {
    if (typeof s.duration !== 'number') return null;
    t += s.duration;
  }
  return t > 0 ? t : null;
}

export class ClipPlayer {
  readonly mixer: THREE.AnimationMixer;
  private readonly clips = new Map<string, THREE.AnimationClip>();
  private current: { key: string; action: THREE.AnimationAction } | null = null;
  /** a skill's key is held until the skill is seen to end, so a one-shot isn't restarted by the loop around it */
  private lastSkill: string | null = null;

  constructor(
    root: THREE.Object3D,
    clips: readonly THREE.AnimationClip[],
    private readonly tuning: () => ClipsTuning,
    private readonly names: Record<string, string> = {},
  ) {
    this.mixer = new THREE.AnimationMixer(root);
    for (const c of clips) this.clips.set(c.name, c);
  }

  /** the entry key playing now (tests, debug) */
  get playing(): string | null {
    return this.current?.key ?? null;
  }

  has(entry: string, e: ClipEntryDef = this.tuning().states[entry] ?? { loop: false, hold: false, fit: false, start: 0, speed: 1 }): boolean {
    return this.clips.has(this.clipName(entry, e));
  }

  private clipName(key: string, e: ClipEntryDef): string {
    const n = e.clip ?? key;
    return this.names[n] ?? n;
  }

  /** The entry key that is wanted, among those the GLB has a clip for. */
  private pick(f: ClipFrame): string | null {
    const cfg = this.tuning();
    const s = f.skill;
    if (s && cfg.states[s.id] && this.has(s.id)) return s.id;
    if (!f.grounded && this.has('air')) return 'air';
    if (f.speed > cfg.runAbove && this.has('run')) return 'run';
    return this.has('idle') ? 'idle' : null;
  }

  update(dt: number, f: ClipFrame): void {
    const cfg = this.tuning();
    // a held clip (die) stays on its last frame after its skill ends, until reset()
    const held = this.current && cfg.states[this.current.key]?.hold && !f.skill;
    const key = held ? this.current!.key : this.pick(f);
    // one-shot clips are not restarted while their skill goes on; a new cast of the same skill is a new action
    const skillId = f.skill?.id ?? null;
    const recast = skillId !== null && skillId !== this.lastSkill;
    this.lastSkill = skillId;
    if (key && (key !== this.current?.key || (recast && key === skillId))) this.play(key, f, cfg);
    if (this.current && this.current.key === 'run') {
      const [lo, hi] = cfg.runSpeed;
      this.current.action.timeScale = Math.min(hi, Math.max(lo, f.speed)) * (cfg.states.run?.speed ?? 1);
    }
    this.mixer.update(dt);
  }

  private play(key: string, f: ClipFrame, cfg: ClipsTuning): void {
    const e = cfg.states[key]!;
    const clip = this.clips.get(this.clipName(key, e))!;
    const action = this.mixer.clipAction(clip);
    action.reset();
    action.enabled = true;
    action.setLoop(e.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    // a one-shot that ends before its state does stays on its last frame (else the body snaps back to its bind pose)
    action.clampWhenFinished = true;
    let scale = e.speed;
    if (e.fit && f.skill && f.skill.id === key) {
      const t = skillTime(f.skill.def);
      if (t && clip.duration > e.start) scale *= (clip.duration - e.start) / t;
    }
    action.timeScale = scale;
    action.time = Math.min(e.start, clip.duration);
    const fade = e.fade ?? cfg.fade;
    if (this.current) {
      this.current.action.fadeOut(fade);
      action.fadeIn(fade);
    }
    action.play();
    this.current = { key, action };
  }

  /** back to locomotion (a dead body came back) */
  reset(): void {
    this.current?.action.stop();
    this.current = null;
    this.lastSkill = null;
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
  }
}
