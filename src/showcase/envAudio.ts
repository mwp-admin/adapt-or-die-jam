// Scene environment audio: each environment has a music loop and an ambient bed that play together and crossfade
// on a switch; the Boss button swaps only the music and keeps the ambience. All paths come from public/sfx.manifest.json.
import { playLoop, type Voice } from './audio';

interface Loop {
  file: string;
  volume?: number;
  loopStart?: number;
  loopEnd?: number;
}
export interface SfxManifest {
  basePath?: string;
  music: Record<string, Loop>;
  ambience: Record<string, Loop>;
  environments: Record<string, { music: string; ambience?: string }>;
}
export interface LoopPlan {
  url: string;
  volume: number;
  loopStart: number;
  loopEnd: number;
}

export const CROSSFADE = 1;

/** Resolve the music and ambience loops for an environment (`boss` swaps the music only). Pure, so it is testable. */
export function planEnv(m: SfxManifest, env: string, boss: boolean, base: string): { music?: LoopPlan; ambience?: LoopPlan } {
  const e = m.environments[env];
  if (!e) return {};
  const plan = (group: 'music' | 'ambience', dir: string, key: string | undefined): LoopPlan | undefined => {
    const l = key ? m[group][key] : undefined;
    return l && { url: `${base}${dir}${l.file}.mp3`, volume: l.volume ?? 0.4, loopStart: l.loopStart ?? 0, loopEnd: l.loopEnd ?? 0 };
  };
  const musicKey = boss ? m.environments.boss?.music : e.music;
  return { music: plan('music', 'music/', musicKey ?? e.music), ambience: plan('ambience', 'sfx/', e.ambience) };
}

/** Two layers (music, ambience); setting a layer to a new url fades the old voice out while the new one fades in. */
export class EnvAudio {
  private layers: Record<'music' | 'ambience', { url: string; voice: Voice | null } | null> = { music: null, ambience: null };
  private manifest: SfxManifest | null = null;
  private on = true;
  private env = '';
  private boss = false;
  constructor(private base: string) {}

  async load(): Promise<void> {
    this.manifest = (await (await fetch(`${this.base}sfx.manifest.json`)).json()) as SfxManifest;
  }
  setEnabled(on: boolean): void {
    this.on = on;
    this.apply();
  }
  set(env: string, boss = false): void {
    this.env = env;
    this.boss = boss;
    this.apply();
  }
  stop(): void {
    this.on = false;
    this.apply();
  }

  private apply(): void {
    const plan = this.on && this.manifest && this.env ? planEnv(this.manifest, this.env, this.boss, this.base) : {};
    for (const k of ['music', 'ambience'] as const) this.swap(k, plan[k]);
  }
  private swap(k: 'music' | 'ambience', want: LoopPlan | undefined): void {
    const cur = this.layers[k];
    if (cur?.url === want?.url) return;
    cur?.voice?.stop(CROSSFADE);
    if (!want) {
      this.layers[k] = null;
      return;
    }
    const layer: { url: string; voice: Voice | null } = { url: want.url, voice: null };
    this.layers[k] = layer;
    playLoop(want.url, want.volume, want.loopStart, want.loopEnd, CROSSFADE).then(
      (v) => (this.layers[k] === layer ? (layer.voice = v) : v.stop(0.05)),
      () => undefined,
    );
  }
}
