// Scene tab (kai): the composition, not the parts. A real room of the chosen environment (its biome look, hazards and
// scenery), the cell and a mixed pack, the run HUD, the environment's music and ambient bed, and one scripted fight that
// loops through the real cue map. The Lungs / Gut / Brain buttons swap the whole set together; Boss swaps the pack for
// that environment's boss. Everything is data: `scene` in public/samples/showcase.json (sceneData.ts).
import { type Light, Color, type Fog, type Scene } from 'three';
import '../ui/ui.css';
import { DnaMeter } from '../ui/DnaMeter';
import { dnaCards, dnaOfferPanel } from '../ui/DnaOffer';
import { RoomRuntime, formatWorldError, loadWorld, worldFiles, type WorldContent } from '../world/rooms';
import { applyLighting, buildEnvRoom, rigBase, type EnvRoom } from '../world/rooms';
import { Bolt } from '../game/render/Bolt';
import { audio, playLoop, type Voice } from './audio';
import { makeSfx, MomentPlayer, type MomentEntry } from './momentPlayer';
import { type EnvEntry, type SceneData, sceneMoment } from './sceneData';
import type { MusicEntry } from './musicTab';
import type { Tab } from './tabs';

/** Kills it takes to fill the DNA meter in the scene. */
const METER_KILLS = 6;
/** How long the adapt card stays up before the scene takes it (s). */
const PICK_SHOWN = 2.2;

