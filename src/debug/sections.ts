import type { SceneId, SceneParams } from '../app/SceneManager';
import { getMeta, type Town } from '../meta';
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
      const info = el('div', { className: 'dbg-info dbg-scene-info' });
      body.append(info);
      body.append(button('Town', () => host.go('town')), button('Body map', () => host.go('map')));
      body.append(el('div', { className: 'dbg-sub', text: 'Jump to incursion' }));
      for (const inc of getMeta().incursions.values()) body.append(button(inc.name, () => host.go('run', { incursion: inc.id })));
      return () => {
        const p = host.player();
        info.textContent = `${host.build} · ${host.active()} · ${host.fps()} fps · x ${p.x.toFixed(1)} z ${p.z.toFixed(1)}`;
      };
    },
  };
}

/** Save/economy cheats on the Town: resources, unlock everything, wipe the save. */
export function townSection(town: Town): DebugSection {
  return {
    title: 'Town',
    build(body) {
      const info = el('div', { className: 'dbg-info dbg-town-info' });
      body.append(info);
      body.append(
        button('Give 100 of each resource', () => town.debugGive(100)),
        button('Unlock all buildings + upgrades', () => town.debugUnlockAll()),
        button('Reset save', () => town.debugReset()),
      );
      return () => {
        info.textContent = [...getMeta().resources.keys()].map((r) => `${r} ${town.resource(r)}`).join(' · ');
      };
    },
  };
}
