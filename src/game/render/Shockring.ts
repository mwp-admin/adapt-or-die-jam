import * as THREE from 'three';

/** seconds the whole ring lasts: it reaches its full radius in the first fifth, then the rim burns down and the cracks cool */
const LIFE = 0.95;

interface Live {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  age: number;
}

/**
 * The ground ring of an area slam, drawn in one shader on a flat quad so its edge is exactly the hit radius: a ring of flame whose rim is
 * jagged (spikes that flicker), cracks that run from the centre out to the ring, and almost nothing in the middle. Debris, sparks and dust
 * come from the `slam` particle recipe. Colours are fixed to the fire look; `tint` only shifts the rim a little toward the skill's colour.
 */
export class Shockring {
  private live: Live[] = [];

  constructor(private scene: THREE.Scene) {}

  spawn(at: { x: number; y: number; z: number }, radius: number, tint?: string): void {
    const half = radius * 1.35;
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      // premultiplied, half additive: the fire glows on the floor without washing it out to pale
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uT: { value: 0 }, uR: { value: radius }, uHalf: { value: half }, uTint: { value: new THREE.Color(tint ?? '#ffffff') } },
      vertexShader: `varying vec2 vP; uniform float uHalf; void main(){ vP = position.xy / uHalf * 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: FRAG,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, half * 2), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(at.x, at.y + 0.06, at.z);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    this.scene.add(mesh);
    this.live.push({ mesh, mat, age: 0 });
  }

  update(dt: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const l = this.live[i]!;
      l.age += dt;
      if (l.age >= LIFE) {
        this.scene.remove(l.mesh);
        l.mesh.geometry.dispose();
        l.mat.dispose();
        this.live.splice(i, 1);
        continue;
      }
      l.mat.uniforms.uT!.value = l.age / LIFE;
    }
  }
}

const FRAG = /* glsl */ `
varying vec2 vP;
uniform float uT;
uniform float uR;
uniform float uHalf;
uniform vec3 uTint;

float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }

// one crack: a wiggly spoke at angle a0 from q0 to q1 (shares of the radius); returns 0..1 coverage
float spoke(float ang, float q, float a0, float q0, float q1, float seed) {
  float wig = 0.03 * sin(q * 8.0 + seed * 6.0) + 0.07 * (abs(fract(q * 4.5 + seed * 0.37) - 0.5) - 0.25);
  float da = ang - a0 - wig;
  da = atan(sin(da), cos(da));
  float w = 0.11 * (1.0 - 0.6 * q) + 0.025;
  float d = abs(da) * q * uR;
  float m = smoothstep(w, w * 0.25, d);
  float len = smoothstep(q0 - 0.02, q0 + 0.04, q) * (1.0 - smoothstep(q1 - 0.05, q1, q));
  return m * len;
}

void main() {
  vec2 p = vP * uHalf;
  float q = length(p) / uR;
  float ang = atan(p.y, p.x);
  float t = uT;

  // the ring runs out fast (ease-out) and holds at the radius
  float grow = clamp(t / 0.18, 0.0, 1.0);
  float ringQ = 1.0 - pow(1.0 - grow, 3.0);

  // jagged rim: spikes in 28 sawtooth teeth with random heights, flickering
  float tooth = 24.0;
  float x = (ang / 6.2831853 + 0.5) * tooth;
  float cell = floor(x);
  float f = fract(x);
  float hgt = 0.25 + 0.75 * pow(hash(cell), 1.5);
  float saw = 1.0 - abs(f * 2.0 - 1.0);
  float flick = 0.75 + 0.25 * sin(t * 70.0 + hash(cell + 7.0) * 6.28);
  float spike = (0.06 + 0.4 * hgt * pow(saw, 1.2)) * flick * (1.0 - smoothstep(0.35, 0.95, t));
  float d = q - ringQ;
  // flame body: from just inside the rim out to the spike tip; hotter at the base
  float outer = spike * smoothstep(0.0, 0.06, grow);
  float inner = 0.07;
  float body = d < 0.0 ? smoothstep(-inner, 0.0, d) : 1.0 - smoothstep(0.0, max(outer, 0.001), d);
  float rimLife = 1.0 - smoothstep(0.5, 1.0, t);
  float hot = d < 0.0 ? 1.0 : 1.0 - smoothstep(0.0, max(outer, 0.001), d) * 0.9;
  vec3 fireCol = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.93, 0.62), pow(hot, 2.2) * (1.0 - t * 0.5));
  fireCol = mix(fireCol, fireCol * (0.6 + 0.8 * uTint), 0.25);
  float rim = body * rimLife;

  // cracks from the centre to the ring: 9 spokes, then shorter ones that start part-way; the front trails the rim, they cool
  float cracks = 0.0;
  for (int k = 0; k < 9; k++) {
    float fk = float(k);
    float a0 = (fk + hash(fk) * 0.7) / 9.0 * 6.2831853 - 3.14159;
    float q1 = (0.82 + 0.18 * hash(fk + 3.0)) * ringQ;
    cracks = max(cracks, spoke(ang, q, a0, 0.05, q1, fk));
  }
  for (int k = 0; k < 10; k++) {
    float fk = float(k) + 20.0;
    float a0 = (float(k) + hash(fk) * 0.8) / 10.0 * 6.2831853 - 3.14159;
    float q0 = 0.3 + 0.4 * hash(fk + 1.0);
    float q1 = (q0 + 0.2 + 0.3 * hash(fk + 2.0)) * ringQ;
    cracks = max(cracks, spoke(ang, q, a0, q0, q1, fk) * 0.85);
  }
  float coolT = smoothstep(0.1, 0.8, t);
  vec3 crackCol = mix(vec3(1.0, 0.85, 0.45), vec3(0.75, 0.18, 0.05), coolT);
  float crackLife = 1.0 - smoothstep(0.62, 1.0, t);
  float crackA = cracks * crackLife * (q < ringQ + 0.02 ? 1.0 : 0.0);

  // almost nothing in the middle: a faint warm scorch under the cracks only
  float scorch = (1.0 - smoothstep(0.0, ringQ, q)) * 0.1 * (1.0 - smoothstep(0.0, 0.5, t));

  float a = clamp(rim + crackA + scorch, 0.0, 1.0);
  vec3 col = fireCol * rim + crackCol * crackA * 1.2 + vec3(1.0, 0.4, 0.1) * scorch;
  // premultiplied: colour carries the light, alpha only half of it so the floor stays visible beneath
  gl_FragColor = vec4(col * 1.25, a * 0.6);
}
`;
