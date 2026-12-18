// public/samples/showcase.json: one JSON line per sample. pix owns `models`; echo owns `vfx`, `sfx` and `music`
// (their entries stay `unknown` here: each tab file parses its own).

export interface ModelEntry {
  id: string;
  name: string;
  /** concept thumbnail, path under the site base */
  thumb?: string;
  /** the GLB, path under the site base; a missing one shows as "coming" */
  glb?: string;
  /** game body radius in world units (the longest side of the model spans 2 x radius, like in the game) */
  radius: number;
  /** degrees about y, if the GLB does not face +Z */
  yaw?: number;
  /** one line under the viewer */
  note?: string;
}

export interface ShowcaseData {
  models: ModelEntry[];
  vfx: unknown[];
  sfx: unknown[];
  music: unknown[];
  /** kai: scripted fights played by the real game (momentsTab.ts) */
  moments: unknown[];
  /** kai: the Scene tab's timeline and environments (sceneData.ts) */
  scene: unknown;
}

export async function loadShowcaseData(base = import.meta.env.BASE_URL): Promise<ShowcaseData> {
  const res = await fetch(`${base}samples/showcase.json`);
  if (!res.ok) throw new Error(`samples/showcase.json: ${res.status}`);
  const j = (await res.json()) as Partial<ShowcaseData>;
  return { models: j.models ?? [], vfx: j.vfx ?? [], sfx: j.sfx ?? [], music: j.music ?? [], moments: j.moments ?? [], scene: j.scene ?? null };
}