export const sceneTab: Tab = {
  id: 'scene',
  label: 'Scene',
  mount(panel, stage, data) {
    const scene = data.scene as SceneData | null;
    if (!scene) {
      panel.append(Object.assign(document.createElement('div'), { className: 'sc-coming', textContent: 'Scene: coming' }));
      return () => {};
    }
    const loaded = loadWorld(worldFiles);
    if (!loaded.world) throw new Error(`data/world is invalid:\n${loaded.errors.map(formatWorldError).join('\n')}`);
    const world: WorldContent = loaded.world;
    const base = import.meta.env.BASE_URL;
    const music = data.music as MusicEntry[];
    const host = stage.renderer.domElement.parentElement!;
    const sfx = makeSfx(base);

    // what the stage looked like before the scene took it over
    const before = snapshot(stage.scene, stage.lights.ambient, stage.lights.sun);
    const rig = rigBase(stage.lights);
    let bolt: Bolt | null = null;
    stage.floor.visible = false;

    const hud = new DnaMeter(host);
    hud.show(true);
    const pickLayer = document.createElement('div');
    pickLayer.className = 'sc-pick';
    host.append(pickLayer);

    let env: EnvEntry = scene.envs[0]!;
    let boss = false;
    let room: EnvRoom | null = null;
    let runtime: RoomRuntime | null = null;
    let pickTimer = 0;
    let meterFull = false;

    const hidePick = (): void => {
      clearTimeout(pickTimer);
      pickLayer.replaceChildren();
    };

    const player = new MomentPlayer(stage, {
      followRadius: 9,
      onStart() {
        hidePick();
        meterFull = false;
        hud.set({ fill: 0, taken: 0, collected: 0 });
      },
      onTick() {
        const dead = player.actors.slice(1).filter((a) => !player.alive(a)).length;
        const fill = boss ? 0 : Math.min(1, dead / METER_KILLS);
        hud.show(!boss);
        hud.set({ fill, taken: 0, collected: dead });
        if (fill >= 1 && !meterFull) {
          meterFull = true;
          sfx('meter_full', {});
        }
      },
      onCue(cue) {
        if (cue === 'pick') showPick();
      },
    });
    const lights = stage.lights;

    const showPick = (): void => {
      const content = player.game.store.content;
      const cards = dnaCards(
        { meta: { blueprints: new Map() } } as never,
        scene.pick.map((id) => ({ kind: 'adaptation' as const, id, rank: 1, upgrade: false })),
        { adaptation: (id) => content.adaptations.get(id) },
      );
      hidePick();
      sfx('card_appear', {});
      pickLayer.append(dnaOfferPanel(cards, () => {}));
      pickTimer = window.setTimeout(() => {
        pickLayer.querySelector('.dna-card')?.classList.add('picked');
        sfx('adapt', {});
        pickTimer = window.setTimeout(hidePick, 700);
      }, PICK_SHOWN * 1000);
    };

    // --- environment: room + grade + music + ambient ---
    let voice: Voice | null = null;
    let musicOn = true;
    let musicToken = 0;
    const ambient: number[] = [];

    const stopSound = (): void => {
      musicToken++;
      voice?.stop(0.3);
      voice = null;
      ambient.forEach((t) => clearInterval(t));
      ambient.length = 0;
    };
    const startSound = (): void => {
      stopSound();
      if (!musicOn) return;
      const token = musicToken;
      const begin = (): void => {
        if (token !== musicToken) return;
        const e = music.find((m) => m.id === (boss ? 'boss' : env.music));
        if (e && !e.coming)
          void playLoop(`${base}${e.file}.mp3`, e.volume ?? 0.5, e.loopStart, e.loopEnd).then(
            (v) => (token === musicToken ? (voice = v) : v.stop(0.05)),
            () => {},
          );
        for (const a of env.ambient ?? []) ambient.push(window.setInterval(() => sfx(a.sfx, { volume: a.volume ?? 1 }), a.every * 1000));
      };
      // a browser only lets sound start after a tap: until then wait for the first one
      if (navigator.userActivation?.hasBeenActive ?? true) begin();
      else addEventListener('pointerdown', () => (audio(), begin()), { once: true });
    };

    const buildRoom = (): void => {
      room?.dispose();
      player.world.boxes.length = 0;
      room = buildEnvRoom(world, env.biome, boss ? 'boss' : 'room');
      stage.scene.add(room.view.group);
      room.grade(stage.scene, lights.ambient, lights.sun);
      applyLighting(room.biome, lights, rig);
      bolt?.dispose();
      bolt = room.biome.bolt ? new Bolt(stage.scene, room.biome.bolt, () => stage.iso.camera.position) : null;
      runtime = new RoomRuntime(room.room);
      runtime.syncPhysics(player.world);
      stage.iso.setBounds(room.room.bounds.halfX, room.room.bounds.halfZ);
    };

    let current: MomentEntry | null = null;
    const play = (): void => {
      buildRoom();
      current = sceneMoment(scene, env, boss);
      player.start(current);
      startSound();
    };

    const off = stage.onFrame((dt) => {
      room?.view.update(performance.now() / 1000);
      bolt?.update(dt);
    });
    (window as unknown as { __scene: unknown }).__scene = { player, env: () => env, boss: () => boss, room: () => room, runtime: () => runtime };

    // --- UI ---
    const note = document.createElement('div');
    note.className = 'sc-note';
    note.textContent = 'The whole picture: room, pack, HUD, music, one fight on loop. Pick an environment.';
    const mk = (label: string, on: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.className = 'sc-btn';
      b.textContent = label;
      b.onclick = on;
      return b;
    };
    const envRow = document.createElement('div');
    envRow.className = 'sc-row';
    const envButtons = new Map<string, HTMLButtonElement>();
    for (const e of scene.envs) {
      const b = mk(e.name, () => {
        env = e;
        envButtons.forEach((x, id) => x.classList.toggle('on', id === e.id));
        play();
      });
      envButtons.set(e.id, b);
      envRow.append(b);
    }
    const bossBtn = mk('Boss', () => {
      boss = !boss;
      bossBtn.classList.toggle('on', boss);
      play();
    });
    envRow.append(bossBtn);

    const viewBtn = mk('Game cam', () => {
      player.setClose(!player.close);
      viewBtn.textContent = player.close ? 'Close-up' : 'Game cam';
      viewBtn.classList.toggle('on', player.close);
    });
    const slowBtn = mk('0.25x', () => {
      player.slow = !player.slow;
      slowBtn.classList.toggle('on', player.slow);
    });
    const musicBtn = mk('Music', () => {
      musicOn = !musicOn;
      musicBtn.classList.toggle('on', musicOn);
      startSound();
    });
    musicBtn.classList.add('on');
    const replay = mk('Replay', () => current && player.start(current));
    const bar = document.createElement('div');
    bar.className = 'sc-row';
    bar.append(viewBtn, slowBtn, musicBtn, replay);
    const sticky = document.createElement('div');
    sticky.className = 'sc-sticky';
    sticky.append(note, envRow, bar);
    panel.append(sticky);

    envButtons.get(env.id)!.click();

    return () => {
      off();
      stopSound();
      hidePick();
      pickLayer.remove();
      hud.show(false);
      (host.querySelector('#dna-meter') as HTMLElement | null)?.remove();
      player.dispose();
      room?.dispose();
      bolt?.dispose();
      applyLighting({ lighting: undefined } as never, stage.lights, rig);
      stage.iso.setBounds(1000, 1000);
      stage.floor.visible = true;
      restore(before, stage.scene, stage.lights.ambient, stage.lights.sun);
    };
  },
};

interface Look {
  background: Scene['background'];
  fog: Fog | null;
  ambient: { color: Color; ground: Color; intensity: number };
  sun: { color: Color; intensity: number; x: number; y: number; z: number };
}

function snapshot(scene: Scene, ambient: import('three').HemisphereLight, sun: import('three').DirectionalLight): Look {
  return {
    background: scene.background instanceof Color ? scene.background.clone() : scene.background,
    fog: scene.fog ? (scene.fog as Fog).clone() : null,
    ambient: { color: ambient.color.clone(), ground: ambient.groundColor.clone(), intensity: ambient.intensity },
    sun: { color: sun.color.clone(), intensity: sun.intensity, x: sun.position.x, y: sun.position.y, z: sun.position.z },
  };
}

function restore(l: Look, scene: Scene, ambient: import('three').HemisphereLight & Light, sun: import('three').DirectionalLight): void {
  scene.background = l.background;
  scene.fog = l.fog;
  ambient.color.copy(l.ambient.color);
  ambient.groundColor.copy(l.ambient.ground);
  ambient.intensity = l.ambient.intensity;
  sun.color.copy(l.sun.color);
  sun.intensity = l.sun.intensity;
  sun.position.set(l.sun.x, l.sun.y, l.sun.z);
}
