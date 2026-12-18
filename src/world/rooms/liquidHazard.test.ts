import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TUNING } from '../../core/content/schema';
import liquidJson from '../../../data/tuning/liquid.json';
import { liquidLook } from '../../game/render/Liquid';
import { worldFiles } from './dataFiles';
import { loadWorld } from './loader';
import { RoomView } from './RoomView';

const W = loadWorld(worldFiles).world!;
const look = liquidLook(TUNING.liquid.parse(liquidJson), 'acid');
const acidRoom = [...W.rooms.values()].find((r) => r.hazards.some((h) => h.kind === 'acid'))!;
const biome = [...W.biomes.values()][0]!;

describe('acid hazards as liquid', () => {
  it('each acid hazard is a liquid pool filling its collision rectangle, wobbling on update', () => {
    const view = new RoomView(acidRoom, biome, look);
    const acids = acidRoom.hazards.filter((h) => h.kind === 'acid');
    expect(view.pools).toHaveLength(acids.length);
    const pool = view.pools[0]!;
    const h = acids[0]!;
    expect(pool.mesh.scale.x).toBeCloseTo(h.w / 2);
    expect(pool.mesh.scale.y).toBeCloseTo(h.d / 2);
    expect(pool.mesh.position.x).toBe(h.x);
    expect(pool.mesh.position.z).toBe(h.z);
    view.update(2.5);
    expect(((pool.mesh.material as THREE.ShaderMaterial).uniforms.uTime as { value: number }).value).toBe(2.5);
    view.dispose();
  });

  it('without the look it stays the flat glowing slab', () => {
    const view = new RoomView(acidRoom, biome);
    expect(view.pools).toHaveLength(0);
  });
});
