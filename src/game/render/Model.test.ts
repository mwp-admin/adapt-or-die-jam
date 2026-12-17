// Models from data: every character builds, parts are named for the anim layer, germs differ by seed.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MODEL_PARTS, type ModelDef } from '../../core/content/schema';
import { CONTENT } from '../testkit';
import { buildBody, buildModel, clearGlbs, disposeBody, FALLBACK_MODEL, PARTS, primaryMaterial, registerGlb } from './Model';

const build = (id: string, seed = 1) => {
  const def = CONTENT.characters.get(id)!;
  const into = new THREE.Group();
  const body = buildModel(def.model!, def.model!.radius, seed, into);
  return { def, into, body };
};
const names = (g: THREE.Object3D) => {
  const out: string[] = [];
  g.traverse((o) => o.name && out.push(o.name));
  return out;
};

describe('models', () => {
  it('has a builder for every part the schema allows', () => {
    expect(Object.keys(PARTS).sort()).toEqual([...MODEL_PARTS].sort());
  });

  it.each([...CONTENT.characters.keys()])('%s builds a body first, with finite vertices that stay near the collision radius', (id) => {
    const { def, into, body } = build(id);
    expect(into.children[0]).toBe(body);
    expect(body.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    const r = def.model!.radius;
    const pos = body.geometry.getAttribute('position');
    expect(pos.count).toBeGreaterThan(50);
    const p = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
      expect(p.length(), id).toBeLessThan(r * 2.4);
    }
  });

  it('animatable parts are named nodes at the attach point with identity rotation, and the mesh hangs below them', () => {
    const chaser = build('coccus').into;
    const tail = chaser.getObjectByName('tail')!;
    expect(tail.quaternion.angleTo(new THREE.Quaternion())).toBe(0);
    expect(tail.children[0]).toBeDefined();
    expect(tail.position.z).toBeLessThan(0); // at the back
    expect(names(chaser).filter((n) => /^cilia_\d+$/.test(n))).toHaveLength(10);
    const spitter = names(build('capsid').into);
    expect(spitter).toContain('pore');
    expect(spitter.filter((n) => /^tentacle_\d+$/.test(n))).toHaveLength(5);
    expect(build('player').into.getObjectByName('nucleus')).toBeDefined();
    expect(names(build('toxin_bloater').into).filter((n) => /^bubble_\d+$/.test(n))).toHaveLength(9);
    for (const id of CONTENT.characters.keys()) {
      for (const n of build(id).into.children) if (n.name) expect(n.quaternion.angleTo(new THREE.Quaternion()), `${id}.${n.name}`).toBe(0);
    }
  });

  it('the player is a translucent membrane over a 3-lobed nucleus', () => {
    const { body, into } = build('player');
    const mat = body.material as THREE.MeshPhysicalMaterial;
    expect(mat).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(mat.transparent).toBe(true);
    expect(mat.opacity).toBeGreaterThan(0.6);
    expect(mat.opacity).toBeLessThan(0.95);
    expect(mat.sheen).toBeGreaterThan(0);
    expect(mat.clearcoat).toBeGreaterThan(0);
    const nucleus = (into.getObjectByName('nucleus')!.children[0]!.children[0] as THREE.Mesh).geometry;
    const one = new THREE.SphereGeometry(0.15, 16, 12).getAttribute('position').count;
    expect(nucleus.getAttribute('position').count).toBe(3 * one);
  });

  it('the same seed gives the same body, another seed another one (no two germs are perfect spheres)', () => {
    const pos = (seed: number) => Array.from(build('capsid', seed).body.geometry.getAttribute('position').array.slice(0, 90));
    expect(pos(3)).toEqual(pos(3));
    expect(pos(3)).not.toEqual(pos(4));
    const bumpy = build('capsid').body.geometry.getAttribute('position');
    const p = new THREE.Vector3();
    const radii = new Set<number>();
    for (let i = 0; i < bumpy.count; i++) radii.add(Math.round(p.fromBufferAttribute(bumpy, i).length() * 1000));
    expect(radii.size).toBeGreaterThan(20);
  });

  it('each germ has its own silhouette', () => {
    const size = (id: string) => {
      const box = build(id).body.geometry.boundingBox!;
      return box.getSize(new THREE.Vector3());
    };
    const chaser = size('coccus');
    expect(chaser.z).toBeGreaterThan(chaser.x * 1.7); // a capsule bacterium, longer than wide
    const brute = build('fluke').body.geometry;
    const sphere = new THREE.SphereGeometry(0.6, 28, 20);
    expect(brute.getAttribute('position').count).not.toBe(sphere.getAttribute('position').count); // merged lobes, not a ball
  });
});

