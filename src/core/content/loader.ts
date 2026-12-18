// Loads and validates every file in data/. Errors read `file › path: why`.
// Bad data never half-loads: loadContent returns content only when there are no errors.
import type { z } from 'zod';
import {
  Adaptation, Boss, Character, Config, Encounter, Room, Skill, TUNING,
  type AdaptationDef, type BossDef, type CharacterDef, type ConfigDef, type EffectDef, type EncounterDef, type RoomDef, type SkillDef, type Tuning,
} from './schema';

export interface ContentError {
  file: string;
  path: string;
  message: string;
}

export interface Content {
  config: ConfigDef;
  tuning: Tuning;
  characters: Map<string, CharacterDef>;
  skills: Map<string, SkillDef>;
  adaptations: Map<string, AdaptationDef>;
  rooms: Map<string, RoomDef>;
  bosses: Map<string, BossDef>;
  encounters: Map<string, EncounterDef>;
}

export interface LoadOptions {
  /** Registered effect types; when given, unknown `type`s are errors. */
  effectTypes?: Iterable<string>;
}

type Folder = 'characters' | 'skills' | 'adaptations' | 'rooms' | 'bosses' | 'encounters' | 'tuning' | 'config';
const MAX_EXTENDS_DEPTH = 3;

export function formatError(e: ContentError): string {
  return `${e.file}${e.path ? ` › ${e.path}` : ''}: ${e.message}`;
}

