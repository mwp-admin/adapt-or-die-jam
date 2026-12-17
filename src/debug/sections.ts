import type { SceneId, SceneParams } from '../app/SceneManager';
import incursions from '../data/incursions.placeholder.json';
import { el } from '../ui/Hud';
import { button, type DebugSection } from './DebugPanel';

export interface SceneDebugHost {
  active: () => string;
  go: (id: SceneId, params?: SceneParams) => void;
  player: () => { x: number; z: number };
  fps: () => number;
  build: string;
}

/** Scene jump + readouts: the part of the panel that needs nothing but the scene manager. */
export function sceneSection(host: SceneDebugHost): DebugSection {
  return {
    title: 'Scene',
    build(body) {
      const info = el('div', { className: 'dbg-info' });
      body.append(info);
      body.append(button('Town', () => host.go('town')), button('Body map', () => host.go('map')));
      body.append(el('div', { className: 'dbg-sub', text: 'Jump to incursion' }));
      for (const inc of incursions) body.append(button(inc.name, () => host.go('run', { incursion: inc.id })));
      return () => {
        const p = host.player();
        info.textContent = `${host.build} · ${host.active()} · ${host.fps()} fps · x ${p.x.toFixed(1)} z ${p.z.toFixed(1)}`;
      };
    },
  };
}
