// Brain fx (echo): the crown-to-crown lightning bolt with its spark burst, flickering at `cfg.bolt.hz`, and the cyan point lights that pool
// its glow on the floor. The scene's own light is the `light` block of stages/brain.json. Tree crowns are at (cfg.trees[i].x, cfg.bolt.y, cfg.trees[i].z).
import { Group, PointLight, Vector3 } from 'three';
import { Bolt, BOLT_DEFAULTS } from '../../game/render/Bolt';
import type { Stage } from '../stage';
import type { StageConfig, StagePart } from './index';

export function buildBrainFx(cfg: StageConfig, stage: Stage): StagePart {
  const group = new Group();
  const b = cfg.bolt;
  const a = b && cfg.trees[b.from];
  const z = b && cfg.trees[b.to];
  if (!b || !a || !z) return { group };
  const { light: L, ...boltCfg } = b;
  const bolt = new Bolt(group, { ...BOLT_DEFAULTS, ...boltCfg, from: [a.x, b.y, a.z], to: [z.x, b.y, z.z] }, () => stage.iso.camera.position);

  // lights: [0] and [1] sit over the crowns, the rest ride the bolt at the `along` fractions
  const crowns = [new Vector3(a.x, b.y, a.z), new Vector3(z.x, b.y, z.z)];
  const lights: { l: PointLight; base: number; u: number }[] = [];
  if (L) {
    const add = (u: number, base: number): void => {
      const l = new PointLight(L.color, base, L.range, 2);
      group.add(l);
      lights.push({ l, base, u });
    };
    add(0, L.crown);
    add(1, L.crown);
    for (const u of L.along) add(u, L.alongIntensity);
    crowns.forEach((c, i) => lights[i]!.l.position.copy(c).setY(L.height));
  }
  const tmp = new Vector3();
  return {
    group,
    update: (_t, dt) => {
      bolt.update(dt);
      if (!L) return;
      const k = 1 - L.flicker + L.flicker * Math.min(1.3, bolt.brightness);
      for (let i = 2; i < lights.length; i++) lights[i]!.l.position.copy(bolt.pointAt(lights[i]!.u, tmp)).setY(L.height);
      for (const e of lights) e.l.intensity = e.base * k;
    },
    dispose: () => {
      for (const e of lights) e.l.dispose();
      bolt.dispose();
    },
  };
}
