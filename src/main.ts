import { WebGLRenderer } from 'three';
import { FixedLoop } from './app/FixedLoop';
import { type SceneId, type SceneParams, SceneManager } from './app/SceneManager';
import { BUILD, buildLabel } from './build';
import { Input } from './input/Input';
import { Prompt } from './ui/Hud';
import { MapScene } from './scenes/MapScene';
import { RunScene } from './scenes/RunScene';
import { TownScene } from './scenes/TownScene';

declare global {
  interface Window {
    /** Test + debug hook. */
    __game?: {
      scene: () => string;
      player: { x: number; z: number };
      frames: () => number;
      /** Switch scene (debug panel, tests). */
      go: (id: SceneId, params?: SceneParams) => void;
    };
  }
}

const host = document.getElementById('game')!;
const renderer = new WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
host.appendChild(renderer.domElement);

const input = new Input(renderer.domElement);
const scenes = new SceneManager({ input, renderer, prompt: new Prompt() });
const town = new TownScene();
const run = new RunScene();
scenes.register(town);
scenes.register(new MapScene());
scenes.register(run);
scenes.go('town');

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
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.__game = {
  scene: () => scenes.active?.id ?? '',
  get player() {
    const m = scenes.active?.id === 'run' ? run.mover : town.mover;
    return { x: m.x, z: m.z };
  },
  go: (id, params) => scenes.go(id, params),
  frames: () => frames,
};