describe('GLB bodies', () => {
  const FILE = 'models/test.glb';
  const glbModel = (glb: Partial<NonNullable<ModelDef['glb']>> = {}): ModelDef => ({
    ...FALLBACK_MODEL,
    color: '#b65cff',
    radius: 0.6,
    glb: { file: FILE, scale: 1, yaw: 0, offset: [0, 0, 0], ...glb },
  });
  /** a 1 x 1 x 2 box that is not centred, as a loaded scene would be */
  const source = () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 2).translate(3, 3, 3), new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 1, roughness: 0.1 }));
    const scene = new THREE.Group();
    scene.add(mesh);
    return scene;
  };
  const sizeOf = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
  beforeEach(() => registerGlb(FILE, source()));
  afterEach(() => clearGlbs());

  it('uses the GLB when it has loaded, fitted so the longest side spans the body diameter and centred on the body', () => {
    const into = new THREE.Group();
    const body = buildBody(glbModel(), 0.6, 1, into);
    expect(into.children[0]).toBe(body);
    expect(body.position.y).toBeCloseTo(0.6);
    into.updateMatrixWorld(true);
    expect(sizeOf(body).z).toBeCloseTo(1.2);
    const c = new THREE.Box3().setFromObject(body).getCenter(new THREE.Vector3());
    expect([c.x, c.y, c.z].map((v) => +v.toFixed(3))).toEqual([0, 0.6, 0]);
  });

  it('scale, yaw and offset come from the data', () => {
    const into = new THREE.Group();
    const body = buildBody(glbModel({ scale: 0.5, yaw: 90, offset: [0, 0.5, 0] }), 0.6, 1, into);
    into.updateMatrixWorld(true);
    const size = sizeOf(body);
    expect(size.x).toBeCloseTo(0.6); // the long axis turned from z to x, at half size
    expect(size.z).toBeCloseTo(0.3);
    expect(new THREE.Box3().setFromObject(body).getCenter(new THREE.Vector3()).y).toBeCloseTo(0.6 + 0.3);
  });

  it('gives each body its own materials (flashes must not leak) but shares the geometry, and disposeBody leaves it alone', () => {
    const a = buildBody(glbModel(), 0.6, 1, new THREE.Group());
    const b = buildBody(glbModel(), 0.6, 2, new THREE.Group());
    const [ma, mb] = [primaryMaterial(a), primaryMaterial(b)];
    expect(ma).not.toBe(mb);
    ma.color.set('#ff0000');
    expect(mb.color.getHexString()).toBe('ffffff');
    const geo = (o: THREE.Object3D) => (o.getObjectByProperty('isMesh', true) as THREE.Mesh).geometry;
    expect(geo(a)).toBe(geo(b));
    let disposed = 0;
    geo(a).addEventListener('dispose', () => disposed++);
    ma.addEventListener('dispose', () => disposed += 10);
    disposeBody(a);
    expect(disposed).toBe(10);
  });

  it('makes the metal matte, and can make the body translucent', () => {
    const solidBody = primaryMaterial(buildBody(glbModel(), 0.6, 1, new THREE.Group()));
    expect(solidBody.metalness).toBe(0);
    expect(solidBody.roughness).toBeGreaterThanOrEqual(0.55);
    expect(solidBody.transparent).toBe(false);
    const glass = primaryMaterial(buildBody(glbModel({ opacity: 0.6, roughness: 0.2 }), 0.6, 1, new THREE.Group()));
    expect(glass.transparent).toBe(true);
    expect(glass.opacity).toBe(0.6);
    expect(glass.roughness).toBe(0.2);
  });

  it('falls back to the procedural body and parts when the file is not loaded', () => {
    clearGlbs();
    const into = new THREE.Group();
    const spit = CONTENT.characters.get('capsid')!.model!;
    const body = buildBody({ ...spit, glb: { file: FILE, scale: 1, yaw: 0, offset: [0, 0, 0] } }, spit.radius, 1, into);
    expect(body).toBeInstanceOf(THREE.Mesh);
    expect(into.getObjectByName('pore')).toBeDefined();
  });

  it('a GLB body has no procedural parts; Animator finds no nodes and CellLook still gets a material to tint', () => {
    const into = new THREE.Group();
    const spit = CONTENT.characters.get('capsid')!.model!;
    buildBody({ ...spit, glb: { file: FILE, scale: 1, yaw: 0, offset: [0, 0, 0] } }, spit.radius, 1, into);
    expect(into.getObjectByName('pore')).toBeUndefined();
    expect(primaryMaterial(into)).toBeInstanceOf(THREE.MeshStandardMaterial);
  });
});
