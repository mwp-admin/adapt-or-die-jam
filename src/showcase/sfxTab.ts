// SFX tab: owned by echo. A grouped list of tap-to-play sounds from `sfx` in public/samples/showcase.json.
// A sound with several files (hit_1..3) plays a random one each tap, like the game does.
import { playOnce } from './audio';
import type { Tab } from './tabs';

export interface SfxEntry {
  id: string;
  name: string;
  group: string;
  /** paths under the site base, without extension (mp3 is played) */
  files: string[];
  volume?: number;
  /** +- fraction of playback rate, like the manifest's pitchJitter */
  pitchJitter?: number;
  note?: string;
  coming?: boolean;
}

export const sfxTab: Tab = {
  id: 'sfx',
  label: 'SFX',
  mount(panel, _stage, data) {
    const base = import.meta.env.BASE_URL;
    const list = data.sfx as SfxEntry[];
    const note = document.createElement('div');
    note.className = 'sc-note';
    note.textContent = 'Tap to play. Sounds with variants pick a random one and a little pitch, like in the game.';
    panel.append(note);
    let group = '';
    let grid: HTMLElement | null = null;
    let lit: HTMLButtonElement | null = null;
    for (const e of list) {
      if (e.group !== group || !grid) {
        group = e.group;
        const h = document.createElement('div');
        h.className = 'sc-h';
        h.textContent = group;
        grid = document.createElement('div');
        grid.className = 'sc-sfx';
        panel.append(h, grid);
      }
      const b = document.createElement('button');
      b.className = 'sc-btn';
      const sub = e.coming ? 'coming' : e.files.length > 1 ? `${e.files.length} variants` : (e.note ?? '');
      b.innerHTML = `${e.name}<small>${sub}</small>`;
      b.disabled = !!e.coming;
      b.onclick = () => {
        const file = e.files[Math.floor(Math.random() * e.files.length)]!;
        const pitch = 1 + (Math.random() * 2 - 1) * (e.pitchJitter ?? 0);
        lit?.classList.remove('on');
        lit = b;
        b.classList.add('on');
        playOnce(`${base}${file}.mp3`, e.volume ?? 1, pitch)
          .then((len) => setTimeout(() => b.classList.remove('on'), Math.min(len, 2.5) * 1000))
          .catch(() => b.classList.remove('on'));
      };
      grid.append(b);
    }
    if (!list.length) panel.append(Object.assign(document.createElement('div'), { className: 'sc-coming', textContent: 'SFX: coming' }));
    return () => {};
  },
};
