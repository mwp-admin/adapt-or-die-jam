// Brain fx (echo): the crown-to-crown lightning bolt with its spark burst, flickering at `cfg.bolt.hz`. The emissive light that carries
// the scene is the `light` block of stages/brain.json. Tree crowns are at (cfg.trees[i].x, cfg.bolt.y, cfg.trees[i].z).
import { Group } from 'three';
import { Bolt, BOLT_DEFAULTS } from '../../game/render/Bolt';
import type { Stage } from '../stage';
import type { StageConfig, StagePart } from './index';

export function buildBrainFx(cfg: StageConfig, stage: Stage): StagePart {
  const group = new Group();
  const b = cfg.bolt;
  const a = b && cfg.trees[b.from];
  const z = b && cfg.trees[b.to];
  if (!b || !a || !z) return { group };
  const bolt = new Bolt(group, { ...BOLT_DEFAULTS, ...b, from: [a.x, b.y, a.z], to: [z.x, b.y, z.z] }, () => stage.iso.camera.position);
  return { group, update: (_t, dt) => bolt.update(dt), dispose: () => bolt.dispose() };
}
