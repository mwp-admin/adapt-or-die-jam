import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { ClipsTuning, SkillDef } from '../../core/content/schema';
import { CONTENT } from '../testkit';
import { buildBody, clearGlbs, registerGlb } from './Model';
import { Animator } from './Animator';
import { ClipPlayer, skillTime, type ClipFrame } from './ClipPlayer';

const tuning = (): ClipsTuning => CONTENT.tuning.clips;
const swing = CONTENT.skills.get('swing_1')!;
const still: ClipFrame = { speed: 0, grounded: true, skill: null };
const casting = (id: string): ClipFrame => ({ ...still, skill: { id, def: CONTENT.skills.get(id)! } });

/** a node with a clip of `seconds` per name: each moves position.x from 0 to 1 */
function rig(names: string[], seconds = 1) {
  const root = new THREE.Group();
  const node = new THREE.Object3D();
  node.name = 'hip';
  root.add(node);
  const clips = names.map((n) => new THREE.AnimationClip(n, seconds, [new THREE.NumberKeyframeTrack('hip.position[x]', [0, seconds], [0, 1])]));
  return { root, node, clips };
}

describe('tuning/clips.json', () => {
  it('names a clip entry for every base-kit skill the knight plays, and each is a real skill', () => {
    for (const id of Object.keys(tuning().states)) {
      if (['idle', 'run', 'air'].includes(id)) continue;
      expect(CONTENT.skills.has(id), id).toBe(true);
    }
    for (const id of ['swing_1', 'swing_2', 'swing_3', 'dash', 'hurt', 'die']) expect(tuning().states[id], id).toBeDefined();
  });

  it('skillTime adds up the state durations, and is unknown when one is an expression', () => {
    expect(skillTime(swing)).toBeCloseTo(0.08 + 0.1 + 0.16 + 0.18, 5);
    const expr = { ...swing, states: [{ ...swing.states[0]!, duration: 'charge * 2' }] } as SkillDef;
    expect(skillTime(expr)).toBeNull();
  });
});

