// showcase.html: a live look at models, VFX and SFX on the game's camera and floor, for the owner's phone or desktop.
import './showcase.css';
import { loadShowcaseData } from './data';
import { modelsTab } from './modelsTab';
import { momentsTab } from './momentsTab';
import { musicTab } from './musicTab';
import { sceneTab } from './sceneTab';
import { sfxTab } from './sfxTab';
import { createStage } from './stage';
import type { Tab } from './tabs';
import { vfxTab } from './vfxTab';

const TABS: Tab[] = [sceneTab, momentsTab, modelsTab, vfxTab, sfxTab, musicTab];

async function main(): Promise<void> {
  const stage = createStage(document.getElementById('stage')!);
  const data = await loadShowcaseData();
  const bar = document.getElementById('tabs')!;
  const body = document.getElementById('tab-body')!;
  let unmount: (() => void) | null = null;
  const buttons = new Map<string, HTMLButtonElement>();

  const show = (tab: Tab): void => {
    unmount?.();
    body.replaceChildren();
    buttons.forEach((b, id) => b.classList.toggle('on', id === tab.id));
    unmount = tab.mount(body, stage, data);
    history.replaceState(null, '', `#${tab.id}`);
  };

  for (const t of TABS) {
    const b = document.createElement('button');
    b.textContent = t.label;
    b.onclick = () => show(t);
    buttons.set(t.id, b);
    bar.append(b);
  }
  show(TABS.find((t) => `#${t.id}` === location.hash) ?? TABS[0]!);
  (window as unknown as { __showcase: unknown }).__showcase = { stage, data };
}

void main();
