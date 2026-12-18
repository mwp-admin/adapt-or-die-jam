import { WebGLRenderer } from 'three';
import { FixedLoop } from './app/FixedLoop';
import { type SceneId, type SceneParams, SceneManager } from './app/SceneManager';
import { BUILD, buildLabel } from './build';
import { loadContent } from './core';
import { dataFiles } from './core/content/dataFiles';
import { DebugPanel } from './debug/DebugPanel';
import { sandboxSection, sceneSection, townSection } from './debug/sections';
import { Input } from './input/Input';
import { type Town, getTown } from './meta';
import { Prompt } from './ui/Hud';
import { showTouchNotice } from './ui/touchNotice';
import { UiRoot } from './ui/UiRoot';
import './ui/ui.css';
import { MapScene } from './scenes/MapScene';
import { RunScene } from './scenes/RunScene';
import { TownScene } from './scenes/TownScene';
import { townLevels } from './world/levels';
import { auditFootprints, type FootprintCheck } from './debug/colliderAudit';
import type { ColliderShapes } from './debug/ColliderOverlay';
import type { Object3D } from 'three';

declare global {
  interface Window {
    /** Test + debug hook. */
    __game?: {
      /** Register more debug sections: window.__game.debug.addSection({...}). */
      debug: DebugPanel;
      scene: () => string;
      player: { x: number; z: number };
      frames: () => number;
      /** Switch scene (debug panel, tests). */
      go: (id: SceneId, params?: SceneParams) => void;
      /** Debug/tests: set a building's level (0 ruined .. 3) until the real Town drives it. */
      setBuildingLevel: (id: string, level: number) => void;
      /** Debug/tests: the run in progress (room index, doors locked) and a way to clear the current room. */
      run: { state: () => ReturnType<RunScene['state']>; clearRoom: () => void; scene: RunScene };
      /** The save-backed Town and the UI root (tests, debug panel). */
      town: Town;
      ui: UiRoot;
      /** Collider outlines of the active scene (?dev, F2): on/off, the shapes it draws, the scene itself. */
      colliders: { on: boolean; shapes: () => ColliderShapes | null; scene: () => unknown; audit: () => FootprintCheck[] };
    };
  }
}

showTouchNotice();
const host = document.getElementById('game')!;
const renderer = new WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
host.appendChild(renderer.domElement);

const input = new Input(renderer.domElement);
const save = getTown();
const ui = new UiRoot(save);
const scenes = new SceneManager({ input, renderer, prompt: new Prompt(), town: save, ui });
const town = new TownScene(townLevels(save));
// Town interactions open the UI: the Tree is handled by the scene (-> map), the NPC talks, buildings open their panel.
town.interact.on('interact', (id) => {
  if (id === 'npc') ui.talk();
  else if (id !== 'tree') ui.openBuilding(id);
});
const syncQuest = () => town.setQuestTarget(ui.questTarget);
save.onChange(syncQuest);
syncQuest();
const run = new RunScene();
scenes.register(town);
scenes.register(new MapScene());
scenes.register(run);
const sandboxUrl = /[?&]sandbox\b/.test(location.search);
if (sandboxUrl) scenes.go('run', { incursion: 'lungs', sandbox: true });
else {
  scenes.go('town');
  if (!save.flag('introSeen')) ui.talk();
}

document.getElementById('build')!.textContent = buildLabel(BUILD);
const label = document.getElementById('scene-label')!;

function resize(): void {
  const w = host.clientWidth;
  const h = host.clientHeight;
  renderer.setSize(w, h, false);
}
window.addEventListener('resize', resize);
resize();

const loop = new FixedLoop(60, (dt) => {
  input.blocked = ui.blocking;
  scenes.update(dt);
  input.endFrame();
});

let frames = 0;
let last = performance.now();
function frame(now: number): void {
  const dt = (now - last) / 1000;
  last = now;
  scenes.flush();
  const alpha = loop.advance(dt);
  scenes.render(alpha, host.clientWidth / Math.max(1, host.clientHeight));
  label.textContent = scenes.active?.label ?? '';
  frames++;
  fpsFrames++;
  if (now - fpsSince >= 1000) {
    fps = Math.round((fpsFrames * 1000) / (now - fpsSince));
    fpsFrames = 0;
    fpsSince = now;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

let fps = 0;
let fpsFrames = 0;
let fpsSince = performance.now();
const debug = new DebugPanel();
debug.addSection(
  sceneSection({
    active: () => scenes.active?.id ?? '',
    go: (id, params) => scenes.go(id, params),
    player: () => window.__game!.player,
    fps: () => fps,
    build: buildLabel(BUILD),
  }),
);
debug.addSection(townSection(save));
debug.addSection(
  sandboxSection({
    active: () => scenes.active?.id ?? '',
    enter: () => scenes.go('run', { incursion: 'lungs', sandbox: true }),
    germIds: () => {
      const g = (run.game?.store.content ?? loadContent(dataFiles).content)!;
      const bosses = [...g.bosses.keys()];
      return { germs: [...g.characters.keys()].filter((id) => id !== 'player' && !bosses.includes(id)), bosses };
    },
    spawn: (id) => run.spawnNearPlayer(id),
    killAll: () => run.killAllGerms(),
    heal: () => run.fight?.hp.revive(),
    god: () => run.fight?.player.ch.tags.has('god') ?? false,
    toggleGod: () => {
      const t = run.fight?.player.ch.tags;
      if (t) t.has('god') ? t.remove('god') : t.add('god');
    },
  }),
);

window.__game = {
  debug,
  scene: () => scenes.active?.id ?? '',
  get player() {
    const m = scenes.active?.id === 'run' ? run.mover : town.mover;
    return { x: m.x, z: m.z };
  },
  go: (id, params) => scenes.go(id, params),
  setBuildingLevel: (id, level) => {
    save.state.buildings[id] = level;
    save.changed.emit('change', undefined);
  },
  run: { state: () => run.state(), clearRoom: () => run.debugClear(), scene: run },
  town: save,
  ui,
  frames: () => frames,
  colliders: {
    get on() {
      return town.colliderView.on;
    },
    set on(v: boolean) {
      town.colliderView.on = run.colliderView.on = v;
    },
    shapes: () => (scenes.active?.id === 'run' ? run : town).colliderShapes(),
    scene: () => (scenes.active?.id === 'run' ? run : town),
    audit: () => {
      const s = (scenes.active?.id === 'run' ? run : town) as unknown as { three: Object3D; colliderShapes: () => ColliderShapes | null };
      const shapes = s.colliderShapes();
      // a round obstacle is audited on the square inside it
      const round = (shapes?.circles ?? []).map((c) => ({ x: c.x, z: c.z, hx: c.r * 0.55, hz: c.r * 0.55 }));
      return auditFootprints(s.three, [...(shapes?.boxes ?? []), ...round]);
    },
  },
};
window.addEventListener('keydown', (e) => {
  if (e.code === 'F2') window.__game!.colliders.on = !window.__game!.colliders.on;
});
