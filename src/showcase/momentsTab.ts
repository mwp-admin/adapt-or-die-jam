// Moments tab (kai): one scripted moment at a time on the stage, played by the real game (momentPlayer.ts). The sequences
// are data: `moments` in public/samples/showcase.json.
import { MomentPlayer, type MomentEntry } from './momentPlayer';
import { mountStageEnv, stageFocus, type StageEnv } from './stages';
import type { Tab } from './tabs';

export type { Aim, MomentEntry, MomentStep, MomentTarget } from './momentPlayer';

export const momentsTab: Tab = {
  id: 'moments',
  label: 'Moments',
  mount(panel, stage, data) {
    const list = (data.moments as MomentEntry[]).filter((m) => m.targets && m.script);
    const player = new MomentPlayer(stage);
    let current: MomentEntry | null = null;
    let env: StageEnv | null = null;
    const startMoment = (m: MomentEntry): void => {
      current = m;
      if (env?.id !== m.stage) {
        env?.dispose();
        env = m.stage ? mountStageEnv(stage, m.stage) : null;
      }
      player.lockFocus = env ? stageFocus(env) : null;
      player.start(m);
    };

    (window as unknown as { __moments: unknown }).__moments = { actors: () => player.actors, game: player.game, time: () => player.time };

    // --- UI ---
    const note = document.createElement('div');
    note.className = 'sc-note';
    note.textContent = 'The real game on loop: real characters, skills, animation, effects and sound. Pick a moment.';
    const bar = document.createElement('div');
    bar.className = 'sc-row';
    const mk = (label: string, on: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.className = 'sc-btn';
      b.textContent = label;
      b.onclick = on;
      return b;
    };
    const viewBtn = mk('Game cam', () => {
      player.setClose(!player.close);
      viewBtn.textContent = player.close ? 'Close-up' : 'Game cam';
      viewBtn.classList.toggle('on', player.close);
    });
    const slowBtn = mk('0.25x', () => {
      player.slow = !player.slow;
      slowBtn.classList.toggle('on', player.slow);
    });
    const replay = mk('Replay', () => current && startMoment(current));
    bar.append(viewBtn, slowBtn, replay);
    const sticky = document.createElement('div');
    sticky.className = 'sc-sticky';
    sticky.append(note, bar);
    panel.append(sticky);

    let group = '';
    let grid: HTMLElement | null = null;
    const buttons = new Map<string, HTMLButtonElement>();
    for (const m of list) {
      if ((m.group ?? '') !== group || !grid) {
        group = m.group ?? '';
        const h = document.createElement('div');
        h.className = 'sc-h';
        h.textContent = group;
        grid = document.createElement('div');
        grid.className = 'sc-sfx';
        panel.append(h, grid);
      }
      const b = document.createElement('button');
      b.className = 'sc-btn';
      b.innerHTML = `${m.name}<small>${m.note ?? ''}</small>`;
      b.onclick = () => {
        buttons.forEach((x, id) => x.classList.toggle('on', id === m.id));
        startMoment(m);
      };
      buttons.set(m.id, b);
      grid.append(b);
    }
    if (!list.length) panel.append(Object.assign(document.createElement('div'), { className: 'sc-coming', textContent: 'Moments: coming' }));
    else buttons.get(list[0]!.id)?.click();

    return () => {
      env?.dispose();
      player.dispose();
    };
  },
};
