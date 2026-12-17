// The shared character look: one patch on MeshStandardMaterial for the player, every germ and the bosses (GLB or procedural).
// Wrap (half-lambert style) light so shadows stay soft and coloured, a warm floor bounce on the undersides, a fresnel rim,
// fake subsurface (light through the thin edges), an optional pulsing core, a view-space gloss glint that doesn't depend on
// where the key light is, and a death dissolve. Fx keeps owning flashes (emissive + `userData.rimScale`), so those still work.
// Params come from data (`model.look`, or `model.glb.material` for a GLB) over DEFAULT_LOOK; every colour defaults to the body's.
import * as THREE from 'three';
import type { CharLookDef } from '../../core/content/schema';

/** What a character gets with no `look` in its data: soft wrap light, a warm floor bounce, a subtle rim. Packs must not turn into a glow blob. */
export const DEFAULT_LOOK: Required<Pick<CharLookDef, 'wrap' | 'wet' | 'sheen'>> & { bounce: { color: string; strength: number }; rim: { power: number; strength: number } } = {
  wrap: 0.35,
  wet: 0.25,
  sheen: 0,
  bounce: { color: '#ffb27a', strength: 0.22 },
  rim: { power: 2.6, strength: 0.45 },
};

/** The uniforms of a looked material, kept on `material.userData.look` so Fx and the death code can drive them. */
export interface LookHandle {
  /** 0 = whole, 1 = gone; a noise cut with a glowing edge */
  dissolve: { value: number };
  /** edge colour of the dissolve */
  dissolveColor: { value: THREE.Color };
}

const hex = (c: string | THREE.Color) => {
  const k = c instanceof THREE.Color ? c : new THREE.Color(c);
  return `vec3(${k.r.toFixed(3)}, ${k.g.toFixed(3)}, ${k.b.toFixed(3)})`;
};
const num = (n: number) => n.toFixed(3);

/** Pale version of the body colour: rim and glint read as light on that surface, not as a grey overlay. */
const lift = (color: THREE.Color, t: number) => color.clone().lerp(new THREE.Color('#ffffff'), t);

/**
 * Patches `mat` (a MeshStandardMaterial, owned by one actor) with the shared look. `color` is the body's colour, the default for
 * every light colour. Returns the handle with the dissolve uniforms.
 */
export function applyLook(mat: THREE.MeshStandardMaterial, look: CharLookDef | undefined, color: string): LookHandle {
  const base = new THREE.Color(color);
  const wrap = look?.wrap ?? DEFAULT_LOOK.wrap;
  const wet = look?.wet ?? DEFAULT_LOOK.wet;
  const sheen = look?.sheen ?? DEFAULT_LOOK.sheen;
  const bounce = { color: look?.bounce?.color ?? DEFAULT_LOOK.bounce.color, strength: look?.bounce?.strength ?? DEFAULT_LOOK.bounce.strength };
  const rim = { color: look?.rim?.color ?? lift(base, 0.55), power: look?.rim?.power ?? DEFAULT_LOOK.rim.power, strength: look?.rim?.strength ?? DEFAULT_LOOK.rim.strength };
  const sss = look?.translucency ? { color: look.translucency.color ?? lift(base, 0.25), strength: look.translucency.strength ?? 0.4, power: look.translucency.power ?? 1.6 } : null;
  const core = look?.core ? { color: look.core.color ?? lift(base, 0.35), strength: look.core.strength ?? 0.5, sharpness: look.core.sharpness ?? 2.5, hz: look.core.hz ?? 0.55, depth: look.core.depth ?? 0.45 } : null;

  const handle: LookHandle = { dissolve: { value: 0 }, dissolveColor: { value: new THREE.Color('#ffd27a') } };
  // an existing rim (the membrane's) keeps working: Fx turns it down on a flash through this same uniform
  const rimScale = (mat.userData.rimScale as { value: number } | undefined) ?? { value: 1 };
  mat.userData.rimScale = rimScale;
  mat.userData.look = handle;
  const time = { value: 0 };
  mat.onBeforeRender = () => {
    time.value = performance.now() / 1000;
  };

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.rimScale = rimScale;
    shader.uniforms.lookDissolve = handle.dissolve;
    shader.uniforms.lookDissolveColor = handle.dissolveColor;
    shader.uniforms.lookTime = time;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLookPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLookPos = position;');

    // wrap light: the direct term's N.L is lifted so the terminator is soft and the shadow side keeps colour
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_pars_fragment>',
      THREE.ShaderChunk.lights_physical_pars_fragment.replace(
        'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );\n\tvec3 irradiance = dotNL * directLight.color;',
        `float rawNL = dot( geometryNormal, directLight.direction );
	float dotNL = saturate( rawNL );
	vec3 irradiance = saturate( ( rawNL + ${num(wrap)} ) / ( 1.0 + ${num(wrap)} ) ) * directLight.color;`,
      ),
    );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vLookPos;
