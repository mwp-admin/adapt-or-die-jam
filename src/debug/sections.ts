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

/** The slice of RunScene the sandbox drives. */
export interface SandboxHost {
  active: () => string;
  /** Enter the sandbox arena (an empty, open room). */
  enter: () => void;
  germIds: () => { germs: string[]; bosses: string[] };
  spawn: (id: string) => void;
  killAll: () => number;
  /** Heal the player and toggle the `god` tag. */
  heal: () => void;
  god: () => boolean;
  toggleGod: () => void;
}

/** Germ sandbox: spawn any germ or boss by id in front of the player, in an empty open room. */
export function sandboxSection(host: SandboxHost): DebugSection {
  return {
    title: 'Germ sandbox',
    build(body) {
      const info = el('div', { className: 'dbg-info dbg-sandbox-info' });
      body.append(info, button('Enter sandbox arena', host.enter));
      const list = el('div', { className: 'dbg-sandbox-list' });
      body.append(
        button('Kill all germs', () => host.killAll()),
        button('Heal', host.heal),
        button('Toggle god mode', host.toggleGod),
        list,
      );
      let shown = '';
      return () => {
        const inRun = host.active() === 'run';
        info.textContent = inRun ? `god ${host.god() ? 'ON' : 'off'}` : 'Enter the arena (or any run) to spawn';
        const { germs, bosses } = host.germIds();
        const key = `${inRun}|${germs}|${bosses}`;
        if (key === shown) return;
        shown = key;
        list.replaceChildren(
          el('div', { className: 'dbg-sub', text: 'Germs' }),
          ...germs.map((id) => button(id, () => inRun && host.spawn(id))),
          el('div', { className: 'dbg-sub', text: 'Bosses' }),
          ...bosses.map((id) => button(id, () => inRun && host.spawn(id))),
        );
      };
    },
  };
}
