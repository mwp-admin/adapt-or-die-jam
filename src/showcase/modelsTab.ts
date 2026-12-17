// Models tab: every GLB with its concept thumbnail. Tap one and it stands next to the block-out player at game scale on a
// slow turntable; drag the stage to spin it by hand. Game cam shows what the player sees, Close-up shows the mesh.
import { AnimationMixer, Group, Mesh, Vector3, type AnimationClip } from 'three';
import type { ModelDef } from '../core/content/schema';
import { loadGlbs } from '../game/render/GlbLoader';
import { buildBody, disposeBody } from '../game/render/Model';
import type { ModelEntry } from './data';
import type { Tab } from './tabs';
import type { ViewMode } from './stage';

const BASE = import.meta.env.BASE_URL;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export const modelsTab: Tab = {
  id: 'models',
  label: 'Models',
  mount(panel, stage, data) {
    const entries = data.models;
    let mode: ViewMode = 'game';
    let spin = true;
    let current: { entry: ModelEntry; root: Group; mixer?: AnimationMixer } | null = null;
    let token = 0;
    let dragging = false;
    let userYaw = 0;

    const grid = el('div', 'sc-grid');
    const controls = el('div', 'sc-sticky');
    const viewRow = el('div', 'sc-row');
    const clipRow = el('div', 'sc-clips');
    const note = el('div', 'sc-note');
    const cards = new Map<string, HTMLButtonElement>();

    const camBtn = (label: string, m: ViewMode): HTMLButtonElement => {
      const b = el('button', 'sc-btn', label);
      b.onclick = () => {
        mode = m;
        refreshView();
      };
      return b;
    };
    const gameBtn = camBtn('Game cam', 'game');
    const closeBtn = camBtn('Close-up', 'close');
    const spinBtn = el('button', 'sc-btn on', 'Turntable');
    spinBtn.onclick = () => {
      spin = !spin;
      spinBtn.classList.toggle('on', spin);
    };
    viewRow.append(gameBtn, closeBtn, spinBtn);
    controls.append(viewRow, clipRow, note);
    panel.append(controls, grid);
    controls.hidden = true;

    const standX = (r: number): number => 1.6 + r * 1.4;

    function refreshView(): void {
      gameBtn.classList.toggle('on', mode === 'game');
      closeBtn.classList.toggle('on', mode === 'close');
      if (!current) return;
      const r = current.entry.radius;
      if (mode === 'close') stage.setView('close', current.root.position.clone().setY(r), r);
      else stage.setView('game', current.root.position.clone().multiplyScalar(0.5).setY(0.9));
    }

    function clearCurrent(): void {
      if (!current) return;
      stage.scene.remove(current.root);
      disposeBody(current.root);
      current = null;
    }

    async function select(entry: ModelEntry): Promise<void> {
      if (!entry.glb) return;
      const mine = ++token;
      cards.forEach((c, id) => c.classList.toggle('on', id === entry.id));
      await loadGlbs([entry.glb]);
      if (mine !== token) return; // a later tap won
      clearCurrent();
      const root = new Group();
      const def = { shape: 'blob', color: '#ffffff', radius: entry.radius, parts: [], glb: { file: entry.glb, scale: 1, yaw: entry.yaw ?? 0, offset: [0, 0, 0] } } as unknown as ModelDef;
      const body = buildBody(def, entry.radius, 1, root);
      body.traverse((o) => {
        if (o instanceof Mesh) o.castShadow = true;
      });
      root.position.copy(stage.right).multiplyScalar(standX(entry.radius));
      stage.scene.add(root);
      userYaw = 0;
      current = { entry, root };

      clipRow.replaceChildren();
      const clips = (body.userData.clips as AnimationClip[] | undefined) ?? [];
      if (clips.length) {
        const mixer = new AnimationMixer(body.userData.clipRoot);
        current.mixer = mixer;
        const play = (c: AnimationClip, btn: HTMLElement): void => {
          mixer.stopAllAction();
          mixer.clipAction(c).reset().play();
          clipRow.querySelectorAll('.sc-btn').forEach((b) => b.classList.toggle('on', b === btn));
        };
        for (const c of clips) {
          const b = el('button', 'sc-btn', c.name.replace(/^.*\|/, ''));
          b.onclick = () => play(c, b);
          clipRow.append(b);
        }
        const idle = clips.find((c) => /idle/i.test(c.name)) ?? clips[0]!;
        play(idle, clipRow.children[clips.indexOf(idle)] as HTMLElement);
      }
      note.textContent = entry.note ?? '';
      controls.hidden = false;
      refreshView();
    }

    for (const e of entries) {
      const card = el('button', e.glb ? 'sc-card' : 'sc-card coming');
      if (e.thumb) {
        const img = el('img', '');
        img.src = BASE + e.thumb;
        img.alt = e.name;
        img.loading = 'lazy';
        card.append(img);
      } else card.append(el('div', 'ph', '3D'));
      card.append(el('div', 'nm', e.name));
      if (!e.glb) card.append(el('div', 'badge', 'coming'));
      else card.onclick = () => void select(e);
      cards.set(e.id, card);
      grid.append(card);
    }

    // drag the stage to turn the model
    const dom = stage.renderer.domElement;
    let lastX = 0;
    const down = (ev: PointerEvent): void => {
      dragging = true;
      lastX = ev.clientX;
      dom.setPointerCapture(ev.pointerId);
    };
    const move = (ev: PointerEvent): void => {
      if (!dragging) return;
      userYaw += (ev.clientX - lastX) * 0.012;
      lastX = ev.clientX;
    };
    const up = (): void => {
      dragging = false;
    };
    dom.addEventListener('pointerdown', down);
    dom.addEventListener('pointermove', move);
    dom.addEventListener('pointerup', up);
    dom.addEventListener('pointercancel', up);

    const off = stage.onFrame((dt) => {
      if (!current) return;
      if (spin && !dragging) userYaw += dt * 0.6;
      current.root.rotation.y = userYaw;
      current.mixer?.update(dt);
    });

    const first = entries.find((e) => e.glb);
    if (first) void select(first);
    else stage.setView('game', new Vector3(0, 0.9, 0));

    return () => {
      off();
      dom.removeEventListener('pointerdown', down);
      dom.removeEventListener('pointermove', move);
      dom.removeEventListener('pointerup', up);
      dom.removeEventListener('pointercancel', up);
      token++;
      clearCurrent();
      stage.setView('game', new Vector3(0, 0.9, 0));
    };
  },
};
