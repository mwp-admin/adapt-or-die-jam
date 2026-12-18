// Brain fx (echo): the crown-to-crown lightning bolt + spark burst, flickering at `cfg.bolt.hz`, and the emissive light
// that carries the scene. Empty for now, echo fills it. Tree crowns are at (cfg.trees[i].x, cfg.trees[i].height, z).
import { Group } from 'three';
import type { Stage } from '../stage';
import type { StageConfig, StagePart } from './index';

export function buildBrainFx(_cfg: StageConfig, _stage: Stage): StagePart {
  return { group: new Group() };
}
