import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TUNING } from '../../core/content/schema';
import trailsJson from '../../../data/tuning/trails.json';
import { Trails } from './Trails';

const tuning = TUNING.trails.parse(trailsJson);
const camera = new THREE.PerspectiveCamera();
camera.position.set(0, 10, 10);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld();

function setup() {
  const scene = new THREE.Scene();
  return { scene, trails: new Trails(scene, () => tuning) };
}

describe('Trails', () => {
  it('data/tuning/trails.json is valid', () => {
    expect(tuning.projectile.life).toBeGreaterThan(0);
  });

  it('a moving shot grows a tail that tapers and uses the shot colour', () => {
    const { scene, trails } = setup();
    const shot = { x: 0, y: 1, z: 0, size: 0.2, color: '#ff0000' };
    for (let i = 0; i < 10; i++) {
      shot.x += 0.5;
      trails.track('projectile', [shot], 1 / 60, camera);
    }
    const mesh = scene.children[0] as THREE.Mesh;
    expect(scene.children).toHaveLength(1);
    expect((mesh.geometry.drawRange.count)).toBe(9 * 6);
    const pos = mesh.geometry.attributes.position!;
    const widthAt = (i: number) => Math.hypot(pos.getX(i * 2) - pos.getX(i * 2 + 1), pos.getY(i * 2) - pos.getY(i * 2 + 1), pos.getZ(i * 2) - pos.getZ(i * 2 + 1));
    expect(widthAt(9)).toBeGreaterThan(widthAt(0));
    const col = mesh.geometry.attributes.color!;
    expect(col.getX(18)).toBeGreaterThan(0);
    expect(col.getY(18)).toBe(0);
  });

  it('after the shot is gone its tail fades out on its own and is cleaned up', () => {
    const { scene, trails } = setup();
    const shot = { x: 0, y: 1, z: 0 };
    for (let i = 0; i < 5; i++) {
      shot.x += 0.5;
      trails.track('projectile', [shot], 1 / 60, camera);
    }
    trails.track('projectile', [], 1 / 60, camera);
    expect(trails.count).toBe(1);
    for (let i = 0; i < 40; i++) {
      trails.track('projectile', [], 1 / 60, camera);
      trails.update(1 / 60);
    }
    expect(trails.count).toBe(0);
    expect(scene.children).toHaveLength(0);
  });

  it('DNA tails and the landing pop clean up too', () => {
    const { scene, trails } = setup();
    const gem = { x: 3, y: 0.5, z: 0 };
    for (let i = 0; i < 6; i++) {
      gem.x -= 0.3;
      trails.track('dna', [gem], 1 / 60, camera);
    }
    trails.track('dna', [], 1 / 60, camera);
    trails.land({ x: 0, y: 0, z: 0 });
    expect(scene.children).toHaveLength(2);
    for (let i = 0; i < 60; i++) {
      trails.track('dna', [], 1 / 60, camera);
      trails.update(1 / 60);
    }
    expect(scene.children).toHaveLength(0);
  });
});