describe('ClipPlayer', () => {
  it('idle when still, run when moving, air when off the ground; skills win over locomotion', () => {
    const { root, clips } = rig(['idle', 'run', 'air', 'swing_1']);
    const p = new ClipPlayer(root, clips, tuning);
    p.update(0.016, still);
    expect(p.playing).toBe('idle');
    p.update(0.016, { ...still, speed: 0.8 });
    expect(p.playing).toBe('run');
    p.update(0.016, { speed: 0.8, grounded: false, skill: null });
    expect(p.playing).toBe('air');
    p.update(0.016, casting('swing_1'));
    expect(p.playing).toBe('swing_1');
    p.update(0.016, still);
    expect(p.playing).toBe('idle');
  });

  it('a state with no clip falls back to locomotion; a body with none of the clips plays nothing', () => {
    const { root, clips } = rig(['idle']);
    const p = new ClipPlayer(root, clips, tuning);
    p.update(0.016, casting('dash'));
    expect(p.playing).toBe('idle');
    p.update(0.016, { speed: 1, grounded: true, skill: null });
    expect(p.playing).toBe('idle');
    const none = new ClipPlayer(rig([]).root, [], tuning);
    none.update(0.016, still);
    expect(none.playing).toBeNull();
  });

  it('fits an attack clip to the skill time, and plays it once', () => {
    const { root, node, clips } = rig(['idle', 'swing_1'], 1);
    const p = new ClipPlayer(root, clips, tuning);
    p.update(0, still);
    p.update(0, casting('swing_1'));
    const t = skillTime(swing)!;
    const action = p.mixer.clipAction(clips[1]!);
    const start = tuning().states.swing_1!.start;
    expect(action.timeScale).toBeCloseTo((1 - start) / t, 5);
    // it starts at the clip's own strike, not at its wind-up
    expect(action.time).toBeCloseTo(start, 5);
    // after the skill's time the clip has just ended: its last frame, not looped back to 0
    for (let i = 0; i < 100; i++) p.update(t / 100, casting('swing_1'));
    p.update(0.05, casting('swing_1'));
    expect(action.loop).toBe(THREE.LoopOnce);
    expect(node.position.x).toBeGreaterThan(0.9);
  });

  it('a one-shot is not restarted while its skill goes on, and restarts on a new cast', () => {
    const { root, clips } = rig(['idle', 'swing_1'], 0.5);
    const p = new ClipPlayer(root, clips, tuning);
    const action = p.mixer.clipAction(clips[1]!);
    p.update(0.016, casting('swing_1'));
    p.update(0.2, casting('swing_1'));
    const t = action.time;
    expect(t).toBeGreaterThan(0.1);
    p.update(0.016, casting('swing_1'));
    expect(action.time).toBeGreaterThan(t);
    p.update(0.016, still);
    p.update(0.016, casting('swing_1'));
    expect(action.time).toBeLessThan(tuning().states.swing_1!.start + 0.1);
  });

  it('die holds its last frame', () => {
    const { root, node, clips } = rig(['idle', 'die'], 0.3);
    const p = new ClipPlayer(root, clips, tuning);
    for (let i = 0; i < 60; i++) p.update(0.02, casting('die'));
    expect(p.playing).toBe('die');
    expect(node.position.x).toBeCloseTo(1, 3);
  });

  it('run speeds up with speed, within the tuning range', () => {
    const { root, clips } = rig(['idle', 'run']);
    const p = new ClipPlayer(root, clips, tuning);
    const run = p.mixer.clipAction(clips[1]!);
    p.update(0.016, { ...still, speed: 0.4 });
    expect(run.timeScale).toBeCloseTo(tuning().runSpeed[0], 5);
    p.update(0.016, { ...still, speed: 3 });
    expect(run.timeScale).toBeCloseTo(tuning().runSpeed[1], 5);
  });

  it('clipNames maps a tuning name to the name inside the file', () => {
    const { root, clips } = rig(['Armature|Idle']);
    const p = new ClipPlayer(root, clips, tuning, { idle: 'Armature|Idle' });
    p.update(0.016, still);
    expect(p.playing).toBe('idle');
  });

  it('a GLB with clips hands them to the body (and its own copy of the node tree); without, nothing', () => {
    clearGlbs();
    const scene = new THREE.Group();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
    const { clips } = rig(['idle']);
    registerGlb('models/clipped.glb', scene, clips);
    registerGlb('models/plain.glb', scene);
    const m = CONTENT.characters.get('spitter')!.model!;
    const glb = (file: string) => ({ ...m, glb: { file, scale: 1, yaw: 0, offset: [0, 0, 0] as [number, number, number], clipNames: { idle: 'x' } } });
    const a = buildBody(glb('models/clipped.glb'), 0.5, 1, new THREE.Group());
    const b = buildBody(glb('models/clipped.glb'), 0.5, 2, new THREE.Group());
    expect(a.userData.clips).toBe(clips);
    expect(a.userData.clipNames).toEqual({ idle: 'x' });
    expect(a.userData.clipRoot).not.toBe(b.userData.clipRoot);
    expect(buildBody(glb('models/plain.glb'), 0.5, 3, new THREE.Group()).userData.clips).toBeUndefined();
    clearGlbs();
  });
});

describe('the procedural layer on a GLB body', () => {
  it('breathes, leans and swells on the tell like any other body (Animator moves the root the GLB hangs from)', () => {
    clearGlbs();
    const scene = new THREE.Group();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
    registerGlb('models/box.glb', scene);
    const m = CONTENT.characters.get('chaser')!.model!;
    const view = new THREE.Group();
    const squash = new THREE.Group();
    const anim = new Animator(view, squash, () => CONTENT.tuning.anim, undefined, 0.5, 4, 0.3);
    const body = buildBody({ ...m, glb: { file: 'models/box.glb', scale: 1, yaw: 0, offset: [0, 0, 0] } }, 0.5, 1, squash);
    expect(body.parent).toBe(squash);
    const frame = { facing: 0, vx: 0, vy: 0, vz: 0, grounded: true, state: null as { name: string; progress: number } | null };
    for (let i = 0; i < 40; i++) anim.update(1 / 60, frame);
    const rest = anim.root.scale.clone();
    for (let i = 0; i < 40; i++) anim.update(1 / 60, { ...frame, vz: 4 });
    expect(anim.root.rotation.x).not.toBe(0);
    for (let i = 0; i < 40; i++) anim.update(1 / 60, { ...frame, state: { name: 'windup', progress: 1 } });
    expect(anim.root.scale.distanceTo(rest)).toBeGreaterThan(0.05);
    clearGlbs();
  });
});
