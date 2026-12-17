import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyLook, setDissolve, type LookHandle } from './GlbMaterial';

// a stand-in for the shader object three hands to onBeforeCompile
const fakeShader = () => ({
  uniforms: {} as Record<string, { value: unknown }>,
  vertexShader: '#include <common>\n#include <begin_vertex>',
  fragmentShader: '#include <common>\n#include <lights_physical_pars_fragment>\n#include <alphatest_fragment>\n#include <emissivemap_fragment>',
});
const compile = (m: THREE.Material) => {
  const s = fakeShader();
  (m.onBeforeCompile as (s: unknown, r: unknown) => void)(s, null);
  return s;
};

describe('applyLook', () => {
  it('wraps the direct light: three still has the line we patch', () => {
    expect(THREE.ShaderChunk.lights_physical_pars_fragment).toContain('float dotNL = saturate( dot( geometryNormal, directLight.direction ) );\n\tvec3 irradiance = dotNL * directLight.color;');
  });

  it('patches wrap, bounce, rim, glint and dissolve into the program', () => {
    const m = new THREE.MeshStandardMaterial();
    applyLook(m, undefined, '#44cc88');
    const s = compile(m);
    expect(s.fragmentShader).toContain('rawNL');
    expect(s.fragmentShader).toContain('lookDissolve');
    expect(s.fragmentShader).toContain('lookGlint');
    expect(s.fragmentShader).toContain('lookUp');
    expect(s.vertexShader).toContain('vLookPos = position');
    expect(Object.keys(s.uniforms)).toEqual(expect.arrayContaining(['rimScale', 'lookDissolve', 'lookDissolveColor', 'lookTime']));
  });

  it('adds translucency and the core only when asked, and keys the program on them', () => {
    const plain = new THREE.MeshStandardMaterial();
    const full = new THREE.MeshStandardMaterial();
    applyLook(plain, undefined, '#44cc88');
    applyLook(full, { translucency: {}, core: {} }, '#44cc88');
    expect(compile(plain).fragmentShader).not.toContain('sssK');
    expect(compile(plain).fragmentShader).not.toContain('coreBeat');
    expect(compile(full).fragmentShader).toContain('sssK');
    expect(compile(full).fragmentShader).toContain('coreBeat');
    expect(plain.customProgramCacheKey()).not.toBe(full.customProgramCacheKey());
  });

  it('keeps the rimScale uniform Fx turns down on a flash', () => {
    const m = new THREE.MeshStandardMaterial();
    applyLook(m, undefined, '#ffffff');
    expect((m.userData.rimScale as { value: number }).value).toBe(1);
  });

  it('setDissolve drives every looked material under a root', () => {
    const a = new THREE.MeshStandardMaterial();
    const b = new THREE.MeshStandardMaterial();
    applyLook(a, undefined, '#ffffff');
    applyLook(b, undefined, '#ffffff');
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BufferGeometry(), a), new THREE.Mesh(new THREE.BufferGeometry(), b));
    setDissolve(root, 0.6, '#ff0000');
    for (const m of [a, b]) {
      const h = m.userData.look as LookHandle;
      expect(h.dissolve.value).toBe(0.6);
      expect(h.dissolveColor.value.getHexString()).toBe('ff0000');
    }
  });
});