/** `files` maps a path containing `data/...` or relative to it (e.g. "skills/swing_1.json") to parsed JSON. */
export function loadContent(files: Record<string, unknown>, opts: LoadOptions = {}): { content: Content | null; errors: ContentError[] } {
  const errors: ContentError[] = [];
  const err = (file: string, path: string, message: string) => errors.push({ file, path, message });

  // 1. Sort files into folders, check ids match file names.
  const raw: Record<Folder, Map<string, { file: string; data: unknown }>> = {
    characters: new Map(), skills: new Map(), adaptations: new Map(), rooms: new Map(), bosses: new Map(), encounters: new Map(), tuning: new Map(), config: new Map(),
  };
  for (const [fullPath, data] of Object.entries(files)) {
    const rel = fullPath.replace(/^.*?data\//, '');
    if (rel.startsWith('meta/')) continue; // town/economy data: src/meta loads it
    if (rel.startsWith('world/')) continue; // rooms + biomes: src/world/rooms loads them
    const file = `data/${rel}`;
    const m = /^(?:(characters|skills|adaptations|rooms|bosses|encounters|tuning)\/)?([^/]+)\.json$/.exec(rel);
    const folder = (m?.[1] ?? (m?.[2] === 'config' ? 'config' : undefined)) as Folder | undefined;
    if (!m || !folder) {
      err(file, '', 'unexpected file: use characters/, skills/, adaptations/, rooms/, bosses/, encounters/, tuning/ or config.json');
      continue;
    }
    const name = m[2]!;
    if (!isObject(data)) {
      err(file, '', 'must be a JSON object');
      continue;
    }
    if (data.id !== name) err(file, 'id', `must equal the file name "${name}" (got ${JSON.stringify(data.id)})`);
    raw[folder].set(name, { file, data });
  }

  // 2. Resolve `extends`, then validate each file against its schema.
  const parse = <S extends z.ZodType>(schema: S, file: string, data: unknown): z.infer<S> | null => {
    const r = schema.safeParse(data);
    if (r.success) return r.data;
    for (const issue of r.error.issues) err(file, formatPath(issue.path), issue.message);
    return null;
  };

  const characters = new Map<string, CharacterDef>();
  const skills = new Map<string, SkillDef>();
  const adaptations = new Map<string, AdaptationDef>();

  for (const [name, { file }] of raw.skills) {
    const merged = resolveExtends(raw.skills, name, err);
    const def = merged && parse(Skill, file, merged);
    if (def) skills.set(name, def);
  }
  for (const [name, { file }] of raw.characters) {
    const merged = resolveExtends(raw.characters, name, err);
    const def = merged && parse(Character, file, merged);
    if (def) characters.set(name, def as CharacterDef);
  }
  for (const [name, { file, data }] of raw.adaptations) {
    const def = parse(Adaptation, file, data);
    if (def) adaptations.set(name, def);
  }
  const rooms = new Map<string, RoomDef>();
  for (const [name, { file, data }] of raw.rooms) {
    const def = parse(Room, file, data);
    if (def) rooms.set(name, def);
  }

  const bosses = new Map<string, BossDef>();
  for (const [name, { file, data }] of raw.bosses) {
    const def = parse(Boss, file, data);
    if (def) bosses.set(name, def);
  }
  const encounters = new Map<string, EncounterDef>();
  for (const [name, { file, data }] of raw.encounters) {
    const def = parse(Encounter, file, data);
    if (def) encounters.set(name, def);
  }

  const configRaw = raw.config.get('config');
  const config = configRaw ? parse(Config, configRaw.file, configRaw.data) : Config.parse({ id: 'config' });

  const tuning: Partial<Tuning> = {};
  for (const [name, { file, data }] of raw.tuning) {
    const schema = TUNING[name as keyof Tuning];
    if (!schema) {
      err(file, '', `unknown tuning file (known: ${Object.keys(TUNING).join(', ')})`);
      continue;
    }
    const def = parse(schema, file, data);
    if (def) (tuning as Record<string, unknown>)[name] = def;
  }
  for (const name of Object.keys(TUNING)) {
    if (!raw.tuning.has(name)) err(`data/tuning/${name}.json`, '', 'missing');
  }

  // 3. Cross-references.
  const skillRef = (file: string, path: string, ref: string | undefined) => {
    if (ref !== undefined && !skills.has(ref) && !raw.skills.has(ref)) err(file, path, `unknown skill "${ref}"`);
  };
  for (const [name, ch] of characters) {
    const file = raw.characters.get(name)!.file;
    for (const [slot, def] of Object.entries(ch.slots)) {
      def?.tap?.forEach((s, i) => skillRef(file, `slots.${slot}.tap[${i}]`, s));
      for (const k of ['hold', 'airTap', 'airHold'] as const) skillRef(file, `slots.${slot}.${k}`, def?.[k]);
    }
    skillRef(file, 'reactions.damaged', ch.reactions.damaged);
    skillRef(file, 'reactions.death', ch.reactions.death);
    ch.adaptations.forEach((a, i) => {
      if (!adaptations.has(a) && !raw.adaptations.has(a)) err(file, `adaptations[${i}]`, `unknown adaptation "${a}"`);
    });
  }
  for (const [name, ad] of adaptations) {
    const file = raw.adaptations.get(name)!.file;
    ad.rules.forEach((rule, i) => {
      if ('bind' in rule) {
        for (const k of ['tap', 'hold', 'airTap', 'airHold'] as const) skillRef(file, `rules[${i}].bind.${k}`, rule.bind[k]);
      }
    });
    checkRankArrays(ad, ad.maxRank, '', (path, msg) => err(file, path, msg));
  }
  const charRef = (file: string, path: string, ref: string) => {
    if (!characters.has(ref) && !raw.characters.has(ref)) err(file, path, `unknown character "${ref}"`);
  };
  for (const [name, b] of bosses) {
    const file = raw.bosses.get(name)!.file;
    charRef(file, 'character', b.character);
    const ch = characters.get(b.character);
    const slots = ch ? Object.keys(ch.slots) : null;
    if (ch && !(typeof ch.input === 'object' && ch.input.ai === 'boss' && ch.input.boss === name)) {
      err(file, 'character', `character "${b.character}" must have input { "ai": "boss", "boss": "${name}" }`);
    }
    b.phases.forEach((ph, i) => {
      const check = (path: string, slot: string) => {
        if (slots && !slots.includes(slot)) err(file, `phases[${i}].${path}`, `character "${b.character}" has no "${slot}" slot`);
      };
      if (ph.enter) check('enter', ph.enter);
      ph.patterns.forEach((p, j) => check(`patterns[${j}].slot`, p.slot));
    });
  }
  for (const [name, e] of encounters) {
    const file = raw.encounters.get(name)!.file;
    if (!bosses.has(e.boss) && !raw.bosses.has(e.boss)) err(file, 'boss', `unknown boss "${e.boss}"`);
    if (e.finale) charRef(file, 'finale.germ', e.finale.germ);
    (e.rooms ?? []).forEach((room, i) => room.waves.forEach((w, j) => {
      for (const who of Object.keys(w.spawn)) charRef(file, `rooms[${i}].waves[${j}].spawn.${who}`, who);
    }));
  }
  if (tuning.waves) {
    tuning.waves.list.forEach((wave, i) => {
      for (const who of Object.keys(wave)) {
        if (!characters.has(who) && !raw.characters.has(who)) err('data/tuning/waves.json', `list[${i}].${who}`, `unknown character "${who}"`);
      }
    });
  }

  // Sounds: every `sfx` named by an effect or an event must be a preset or a recording.
  // Cue map: every sound and particle recipe a rule names must exist, so a typo fails at boot, not on the first hit.
  if (tuning.cues) {
    const sfx = tuning.sfx;
    const recipes = tuning.particles?.recipes;
    tuning.cues.rules.forEach((rule, i) =>
      rule.do.forEach((a, j) => {
        const at = `rules[${i}].do[${j}]`;
        if ('sfx' in a && sfx && !(a.sfx in sfx.presets) && !(a.sfx in sfx.samples)) err('data/tuning/cues.json', `${at}.sfx`, `unknown sfx "${a.sfx}" (data/tuning/sfx.json presets or samples)`);
        if ('emit' in a && recipes && !(a.emit in recipes)) err('data/tuning/cues.json', `${at}.emit`, `unknown particle recipe "${a.emit}" (data/tuning/particles.json)`);
      }),
    );
  }
  if (tuning.sfx) {
    const { presets, samples } = tuning.sfx;
    const sfxRef = (file: string, path: string, name: string | undefined) => {
      if (name !== undefined && !(name in presets) && !(name in samples)) err(file, path, `unknown sfx "${name}" (data/tuning/sfx.json presets or samples)`);
    };
    for (const [ev, def] of Object.entries(tuning.sfx.events)) sfxRef('data/tuning/sfx.json', `events.${ev}.sfx`, def.sfx);
    const walk = (file: string, path: string, e: EffectDef) => {
      sfxRef(file, `${path}.sfx`, e.sfx);
      sfxRef(file, `${path}.impactSfx`, e.impactSfx);
      e.onHit?.forEach((c, i) => walk(file, `${path}.onHit[${i}]`, c));
      e.onExpire?.forEach((c, i) => walk(file, `${path}.onExpire[${i}]`, c));
      e.onGround?.forEach((c, i) => walk(file, `${path}.onGround[${i}]`, c));
    };
    for (const [name, s] of skills) {
      const file = raw.skills.get(name)!.file;
      s.states.forEach((st, i) => st.effects?.forEach((e, j) => walk(file, `states[${i}].effects[${j}]`, e)));
    }
    for (const [name, ad] of adaptations) {
      const file = raw.adaptations.get(name)!.file;
      ad.rules.forEach((r, i) => {
        if ('proc' in r) walk(file, `rules[${i}].proc.spawn`, r.proc.spawn);
        if ('rewrite' in r) r.rewrite.addEffects?.forEach((e, j) => walk(file, `rules[${i}].rewrite.addEffects[${j}]`, e));
      });
    }
  }

  // 4. Effect types against the registry.
  if (opts.effectTypes) {
    const known = new Set(opts.effectTypes);
    const check = (file: string, path: string, e: EffectDef) => {
      if (!known.has(e.type)) err(file, `${path}.type`, `unknown effect type "${e.type}" (known: ${[...known].sort().join(', ')})`);
      e.onHit?.forEach((c, i) => check(file, `${path}.onHit[${i}]`, c));
      e.onExpire?.forEach((c, i) => check(file, `${path}.onExpire[${i}]`, c));
      e.onGround?.forEach((c, i) => check(file, `${path}.onGround[${i}]`, c));
    };
    for (const [name, s] of skills) {
      const file = raw.skills.get(name)!.file;
      s.states.forEach((st, i) => st.effects?.forEach((e, j) => check(file, `states[${i}].effects[${j}]`, e)));
    }
    for (const [name, ad] of adaptations) {
      const file = raw.adaptations.get(name)!.file;
      ad.rules.forEach((r, i) => {
        if ('proc' in r) check(file, `rules[${i}].proc.spawn`, r.proc.spawn);
        if ('rewrite' in r) r.rewrite.addEffects?.forEach((e, j) => check(file, `rules[${i}].rewrite.addEffects[${j}]`, e));
      });
    }
  }

  if (errors.length > 0 || !config) return { content: null, errors };
  return { content: { config, tuning: tuning as Tuning, characters, skills, adaptations, rooms, bosses, encounters }, errors };
}

/** Deep merge for `extends`: objects by key, arrays by index (`{}` keeps the parent's element). */
export function mergeExtends(parent: unknown, child: unknown): unknown {
  if (isObject(child) && Object.keys(child).length === 0) return parent;
  if (Array.isArray(parent) && Array.isArray(child)) {
    const out = parent.slice();
    child.forEach((c, i) => {
      out[i] = i < parent.length ? mergeExtends(parent[i], c) : c;
    });
    return out;
  }
  if (isObject(parent) && isObject(child)) {
    const out: Record<string, unknown> = { ...parent };
    for (const [k, v] of Object.entries(child)) out[k] = k in parent ? mergeExtends(parent[k], v) : v;
    return out;
  }
  return child;
}

function resolveExtends(
  files: Map<string, { file: string; data: unknown }>,
  name: string,
  err: (file: string, path: string, message: string) => void,
): Record<string, unknown> | null {
  const self = files.get(name)!;
  let data = self.data as Record<string, unknown>;
  const chain = [name];
  let parentName = data.extends;
  let merged: Record<string, unknown> = data;
  while (typeof parentName === 'string') {
    if (chain.includes(parentName)) {
      err(self.file, 'extends', `extends cycle: ${[...chain, parentName].join(' → ')}`);
      return null;
    }
    if (chain.length > MAX_EXTENDS_DEPTH) {
      err(self.file, 'extends', `extends chain deeper than ${MAX_EXTENDS_DEPTH}: ${chain.join(' → ')}`);
      return null;
    }
    const parent = files.get(parentName);
    if (!parent) {
      err(self.file, 'extends', `unknown parent "${parentName}"`);
      return null;
    }
    chain.push(parentName);
    data = parent.data as Record<string, unknown>;
    const { id: _id, extends: _ext, ...inherited } = data;
    merged = mergeExtends(inherited, merged) as Record<string, unknown>;
    parentName = data.extends;
  }
  return merged;
}

/** Per-rank arrays must have exactly maxRank entries. */
function checkRankArrays(v: unknown, maxRank: number, path: string, err: (path: string, msg: string) => void): void {
  if (Array.isArray(v)) {
    if (v.length > 0 && v.every((x) => typeof x === 'number')) {
      if (v.length !== maxRank) err(path, `per-rank array has ${v.length} values but maxRank is ${maxRank}`);
      return;
    }
    v.forEach((x, i) => checkRankArrays(x, maxRank, `${path}[${i}]`, err));
  } else if (isObject(v)) {
    for (const [k, x] of Object.entries(v)) checkRankArrays(x, maxRank, path ? `${path}.${k}` : k, err);
  }
}

function formatPath(path: readonly PropertyKey[]): string {
  return path.map((p, i) => (typeof p === 'number' ? `[${p}]` : `${i > 0 ? '.' : ''}${String(p)}`)).join('');
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Holds the live content. `reload` validates first and keeps the old content
 * on error, so a bad edit in the debug panel never breaks a running game.
 */
export class ContentStore {
  private listeners = new Set<(c: Content) => void>();

  private files: Record<string, unknown> | null = null;

  constructor(public content: Content, private opts: LoadOptions = {}) {}

  static load(files: Record<string, unknown>, opts: LoadOptions = {}): { store: ContentStore | null; errors: ContentError[] } {
    const { content, errors } = loadContent(files, opts);
    const store = content ? new ContentStore(content, opts) : null;
    if (store) store.files = files;
    return { store, errors };
  }

  /**
   * Check every effect `type` in the data against the registered ones, now and on every reload.
   * Call it once all effect types are registered; boot should throw on the errors it returns.
   */
  requireEffectTypes(types: Iterable<string>): ContentError[] {
    this.opts = { ...this.opts, effectTypes: [...types] };
    return this.files ? loadContent(this.files, this.opts).errors : [];
  }

  reload(files: Record<string, unknown>): ContentError[] {
    const { content, errors } = loadContent(files, this.opts);
    if (!content) return errors;
    this.files = files;
    this.content = content;
    for (const cb of [...this.listeners]) cb(content);
    return [];
  }

  /** Characters rebuild their skills at the next action boundary. Returns unsubscribe. */
  onChange(cb: (c: Content) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
}
