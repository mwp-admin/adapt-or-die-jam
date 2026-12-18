import { describe, expect, it } from 'vitest';
import { AdditiveBlending, Mesh, MeshBasicMaterial, MeshStandardMaterial, NormalBlending } from 'three';
import { feedsBloom } from './Post';

describe('feedsBloom', () => {
  it('additive FX materials feed the bloom', () => {
    const m = new MeshBasicMaterial({ blending: AdditiveBlending });
    expect(feedsBloom(new Mesh(undefined, m), m)).toBe(true);
  });

  it('lit surfaces never do, however bright', () => {
    const m = new MeshStandardMaterial({ color: '#ffffff', blending: NormalBlending, emissiveIntensity: 5 });
    expect(feedsBloom(new Mesh(undefined, m), m)).toBe(false);
  });

  it('userData.bloom opts a normal-blended object in', () => {
    const m = new MeshBasicMaterial();
    const o = new Mesh(undefined, m);
    o.userData.bloom = true;
    expect(feedsBloom(o, m)).toBe(true);
    const m2 = new MeshBasicMaterial();
    m2.userData.bloom = true;
    expect(feedsBloom(new Mesh(undefined, m2), m2)).toBe(true);
  });
});
