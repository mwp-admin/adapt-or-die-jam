// DNA drops on the floor: a glowing orb with two beads circling it (a nod to the helix),
// tinted by the germ it came from. Looks come from tuning/trails.json `orb`.
import * as THREE from 'three';
import type { TrailsTuning } from '../../core/content/schema';

interface Orb {
  group: THREE.Group;
  beads: THREE.Mesh[];
  phase: number;
}

export class DnaOrbs {
  private readonly views = new Map<object, Orb>();
  private readonly core = new THREE.SphereGeometry(1, 12, 8);
  private readonly mats = new Map<string, { core: THREE.MeshBasicMaterial; halo: THREE.SpriteMaterial }>();
  private readonly haloTex = DnaOrbs.haloTexture();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly tuning: () => TrailsTuning,
  ) {}

  get count(): number {
    return this.views.size;
  }

  /** Soft round glow, white; the sprite material tints it. */
  private static haloTexture(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  private matsFor(color: string, brighten: number) {
    const key = `${color}|${brighten}`;
    let m = this.mats.get(key);
    if (!m) {
      const tint = new THREE.Color(color);
      m = {
        core: new THREE.MeshBasicMaterial({ color: tint.clone().lerp(new THREE.Color('#ffffff'), brighten) }),
        halo: new THREE.SpriteMaterial({ map: this.haloTex, color: tint, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }),
      };
      this.mats.set(key, m);
    }
    return m;
  }

  /** `drops` are the drops alive this frame; `t` is seconds. */
  sync(drops: Iterable<{ x: number; y: number; z: number; color?: string }>, t: number): void {
    const o = this.tuning().orb;
    const live = new Set<object>();
    for (const d of drops) {
      live.add(d);
      let v = this.views.get(d);
      if (!v) {
        const m = this.matsFor(d.color ?? o.color, o.brighten);
        const group = new THREE.Group();
        const core = new THREE.Mesh(this.core, m.core);
        core.scale.setScalar(o.radius);
        const halo = new THREE.Sprite(m.halo);
        halo.scale.setScalar(o.glow);
        halo.material.opacity = o.glowOpacity;
        group.add(core, halo);
        const beads: THREE.Mesh[] = [];
        if (o.bead.orbit > 0) {
          for (const s of [1, -1]) {
            const b = new THREE.Mesh(this.core, m.core);
            b.scale.setScalar(o.bead.size);
            b.userData.side = s;
            beads.push(b);
            group.add(b);
          }
        }
        this.scene.add(group);
        v = { group, beads, phase: d.x * 1.7 + d.z * 0.9 };
        this.views.set(d, v);
      }
      v.group.position.set(d.x, d.y + Math.sin((t * o.bobHz + v.phase) * Math.PI * 2) * o.bobAmp, d.z);
      const a = t * o.spin + v.phase;
      for (const b of v.beads) {
        const s = b.userData.side as number;
        b.position.set(Math.cos(a) * o.bead.orbit * s, s * o.bead.rise, Math.sin(a) * o.bead.orbit * s);
      }
    }
    for (const [key, v] of this.views) {
      if (live.has(key)) continue;
      this.scene.remove(v.group);
      this.views.delete(key);
    }
  }
}
