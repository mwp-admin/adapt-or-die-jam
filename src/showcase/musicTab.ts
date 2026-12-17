// Music tab: owned by echo. One big play/stop button per loop in `music` of public/samples/showcase.json.
// One loop at a time; tapping another one fades the first out.
import { playLoop, type Voice } from './audio';
import type { Tab } from './tabs';

export interface MusicEntry {
  id: string;
  name: string;
  /** path under the site base, without extension */
  file: string;
  volume?: number;
  loopStart?: number;
  loopEnd?: number;
  note?: string;
  coming?: boolean;
}

export const musicTab: Tab = {
  id: 'music',
  label: 'Music',
  mount(panel, _stage, data) {
    const base = import.meta.env.BASE_URL;
    const list = data.music as MusicEntry[];
    const note = document.createElement('div');
    note.className = 'sc-note';
    note.textContent = 'Seamless loops. Tap to play, tap again to stop.';
    const col = document.createElement('div');
    col.className = 'sc-music';
    panel.append(note, col);
    let voice: Voice | null = null;
    let active: { id: string; b: HTMLButtonElement } | null = null;
    const stop = (): void => {
      voice?.stop();
      voice = null;
      active?.b.classList.remove('on');
      active = null;
    };
    for (const e of list) {
      const b = document.createElement('button');
      b.className = 'sc-btn';
      b.innerHTML = `${e.name}<small>${e.coming ? 'coming' : (e.note ?? '')}</small>`;
      b.disabled = !!e.coming;
      b.onclick = async () => {
        const same = active?.id === e.id;
        stop();
        if (same) return;
        active = { id: e.id, b };
        b.classList.add('on');
        try {
          const v = await playLoop(`${base}${e.file}.mp3`, e.volume ?? 0.6, e.loopStart, e.loopEnd);
          if (active?.id === e.id) voice = v;
          else v.stop(0.05);
        } catch {
          if (active?.id === e.id) stop();
        }
      };
      col.append(b);
    }
    if (!list.length) panel.append(Object.assign(document.createElement('div'), { className: 'sc-coming', textContent: 'Music: coming' }));
    return stop;
  },
};