uniform float rimScale;
uniform float lookDissolve;
uniform vec3 lookDissolveColor;
uniform float lookTime;
float lookHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float lookNoise( vec3 x ) {
  vec3 i = floor( x ); vec3 f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( lookHash( i ), lookHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( lookHash( i + vec3( 0, 1, 0 ) ), lookHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( lookHash( i + vec3( 0, 0, 1 ) ), lookHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( lookHash( i + vec3( 0, 1, 1 ) ), lookHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}`,
      )
      // the cut happens before lighting, so a dissolved hole shows what is behind it
      .replace(
        '#include <alphatest_fragment>',
        `#include <alphatest_fragment>
  float lookCut = lookNoise( vLookPos * 3.0 ) * 0.7 + lookNoise( vLookPos * 9.0 ) * 0.3;
  if ( lookDissolve > 0.0 && lookCut < lookDissolve ) discard;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
  {
    vec3 lookN = normalize( normal );
    vec3 lookV = normalize( vViewPosition );
    float ndv = saturate( dot( lookN, lookV ) );
    float edge = 1.0 - ndv;
    ${
      bounce.strength > 0
        ? `// warm light thrown up from the floor onto the undersides (view-space "down")
    vec3 lookUp = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
    totalEmissiveRadiance += diffuseColor.rgb * ${hex(bounce.color)} * ${num(bounce.strength)} * saturate( 0.45 - dot( lookN, lookUp ) * 0.9 );`
        : ''
    }
    ${rim.strength > 0 ? `totalEmissiveRadiance += ${hex(rim.color)} * pow( edge, ${num(rim.power)} ) * ${num(rim.strength)} * rimScale;` : ''}
    ${
      sss
        ? `// fake subsurface: light through the thin silhouette, more on the side facing the key light
    float sssK = pow( edge, ${num(sss.power)} ) * ( 0.55 + 0.45 * saturate( dot( lookN, normalize( vec3( -0.4, 0.7, 0.5 ) ) ) * 0.5 + 0.5 ) );
    totalEmissiveRadiance += diffuseColor.rgb * ${hex(sss.color)} * sssK * ${num(sss.strength)} * 1.6;`
        : ''
    }
    ${
      core
        ? `// a glow seen through the middle of the body, breathing with the idle
    float coreBeat = 0.65 + 0.35 * sin( lookTime * ${num(core.hz * Math.PI * 2)} );
    totalEmissiveRadiance += ${hex(core.color)} * pow( ndv, ${num(core.sharpness)} ) * ${num(core.strength)} * coreBeat * ${num(0.55 + core.depth * 0.9)};`
        : ''
    }
    ${
      wet > 0
        ? `// glossy glint from a fixed view-space light, so the body always has a wet highlight
    vec3 lookH = normalize( normalize( vec3( -0.35, 0.65, 0.7 ) ) + vec3( 0.0, 0.0, 1.0 ) );
    float lookGlint = pow( saturate( dot( lookN, lookH ) ), 48.0 );
    totalEmissiveRadiance += vec3( 1.0 ) * lookGlint * ${num(wet * 0.9)} * rimScale;`
        : ''
    }
    ${sheen > 0 ? `totalEmissiveRadiance += ${hex(lift(base, 0.7))} * pow( edge, 1.3 ) * ${num(sheen * 0.35)} * rimScale;` : ''}
    // dissolve: a hot edge where the noise is about to cut
    float lookEdge = 1.0 - smoothstep( 0.0, 0.07, lookCut - lookDissolve );
    totalEmissiveRadiance += lookDissolveColor * lookEdge * step( 0.001, lookDissolve ) * 3.0;
  }`,
      );
  };
  // one program per look recipe (colours are baked into the source, so they are part of the key)
  mat.customProgramCacheKey = () => JSON.stringify([wrap, wet, sheen, bounce, [rim.color, rim.power, rim.strength], sss, core, base.getHexString()]);
  mat.needsUpdate = true;
  return handle;
}

/** Dissolves every looked material under `root` (0 whole .. 1 gone), with an edge in `color`. A no-op for bodies without the look. */
export function setDissolve(root: THREE.Object3D, amount: number, color?: string): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      const h = (m as THREE.Material).userData.look as LookHandle | undefined;
      if (!h) continue;
      h.dissolve.value = amount;
      if (color) h.dissolveColor.value.set(color);
    }
  });
}
