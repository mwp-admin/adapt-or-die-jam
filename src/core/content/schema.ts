// Zod schemas for every file in data/. docs/DATA_FORMAT.md explains them.
// Objects are strict: unknown fields are errors, so typos never pass silently.
import { z } from 'zod';
import { ExprError, parseExpr } from '../expr';

const id = z.string().regex(/^[a-z][a-z0-9_]*$/, 'ids are lowercase words: a-z, 0-9, _');
/** code building-block names (effect types, AI brains) may be camelCase */
const typeName = z.string().regex(/^[a-z][a-zA-Z0-9_]*$/, 'type names are single words');
const tag = z.string().regex(/^!?[a-zA-Z][a-zA-Z0-9_]*$/, 'tags are single words');
const tagList = z.array(tag);

// One schema (not a union) so errors say what is wrong instead of "Invalid input".
function numSchema<T>(allowRank: boolean): z.ZodType<T> {
  return z.unknown().check((ctx) => {
    const v = ctx.value;
    const fail = (message: string) => ctx.issues.push({ code: 'custom', input: v, message });
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) fail('must be a finite number');
    } else if (typeof v === 'string') {
      try {
        parseExpr(v);
      } catch (e) {
        fail(`bad expression "${v}": ${e instanceof ExprError ? e.message : String(e)}`);
      }
    } else if (Array.isArray(v)) {
      if (!allowRank) fail('per-rank arrays are only allowed in adaptations');
      else if (v.length === 0 || !v.every((x) => typeof x === 'number')) fail('per-rank array must be non-empty numbers');
    } else {
      fail(allowRank ? 'must be a number, an expression or a per-rank array' : 'must be a number or an expression');
    }
  }) as unknown as z.ZodType<T>;
}

/** number | "expression" (skills, characters). */
export const Num = numSchema<number | string>(false);
/** number | "expression" | per-rank array (adaptations). */
export const RankNum = numSchema<number | string | number[]>(true);
type NumSchema = typeof Num | typeof RankNum;

/** Stats that mods can change by name. */
export const EFFECT_STATS = [
  'damage', 'count', 'spread', 'size', 'speed', 'range', 'duration', 'chain', 'pierce',
  'bounce', 'knockback', 'homing', 'radius', 'arc', 'amount', 'time', 'dps', 'slow',
] as const;

export interface EffectDef {
  type: string;
  tags?: string[];
  at?: number | string | number[];
  vfx?: string;
  /** a preset in tuning/sfx.json (type `sfx`) */
  sfx?: string;
  /** projectiles: a sound (preset or recording) played where the shot lands */
  impactSfx?: string;
  color?: string;
  status?: string;
  targets?: 'enemies' | 'all';
  playerDamageMul?: number;
  onHit?: EffectDef[];
  onExpire?: EffectDef[];
  /** lobs: what spawns where the shot lands (at the landing point) */
  onGround?: EffectDef[];
  [stat: string]: unknown;
}

function effectSchema(n: NumSchema): z.ZodType<EffectDef> {
  const stats = Object.fromEntries(EFFECT_STATS.map((s) => [s, n.optional()]));
  const schema: z.ZodType<EffectDef> = z.lazy(() =>
    z.strictObject({
      type: typeName,
      tags: tagList.optional(),
      at: n.optional(),
      vfx: z.string().optional(),
      sfx: id.optional(),
      impactSfx: id.optional(),
      /** projectiles: the flight path (default straight); `sine` swings it sideways by `wobble` m at `wobbleHz` */
      path: z.enum(['straight', 'sine']).optional(),
      wobble: z.number().min(0).optional(),
      wobbleHz: z.number().positive().optional(),
      /** projectiles: tail length and width, x the values in tuning/trails.json */
      trailLife: z.number().min(0).optional(),
      trailWidth: z.number().min(0).optional(),
      pitch: n.optional(),
      volume: n.optional(),
      /** summon: the character id to call */
      who: id.optional(),
      /** summon: most of its adds alive at once */
      cap: n.optional(),
      /** telegraph vfx and strikes (swing, shockwave): the zone's shape, the same word for the hitbox, the telegraph and the look; one language for every attack (arc | circle | ring | rect). Left out it follows the fields below */
      shape: z.enum(['arc', 'circle', 'ring', 'rect']).optional(),
      /** strikes: how hard it lands, the cue map's row (default: by damage, cues.json heavyAt/finisherAt) */
      weight: z.enum(['light', 'heavy', 'finisher', 'boss']).optional(),
      /** telegraph vfx and strikes: a rect lane this wide (m) and `length` long (default `radius`) */
      width: n.optional(),
      length: n.optional(),
      /** telegraph vfx: a ring's danger band from `inner` to `outer` (m) */
      inner: n.optional(),
      outer: n.optional(),
      /** hitbox: how far in front of the owner its centre sits */
      offset: n.optional(),
      /** projectiles: metres a hit germ is dragged toward the owner (germs with poise are not pulled) */
      pull: n.optional(),
      /** engulf: HP the owner gets back, and the fraction of max HP a germ must be at or below to be swallowed */
      heal: n.optional(),
      below: n.optional(),
      color: z.string().optional(),
      status: id.optional(),
      /** who a strike hits: the owner's enemies (default) or everyone alive but the owner (blasts) */
      targets: z.enum(['enemies', 'all']).optional(),
      /** a strike's damage x this when the target is on the player's team (blasts that hurt germs more than you) */
      playerDamageMul: z.number().min(0).optional(),
      onHit: z.array(schema).optional(),
      onExpire: z.array(schema).optional(),
      onGround: z.array(schema).optional(),
      /** zones: a puddle left open `hatchAfter` s spawns `hatchCount` germs with this character id (the Puffball's spores) */
      hatch: id.optional(),
      hatchAfter: z.number().positive().optional(),
      hatchCount: z.number().int().min(1).optional(),
      ...stats,
    }),
  ) as z.ZodType<EffectDef>;
  return schema;
}
export const Effect = effectSchema(Num);
export const RankEffect = effectSchema(RankNum);

export const EXIT_ON = ['release', 'landed', 'hitWall', 'hitTarget'] as const;
export const FACE = ['aim', 'move', 'target', 'lock'] as const;

export const State = z.strictObject({
  name: id,
  duration: Num,
  exitOn: z.array(z.enum(EXIT_ON)).optional(),
  steer: Num.optional(),
  gravity: Num.optional(),
  face: z.enum(FACE).optional(),
  interruptible: z.boolean().optional(),
  /** body-animation pose this state plays (a key of tuning/anim.json `poses`); defaults to `states[name]` there */
  anim: id.optional(),
  /** behaviour tags with data; `true` for tags without data */
  tags: z.record(tag, z.unknown()).optional(),
  effects: z.array(Effect).optional(),
});
export type StateDef = z.infer<typeof State>;

export const Skill = z.strictObject({
  id,
  extends: id.optional(),
  /** display name and one-line description for UI (Gene Lab, tooltips); the id is shown when absent */
  name: z.string().min(1).optional(),
  text: z.string().optional(),
  tags: tagList.default([]),
  priority: z.number().int().min(0).max(10).default(0),
  cooldown: Num.default(0),
  requires: tagList.optional(),
  states: z.array(State).min(1, 'a skill needs at least one state'),
});
export type SkillDef = z.infer<typeof Skill>;

export const SLOTS = ['jump', 'dash', 'primary', 'secondary', 'special'] as const;
export type SlotName = (typeof SLOTS)[number];

export const Slot = z.strictObject({
  tap: z.array(id).min(1).optional(),
  hold: id.optional(),
  airTap: id.optional(),
  airHold: id.optional(),
  holdTime: z.number().positive().optional(),
  comboGrace: z.number().min(0).optional(),
  /** grounded only: while the button stays down, keep pressing the tap combo */
  repeat: z.boolean().optional(),
});
export type SlotDef = z.infer<typeof Slot>;

export const CHARACTER_STATS = [
  'maxHp', 'moveSpeed', 'accel', 'decel', 'airControl', 'turnRate',
  'gravity', 'fallGravityMul', 'coyoteTime', 'size', 'poise', 'knockTime', 'knockScale',
] as const;

/** Parts a model can carry (builders in game/render/Model.ts). Animatable ones are named nodes: tail, cilia_N, tentacle_N, nucleus, pore, bubble_N. */
export const MODEL_PARTS = ['nucleus', 'tail', 'cilia', 'tentacles', 'pore', 'bubbles', 'bumps', 'shell', 'pseudopod', 'eyes', 'mitts', 'cap', 'plate', 'segments', 'spikes'] as const;
const ModelPart = z.strictObject({
  part: z.enum(MODEL_PARTS),
  color: z.string().optional(),
  /** how many (cilia, tentacles, bumps, bubbles, nucleus lobes) */
  count: z.number().int().min(1).max(40).optional(),
  /** thickness / blob size, relative to the body radius */
  size: z.number().positive().optional(),
  /** how far it reaches, relative to the body radius */
  length: z.number().positive().optional(),
  /** where on the body it sits (+Z is the face) */
  at: z.enum(['front', 'back', 'around', 'top', 'inside']).optional(),
});
const ModelBody = z.strictObject({
  /** `lobed` merges `lobes` overlapping blobs into one lumpy body */
  kind: z.enum(['sphere', 'capsule', 'lobed']).default('sphere'),
  /** sphere/lobed: radius multiplier per axis; capsule: [width, _, total length] */
  axes: z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]).optional(),
  lobes: z.number().int().min(2).max(8).optional(),
  /** seeded vertex noise: no two germs are the same shape */
  noise: z.strictObject({ amount: z.number().min(0), freq: z.number().positive() }).optional(),
  /** `membrane` is the translucent physical look: sheen, clearcoat, fresnel rim */
  material: z
    .strictObject({
      kind: z.enum(['matte', 'membrane']).default('matte'),
      opacity: z.number().min(0.1).max(1).optional(),
      roughness: z.number().min(0).max(1).optional(),
      sheen: z.number().min(0).max(1).optional(),
      clearcoat: z.number().min(0).max(1).optional(),
      rim: z.strictObject({ color: z.string(), power: z.number().positive(), strength: z.number().min(0) }).optional(),
    })
    .optional(),
});

/** The shared character look (game/render/GlbMaterial.ts): wrap light, floor bounce, rim, wet glint, fake translucency, a pulsing core. Colours default to the body's. */
const CharLook = z.strictObject({
  /** 0..1: how far the light wraps past the terminator (soft, coloured shadows) */
  wrap: z.number().min(0).max(1).optional(),
  /** 0..1: a view-space specular glint that doesn't depend on where the key light is */
  wet: z.number().min(0).max(1).optional(),
  /** 0..1: a soft grazing-angle haze */
  sheen: z.number().min(0).max(1).optional(),
  /** warm light thrown up from the floor onto the undersides */
  bounce: z.strictObject({ color: z.string().optional(), strength: z.number().min(0).optional() }).optional(),
  /** fresnel glow at the silhouette; overrides `glb.rim` (strength 0 turns it off) */
  rim: z.strictObject({ color: z.string().optional(), power: z.number().positive().optional(), strength: z.number().min(0).optional() }).optional(),
  /** fake subsurface: light bleeding through the thin edges */
  translucency: z.strictObject({ color: z.string().optional(), strength: z.number().min(0).optional(), power: z.number().positive().optional() }).optional(),
  /** an emissive core seen through the body that pulses (`hz` should match anim.json idle.breath.hz) */
  core: z.strictObject({ color: z.string().optional(), strength: z.number().min(0).optional(), sharpness: z.number().positive().optional(), hz: z.number().min(0).optional(), depth: z.number().min(0).max(1).optional() }).optional(),
});
export type CharLookDef = z.infer<typeof CharLook>;

/** A GLB body (game/render/Model.ts): fitted so its longest side spans the body's diameter, then `scale`d, turned by `yaw` and moved by `offset`. */
const ModelGlb = z.strictObject({
  /** path under the site base, e.g. `models/spitter.glb` */
  file: z.string().regex(/^[\w./-]+\.glb$/, 'a .glb path under public/'),
  /** multiplier on the fitted size */
  scale: z.number().positive().default(1),
  /** degrees about y added to the body's facing (a GLB is expected to face +Z) */
  yaw: z.number().default(0),
  /** multiplies every material's colour (one GLB reused for another germ: a pale model, a warm tint) */
  tint: z.string().regex(/^#[0-9a-fA-F]{3,8}$/).optional(),
  /** shift of the centre, in body radii: [right, up, forward] */
  offset: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  /** < 1 makes every material translucent (the white cell's membrane) */
  opacity: z.number().min(0.1).max(1).optional(),
  roughness: z.number().min(0).max(1).optional(),
  /** a fresnel glow at the silhouette so the body pops off the floor (same as `body.material.rim`) */
  rim: z.strictObject({ color: z.string(), power: z.number().positive(), strength: z.number().min(0) }).optional(),
  /** tuning/clips.json clip name -> the clip's name in this file, where the file names it differently (`{ "run": "Armature|Run_A" }`) */
  clipNames: z.record(z.string(), z.string()).optional(),
  /** the shared look for this body; overrides `model.look` */
  material: CharLook.optional(),
});
export type GlbDef = z.infer<typeof ModelGlb>;

/** The four germ families (GDD 8): each covers the same jobs its own way. */
export const FAMILIES = ['bacteria', 'virus', 'fungus', 'parasite'] as const;
export type Family = (typeof FAMILIES)[number];

export const Character = z.strictObject({
  id,
  extends: id.optional(),
  tags: tagList.default([]),
  team: id,
  /** germ family; encounters pick 2 per room */
  family: z.enum(FAMILIES).optional(),
  /** 1 = from the first incursion, 2 = from threat 2, 3 = from threat 3 (encounters only spawn germs with tier <= threat) */
  tier: z.number().int().min(1).max(3).optional(),
  /** how room encounters spend on this germ (tuning/encounter.json): `cost` of the wave budget, pick `weight`, at most `cap` per wave */
  encounter: z.strictObject({
    cost: z.number().positive().default(1),
    weight: z.number().positive().default(1),
    cap: z.number().int().positive().optional(),
  }).optional(),
  input: z.union([
    z.literal('player'),
    z.looseObject({ ai: typeName }).check((ctx) => {
      for (const [k, v] of Object.entries(ctx.value)) {
        if (k !== 'ai' && typeof v !== 'number' && typeof v !== 'string') {
          ctx.issues.push({ code: 'custom', input: v, path: [k], message: 'AI params must be numbers or strings' });
        }
      }
    }),
  ]),
  model: z.strictObject({
    shape: z.string(),
    color: z.string(),
    radius: z.number().positive(),
    body: ModelBody.optional(),
    parts: z.array(ModelPart).default([]),
    /** An authored mesh in place of the procedural body + parts (which stay as the fallback if the file doesn't load). */
    glb: ModelGlb.optional(),
    /** the shared character look (wrap light, bounce, rim, glint...) over the defaults; applies to the procedural body and to a GLB */
    look: CharLook.optional(),
    /** the body breathes: scale swings by +-`amount` at `hz` */
    pulse: z.strictObject({ amount: z.number().positive(), hz: z.number().positive(), /** emissive intensity at the top of the pulse (0 at the bottom), in the body colour */ glow: z.number().min(0).optional() }).optional(),
    /** overrides on top of tuning/anim.json, merged key by key (`{ "amount": 0.6, "poses": { "strike": { "stretch": 0.9 } } }`); checked by resolveAnim */
    anim: z.record(z.string(), z.unknown()).optional(),
  }),
  stats: z.strictObject({
    maxHp: z.number().positive(),
    moveSpeed: z.number().min(0),
    ...Object.fromEntries(CHARACTER_STATS.slice(2).map((s) => [s, z.number().optional()])),
  }),
  slots: z.partialRecord(z.enum(SLOTS), Slot).default({}),
  reactions: z.strictObject({ damaged: id.optional(), death: id.optional() }).default({}),
  dna: z.number().min(0).default(0),
  /** what eating this germ teaches the cell ("you become what you eat"): the offer favours adaptations with these tags */
  dnaTags: z.array(typeName).default([]),
  adaptations: z.array(id).default([]),
  /** Damage multiplier per attacking tag (<1 resists, >1 is a weakness): `{ "swing": 0.2, "proc": 1.5 }`. The strongest match wins. */
  resist: z.record(typeName, z.number().min(0)).default({}),
});
export type CharacterDef = z.infer<typeof Character> & { stats: Record<string, number> };
export type ModelDef = NonNullable<CharacterDef['model']>;

export const EVENTS = [
  'cast', 'hit', 'kill', 'finisher', 'chargeFull', 'jump', 'land', 'dash', 'damaged', 'eat', 'proc', 'stateStart', 'tick',
] as const;

const Proc = z.strictObject({
  on: z.enum(EVENTS),
  match: tagList.optional(),
  target: tagList.optional(),
  min: z.record(z.string(), RankNum).optional(),
  chance: RankNum.optional(),
  cooldown: RankNum.optional(),
  every: z.number().int().positive().optional(),
  at: z.enum(['self', 'target', 'event']).optional(),
  dir: z.enum(['aim', 'facing', 'event', 'nearestEnemy']).optional(),
  spawn: RankEffect,
});
const Mod = z.strictObject({
  match: tagList,
  add: z.record(z.string(), RankNum).optional(),
  mul: z.record(z.string(), RankNum).optional(),
});
const Rewrite = z.strictObject({
  match: tagList,
  states: z.string().default('all'),
  addTags: z.record(tag, z.unknown()).optional(),
  addEffects: z.array(RankEffect).optional(),
  addSkillTags: tagList.optional(),
});
const Bind = z.strictObject({
  slot: z.enum(SLOTS),
  tap: id.optional(),
  hold: id.optional(),
  airTap: id.optional(),
  airHold: id.optional(),
});
export const Rule = z.union([
  z.strictObject({ proc: Proc }),
  z.strictObject({ mod: Mod }),
  z.strictObject({ rewrite: Rewrite }),
  z.strictObject({ bind: Bind }),
]);
export type RuleDef = z.infer<typeof Rule>;
export type ProcDef = z.infer<typeof Proc>;
export type ModDef = z.infer<typeof Mod>;
export type RewriteDef = z.infer<typeof Rewrite>;
export type BindDef = z.infer<typeof Bind>;

/** The body parts the cell can grow (src/game/render/CellLook.ts has one builder per name). */
export const LOOK_PARTS = ['spikes', 'bumps', 'halo', 'tail', 'orbs', 'glow'] as const;
/** Where on the body a part sits (parts that wrap the whole body ignore it). */
export const LOOK_AT = ['around', 'front', 'back', 'top'] as const;
const perRank = z.union([z.number().positive(), z.array(z.number().positive()).min(1)]);
/** What an adaptation looks like on the cell. `count` and `size` may be per-rank arrays; plain numbers grow by `grow` per extra rank. */
export const Look = z.strictObject({
  part: z.enum(LOOK_PARTS),
  color: z.string().regex(/^#[0-9a-fA-F]{3,6}$/, 'color is #rgb or #rrggbb'),
  count: perRank.optional(),
  size: perRank.optional(),
  at: z.enum(LOOK_AT).optional(),
  grow: z.number().min(0).default(0.5),
});
export type LookDef = z.infer<typeof Look>;
/** One look or a list of them; always a list once loaded. */
const Looks = z.union([Look, z.array(Look).min(1)]).transform((l) => (Array.isArray(l) ? l : [l]));

export const Adaptation = z.strictObject({
  id,
  name: z.string().min(1),
  desc: z.string(),
  kind: z.enum(['proc', 'mod', 'rewrite']),
  /** what it is about ("dash", "projectile", "shockwave"): matched against the DNA eaten so far to weight the offer */
  tags: z.array(typeName).default([]),
  risk: z.enum(['safe', 'risky']).default('safe'),
  maxRank: z.number().int().min(1).default(1),
  /** false = never in the DNA offer (still grantable from the debug panel and tests). */
  offered: z.boolean().default(true),
  /** "you become what you eat": parts the cell grows while this is owned, bigger with rank. */
  look: Looks.optional(),
  rules: z.array(Rule).min(1),
});
export type AdaptationDef = z.infer<typeof Adaptation>;

export const Config = z.strictObject({
  id: z.literal('config'),
  fixedHz: z.number().int().positive().default(60),
  inputBuffer: z.number().min(0).default(0.12),
  procScale: z.number().min(0).max(1).default(0.5),
  maxProcDepth: z.number().int().min(0).default(2),
  /** master volume, 0..1 (M mutes everything) */
  volume: z.number().min(0).max(1).default(0.6),
  /** per-bus volume on top of the master: sound effects, the music loop, the ambient bed (heartbeat + blood flow) */
  sfxVolume: z.number().min(0).max(1).default(1),
  musicVolume: z.number().min(0).max(1).default(0.5),
  ambientVolume: z.number().min(0).max(1).default(0.6),
});
export type ConfigDef = z.infer<typeof Config>;

const V3 = z.tuple([z.number(), z.number(), z.number()]);

/** data/rooms/*.json: grey-box geometry plus spawn points. */
export const Room = z.strictObject({
  id,
  floor: z.strictObject({ y: z.number(), size: z.tuple([z.number().positive(), z.number().positive()]) }),
  spawn: V3,
  boxes: z.array(z.strictObject({ pos: V3, size: z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]), kind: id })),
  dummies: z.array(V3).default([]),
});
export type RoomDef = z.infer<typeof Room>;

/** One attack a boss may pick: press `slot` when the target is minRange..maxRange away, then rest `gap` s after it ends. */
export const BossPattern = z.strictObject({
  slot: z.enum(SLOTS),
  weight: z.number().positive().default(1),
  minRange: z.number().min(0).default(0),
  maxRange: z.number().positive(),
  gap: z.number().min(0).default(1),
}).check((ctx) => {
  if (ctx.value.minRange >= ctx.value.maxRange) ctx.issues.push({ code: 'custom', input: ctx.value, path: ['minRange'], message: 'minRange must be below maxRange' });
});
/**
 * A boss phase starts when HP drops below `hpBelow` (a fraction; the first phase is 1). `enter` is a slot pressed once on
 * the change (its skill should out-prioritise attacks and set the `invulnerable` tag for its length). `speedMul` scales moveSpeed.
 */
export const BossPhase = z.strictObject({
  id,
  hpBelow: z.number().gt(0).max(1),
  enter: z.enum(SLOTS).optional(),
  speedMul: z.number().positive().default(1),
  patterns: z.array(BossPattern).min(1),
});
/** data/bosses/*.json: pattern lists and phases for a boss character (`character`, whose input is `{ "ai": "boss", "boss": "<id>" }`). */
export const Boss = z.strictObject({
  id,
  character: id,
  name: z.string().min(1),
  phases: z.array(BossPhase).min(1),
}).check((ctx) => {
  const b = ctx.value;
  const fail = (path: (string | number)[], message: string) => ctx.issues.push({ code: 'custom', input: b, path, message });
  b.phases.forEach((p, i) => {
    if (i === 0 && p.hpBelow !== 1) fail(['phases', 0, 'hpBelow'], 'the first phase must start at 1');
    if (i > 0 && p.hpBelow >= b.phases[i - 1]!.hpBelow) fail(['phases', i, 'hpBelow'], 'phase thresholds must fall');
    if (b.phases.findIndex((q) => q.id === p.id) !== i) fail(['phases', i, 'id'], `duplicate phase id "${p.id}"`);
  });
});
export type BossDef = z.infer<typeof Boss>;
export type BossPhaseDef = z.infer<typeof BossPhase>;

/** data/encounters/<incursion>.json: what fights each room of an incursion. Counts are per wave; `delay` is seconds after the previous wave is cleared (after room start for the first). */
export const Encounter = z.strictObject({
  id,
  /** Hand-authored rooms. Leave out to roll every room from the germ pool (`rollRoom`, tuning/encounter.json). */
  rooms: z.array(z.strictObject({
    waves: z.array(z.strictObject({ delay: z.number().min(0).default(1), spawn: z.record(id, z.number().int().positive()) })).min(1),
  })).min(1).optional(),
  /** germs of tier <= threat can appear (GDD 8.3); the incursion's threat overrides this when the run knows it */
  threat: z.number().int().min(1).default(1),
  /** the boss when the run doesn't roll one */
  boss: id,
  /** A germ forced into the last wave of the last combat room before the boss, whatever its tier (a taste of what the next threat holds). */
  finale: z.strictObject({ germ: id, count: z.number().int().positive().default(1) }).optional(),
  /** per difficulty step above 1: +this fraction of germ HP and of germ count */
  hpMulPerDifficulty: z.number().min(0).default(0),
  countMulPerDifficulty: z.number().min(0).default(0),
});
export type EncounterDef = z.infer<typeof Encounter>;

/** data/tuning/encounter.json: how a room's germs are rolled (src/game/encounter/roll.ts). Wave budget = base + perRoom * roomIndex + perWave * waveIndex, spent on germs by their `encounter.cost`. */
export const EncounterTuning = z.strictObject({
  id: z.literal('encounter'),
  /** families per room (each wave opens with one germ of each family, the rest of the budget is spent at random) */
  families: z.number().int().min(1).max(4),
  /** waves per room: [first room, last room], growing with the room index */
  waves: z.tuple([z.number().int().min(1), z.number().int().min(1)]),
  budget: z.strictObject({ base: z.number().positive(), perRoom: z.number().min(0), perWave: z.number().min(0) }),
  /** seconds after the previous wave is cleared (first wave: after room start) */
  delay: z.tuple([z.number().min(0), z.number().min(0)]),
  /** a wave never has more germs than this, whatever the difficulty scaling */
  maxAlive: z.number().int().positive(),
  /** seconds a slain germ stays in the combat world (death reaction, kill fx) before RunSim takes it out */
  corpseSeconds: z.number().positive(),
});
export type EncounterTuningDef = z.infer<typeof EncounterTuning>;

/** data/tuning/packs.json: germ packs placed along a generated level (src/game/encounter/packs.ts). Pack budget = base + perSection * section, spent on germs by their `encounter.cost`. */
export const PacksTuning = z.strictObject({
  id: z.literal('packs'),
  /** families per section: every pack of a section is made of these (a section is a stretch of the path) */
  families: z.number().int().min(1).max(4),
  budget: z.strictObject({ base: z.number().positive(), perSection: z.number().min(0) }),
  /** a pack never has more germs than this */
  maxGerms: z.number().int().positive(),
  /** a pack gets at least this many germs: when the budget runs out early, the cheapest germs of its families top it up (caps still hold) */
  minGerms: z.number().int().positive(),
  /** germs of a pack stand in a blob this wide (radius, m) and at least `gap` apart when the space allows */
  spread: z.number().positive(),
  gap: z.number().min(0),
  /** a pack stays dormant (not spawned) until the player is this close to its centre; then its germs are telegraphed and appear */
  wakeRadius: z.number().positive(),
  /** never more germs alive (or telegraphing) at once; a pack that would go over waits at its wake radius until there is room */
  maxAlive: z.number().int().positive(),
  /** walkable m² per pack: a level holds at least `level.packs` packs and more as its floor area grows (bigger arena, more packs) */
  areaPerPack: z.number().positive(),
  /** a level never holds more packs than this, however big */
  maxPacks: z.number().int().positive(),
});
export type PacksTuningDef = z.infer<typeof PacksTuning>;

export const Arena = z.strictObject({ id: z.literal('arena'), radius: z.number().positive() });

export const Dna = z.strictObject({
  id: z.literal('dna'),
  magnetRadius: z.number().min(0),
  magnetSpeed: z.number().min(0),
  pickupRadius: z.number().min(0),
  firstPick: z.number().positive(),
  growth: z.number().min(1),
  offer: z.strictObject({
    choices: z.number().int().positive(),
    maxRisky: z.number().int().min(0),
    pause: z.boolean(),
    /** card line on an option the DNA eaten favours: "<fedLabel>: shelled x3" */
    fedLabel: z.string().default('fed by'),
    /** a pick waits until no death skill is still playing, plus this many seconds (so a pop reads before the card covers it) */
    afterDeath: z.number().min(0).default(0),
  }),
  /** an adaptation's offer weight is x(1 + share of eaten DNA tags it matches x weightBoost); 0 = off */
  weightBoost: z.number().min(0).default(0),
});

export const Waves = z.strictObject({
  id: z.literal('waves'),
  firstDelay: z.number().min(0),
  nextAfter: z.number().positive(),
  nextWhenClearedAfter: z.number().min(0),
  spawnMinDist: z.number().min(0),
  spawnTell: z.number().min(0),
  /** each wave: character id -> count */
  list: z.array(z.record(id, z.number().int().min(0))).min(1),
  afterLast: z.strictObject({
    repeatLast: z.boolean(),
    hpMulPerWave: z.number().positive(),
    addOneEvery: z.number().int().positive(),
  }),
});

export const Camera = z.strictObject({
  id: z.literal('camera'),
  pitchDeg: z.number().min(0).max(90),
  yawDeg: z.number(),
  distance: z.number().positive(),
  fov: z.number().positive().max(179),
  /** 1/s, exponential follow. */
  followSharpness: z.number().min(0),
  /** World units the view leans toward aim. */
  aimLead: z.number().min(0),
  /** Added to the room half-extents when clamping the view focus (negative keeps the void out of frame). */
  boundsMargin: z.number().optional(),
  /** Camera-side walls near the player fade to `opacity` (1/s `sharpness`). */
  wallFade: z
    .strictObject({ distance: z.number().positive(), opacity: z.number().min(0).max(1), sharpness: z.number().positive() })
    .optional(),
});

/** data/tuning/gen.json: the parts random adaptations are rolled from (src/core/adapt/generate.ts). */
const words = z.array(z.string().min(1)).min(1);
export const Gen = z.strictObject({
  id: z.literal('gen'),
  /** chance each offer card is freshly rolled (the rest: hand-made ones and rank-ups) */
  share: z.number().min(0).max(1),
  /** of the rolled ones: trigger -> effect (the rest are boosts) */
  procShare: z.number().min(0).max(1),
  riskyChance: z.number().min(0).max(1),
  /** risky rolls are this much stronger, and get a drawback */
  riskyPower: z.number().min(1),
  maxRank: z.number().int().min(1),
  /** strength per rank (index 0 = rank 1) */
  rankPower: z.array(z.number().positive()).min(1),
  /** risky rolls also grow this (an angry glow) */
  riskyLook: Look,
  /** every roll is scaled by a random number in this range */
  roll: z.tuple([z.number().positive(), z.number().positive()]),
  triggers: z.array(z.strictObject({
    id, word: words, text: z.string(), weight: z.number().positive().default(1),
    /** how strong a payload is on this trigger (rare triggers hit harder) */
    power: z.number().positive(),
    /** where `at: target` payloads land, for the text: "it" or "you" */
    where: z.string(),
    /** where on the body the payload's part grows ("dash" -> back, "swing" -> front) */
    look: z.strictObject({ at: z.enum(LOOK_AT) }).optional(),
    proc: z.strictObject({
      on: z.enum(EVENTS), match: tagList.optional(), target: tagList.optional(), chance: z.number().min(0).max(1).optional(),
      cooldown: z.number().min(0).optional(), every: z.number().int().positive().optional(), at: z.enum(['self', 'target', 'event']),
    }),
  })).min(1),
  payloads: z.array(z.strictObject({
    id, word: words, text: z.string(), weight: z.number().positive().default(1),
    dir: z.enum(['aim', 'facing', 'event', 'nearestEnemy']).optional(),
    /** extra adaptation tags this payload gives a roll (its spawn type and spawn tags always count) */
    tags: z.array(typeName).default([]),
    /** stats scaled by power x roll x rank */
    scale: z.array(z.enum(EFFECT_STATS)).default(['damage']),
    look: Look,
    spawn: Effect,
  })).min(1),
  boosts: z.array(z.strictObject({
    id, word: words, text: z.string(), weight: z.number().positive().default(1),
    match: tagList, stat: z.string(), op: z.enum(['add', 'mul']), value: z.number(),
    look: Look,
  })).min(1),
  drawbacks: z.array(z.strictObject({
    id, text: z.string(), weight: z.number().positive().default(1),
    /** only on trigger -> effect rolls ("each trigger costs 1 HP") */
    procOnly: z.boolean().default(false),
    /** a rule; the tag "SELF" is replaced by the rolled adaptation's id */
    rule: Rule,
  })).min(1),
});
export type GenDef = z.infer<typeof Gen>;

/** data/tuning/sfx.json: procedural sound presets (src/audio) and which game events play which. */
const hz = z.number().positive();
/** a number, or [from, to] swept exponentially over the layer */
const sweep = z.union([hz, z.tuple([hz, hz])]);
const SfxLayer = z
  .strictObject({
    wave: z.enum(['sine', 'square', 'sawtooth', 'triangle', 'noise']),
    /** Hz; ignored by `noise` */
    freq: sweep.optional(),
    filter: z.strictObject({ type: z.enum(['lowpass', 'highpass', 'bandpass']), freq: sweep, q: z.number().positive().default(1) }).optional(),
    attack: z.number().min(0).default(0.004),
    decay: z.number().positive(),
    gain: z.number().min(0).max(2).default(1),
    /** seconds after the sound starts */
    delay: z.number().min(0).default(0),
  })
  .refine((l) => l.wave === 'noise' || l.freq !== undefined, { message: 'oscillator layers need a freq', path: ['freq'] });
const SfxPreset = z.strictObject({
  layers: z.array(SfxLayer).min(1),
  gain: z.number().min(0).max(2).default(1),
  /** which volume control and voice pool it belongs to */
  bus: z.enum(['sfx', 'music', 'ambient']).default('sfx'),
  /** base pitch multiplier */
  pitch: z.number().positive().default(1),
  /** random volume, +-fraction (default: tuning `volumeJitter`) */
  volumeJitter: z.number().min(0).max(0.9).optional(),
  /** random pitch, +-fraction (default: tuning `jitter`) */
  jitter: z.number().min(0).max(0.5).optional(),
  /** seconds before this sound may play again (a spin hitting five germs is one thwack) */
  cooldown: z.number().min(0).default(0),
  /** repeats within `window` seconds climb `step` semitones each, up to `max` steps */
  chain: z.strictObject({ step: z.number(), window: z.number().positive(), max: z.number().int().positive(), /** presets with the same group climb one shared ladder (a combo's swing and finisher) */ group: id.optional() }).optional(),
});
/** A recorded sound for a preset name (or a name with no preset): played instead of the synth once loaded, the synth stays the fallback. */
const SfxSample = z.strictObject({
  /** files under `sampleBase`; one is picked at random, never the same twice in a row */
  files: z.array(z.string().min(1)).min(1),
  volume: z.number().min(0).max(2).default(1),
  /** random pitch, +-fraction */
  pitchJitter: z.number().min(0).max(0.5).default(0.05),
  /** base playback rate */
  pitch: z.number().positive().default(1),
  /** copies of this sound playing at once; the oldest is cut */
  maxVoices: z.number().int().positive().default(3),
  /** seconds before it may play again */
  cooldown: z.number().min(0).default(0),
  bus: z.enum(['sfx', 'music', 'ambient']).default('sfx'),
});
export const Sfx = z.strictObject({
  id: z.literal('sfx'),
  /** folder of the sample files, relative to the site root (public/) */
  sampleBase: z.string().default('sfx/'),
  /** preset name -> recorded sound (`play(name)` uses it when loaded, else the preset) */
  samples: z.record(id, SfxSample).default({}),
  /** voices playing at once; the oldest is cut */
  maxVoices: z.number().int().positive(),
  jitter: z.number().min(0).max(0.5),
  /** random volume, +-fraction, so repeats never sound identical */
  volumeJitter: z.number().min(0).max(0.9).default(0.1),
  /** voices playing at once on the other buses */
  busVoices: z.strictObject({ music: z.number().int().positive(), ambient: z.number().int().positive() }).default({ music: 32, ambient: 6 }),
  presets: z.record(id, SfxPreset),
  /** game event -> sound. Events: kill, hurt, playerDeath, pickup, meterFull, cardPick, waveStart, waveClear, resist */
  events: z.record(typeName, z.strictObject({ sfx: id, pitch: z.number().positive().optional(), volume: z.number().min(0).max(2).optional() })),
});
export type SfxTuning = z.infer<typeof Sfx>;
export type SfxPresetDef = z.infer<typeof SfxPreset>;
export type SfxSampleDef = z.infer<typeof SfxSample>;

/** data/tuning/music.json: the music loop and the ambient bed (src/audio/Soundscape.ts). Notes play sfx presets on the `music` bus with pitch = Hz. */
const Note = z.union([z.number().int(), z.array(z.number().int()).min(1), z.null()]);
export const Music = z.strictObject({
  id: z.literal('music'),
  /** tempo at intensity 0 and 1 */
  bpm: z.tuple([z.number().positive(), z.number().positive()]),
  /** the wave at which the music is at full intensity (wave 1 is the quietest) */
  rampWaves: z.number().int().min(2),
  /** intensity moves toward its target by at most this per second */
  smooth: z.number().positive(),
  /** with no germs alive the target drops by this much */
  lull: z.number().min(0).max(1),
  /** a track fades in over this much intensity above its `from` */
  fadeIn: z.number().positive(),
  /** seconds of notes scheduled ahead of the audio clock */
  lookahead: z.number().positive(),
  /** Hz of the key's root note */
  root: z.number().positive(),
  /** semitones above the root: a note is a degree of this (past the end it wraps up an octave) */
  scale: z.array(z.number().int()).min(1),
  /** semitone shift per bar (the loop is as long as this) for tracks that follow it */
  progression: z.array(z.number().int()).min(1),
  tracks: z
    .array(
      z.strictObject({
        name: id,
        preset: id,
        octave: z.number().int().default(0),
        /** 16th notes in a bar: a scale degree, a chord (several), or null for a rest */
        steps: z.array(Note).min(4),
        /** intensity range (0..1) this track plays in */
        from: z.number().min(0).max(1).default(0),
        to: z.number().min(0).max(1).default(1),
        volume: z.number().min(0).max(2).default(1),
        /** false for noise / drums: the preset plays at its own pitch */
        pitched: z.boolean().default(true),
        /** shifts with the progression */
        follow: z.boolean().default(true),
      }),
    )
    .refine((t) => t.every((x) => x.steps.length === t[0]!.steps.length), { message: 'every track needs the same number of steps' }),
  /** Recorded loops, crossfaded by intensity. They replace the synth tracks once loaded (the synth is the fallback); the ambient bed stays. */
  loops: z
    .strictObject({
      /** folder under the site root */
      base: z.string().default('music/'),
      /** loops all play together; each one's gain follows its curve */
      tracks: z
        .array(
          z.strictObject({
            name: id,
            file: z.string().min(1),
            volume: z.number().min(0).max(2).default(1),
            /** seconds into the file where the loop begins and ends (mp3 padding leaves a gap at the file's own ends); omitted = the whole file */
            loopStart: z.number().min(0).optional(),
            loopEnd: z.number().positive().optional(),
            /** [intensity, gain] points, linear between them and flat outside; the gain is square-rooted so a crossfade keeps its power */
            curve: z.array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])).min(1),
          }),
        )
        .min(1),
      /** seconds to ease a gain change */
      ease: z.number().positive().default(0.8),
      /** volume multiplier on the title card and death card */
      idle: z.number().min(0).max(1).default(0.7),
    })
    .optional(),
  ambient: z.strictObject({
    /** a slow thump under everything */
    heartbeat: z.strictObject({ preset: id, bpm: z.number().positive(), volume: z.number().min(0).max(2) }),
    /** filtered noise swells, like blood flow, started every `every` seconds */
    flow: z.strictObject({ preset: id, every: z.number().positive(), volume: z.number().min(0).max(2) }),
  }),
});
export type MusicTuning = z.infer<typeof Music>;

/** data/tuning/readability.json: what the HUD shows so a fixed camera stays fair (src/game/readability.ts). */
const color = z.string().regex(/^#[0-9a-fA-F]{3,8}$/);
export const Readability = z.strictObject({
  id: z.literal('readability'),
  /** an edge arrow, in the germ's colour, for each germ off screen */
  offscreen: z.strictObject({
    /** px the arrow sits in from the screen edge */
    inset: z.number().min(0),
    /** px */
    size: z.number().positive(),
    opacity: z.number().min(0).max(1),
    /** while that germ is winding up an attack */
    alertColor: color,
    alertPulseHz: z.number().positive(),
  }),
  /** red screen-edge vignette and a heartbeat (sfx event `heartbeat`) below `threshold` of max HP */
  lowHp: z.strictObject({
    /** 0..1 fraction of max HP */
    threshold: z.number().min(0).max(1),
    color,
    /** vignette opacity at 1 HP; it grows from 0 at the threshold */
    maxAlpha: z.number().min(0).max(1),
    /** seconds between beats at the threshold, and at 0 HP */
    beatSlow: z.number().positive(),
    beatFast: z.number().positive(),
  }),
  /** the cell blinks while it carries one of these tags */
  iframes: z.strictObject({
    tags: z.array(z.string()).min(1),
    blinkHz: z.number().positive(),
    /** opacity of the cell in the "off" half of the blink (a fraction of its own): dimmed, never hidden */
    dimOpacity: z.number().min(0.05).max(1),
    /** no blink while the cell also carries one of these (the adapt moment: the new part grows in view) */
    steadyTags: z.array(z.string()).default([]),
  }),
  /** the warm pulse on the cell when it takes a hit; the blink leaves the cell solid while it plays */
  hitFlash: z.strictObject({
    color,
    /** emissive intensity at the first frame; it fades to 0 */
    peak: z.number().positive(),
    duration: z.number().positive(),
    /** the membrane's cyan rim is scaled to this while the flash plays (1 = untouched), so the warm colour isn't washed out */
    rimMul: z.number().min(0).max(1).default(1),
    /** how far the body's base colour is lerped toward `color` at the first frame (0 = off); it eases back with the flash */
    bodyTint: z.number().min(0).max(1).default(0),
  }),
  /** a germ's hit flash: its own colour with a white core, so a 3-hit combo never turns every germ the same white */
  germHitFlash: z
    .strictObject({
      /** how far the germ's colour is lerped toward white (0 = its own colour, 1 = pure white) */
      whiteMix: z.number().min(0).max(1),
      /** emissive intensity at the first frame (kept <= 0.5 so the germ stays recognisable) */
      peak: z.number().positive().max(1),
      duration: z.number().positive(),
    })
    .default({ whiteMix: 0.35, peak: 0.5, duration: 0.12 }),
});
export type ReadabilityTuning = z.infer<typeof Readability>;

/** data/tuning/hints.json: one-time tips floated over a germ the first time something happens in a run. */
const HintDef = z.strictObject({
  /** `resisted`: the player's hit met a `resist` multiplier below 1 on a germ. `spawn`: the first time `germ` appears */
  on: z.enum(['resisted', 'spawn']),
  /** for `spawn`: the germ id whose first appearance in a run shows the tip */
  germ: id.optional(),
  text: z.string().min(1),
  /** seconds on screen */
  life: z.number().positive(),
  color: z.string().regex(/^#[0-9a-fA-F]{3,8}$/),
  /** text size relative to the damage numbers' font (the tip sits at gameplay distance, so smaller is better) */
  size: z.number().positive().default(0.6),
  /** world units above the germ's feet */
  height: z.number().default(2.6),
});
export const Hints = z.strictObject({
  id: z.literal('hints'),
  list: z.record(id, HintDef),
});
export type HintsTuning = z.infer<typeof Hints>;
export type HintDefn = z.infer<typeof HintDef>;

/** data/tuning/deathcard.json: the run summary shown when the cell dies (src/game/deathCard.ts, src/ui/dom.ts). */
export const DeathCard = z.strictObject({
  id: z.literal('deathcard'),
  /** the headline is the entry with the highest `minAdaptations` the run reached (needs one with 0) */
  titles: z
    .array(z.strictObject({ minAdaptations: z.number().int().min(0), text: z.string().min(1), color, subtitle: z.string() }))
    .min(1)
    .refine((t) => t.some((x) => x.minAdaptations === 0), 'needs a title with minAdaptations 0'),
  /** lines under the headline; {time} {wave} {kills} {dna} {adaptations} are filled in */
  stats: z.array(z.string().min(1)),
  adaptationsHeading: z.string(),
  /** shown in the list when the run owned nothing */
  noAdaptations: z.string(),
  /** one row per adaptation: {name} {rank} {max} {pips} */
  row: z.string().min(1),
  pipOn: z.string().min(1),
  pipOff: z.string().min(1),
  safeColor: color,
  riskyColor: color,
  /** shown for a risky adaptation's row, after the text */
  riskyTag: z.string(),
  restartText: z.string().min(1),
  /** seconds the card ignores restart input, so mashing during the death doesn't skip it */
  inputDelay: z.number().min(0),
  turntable: z.strictObject({
    /** px, square */
    size: z.number().int().min(60),
    /** radians per second */
    spin: z.number(),
    /** camera distance in cell radii, and its height above the cell centre in radii */
    distance: z.number().positive(),
    height: z.number(),
    /** the height the camera looks at, in cell radii (a tall model with a sword needs it above the cell centre) */
    focus: z.number(),
    background: color,
    /** the stand's lights: a cool tint keeps the pale knight from reading pink against the red card */
    light: z.strictObject({ sky: color, ground: color, sun: color }),
  }),
});
export type DeathCardTuning = z.infer<typeof DeathCard>;

/** data/tuning/adapt.json: the beat after a card is picked (src/game/adaptMoment.ts, CellLook.play, Fx.adaptBurst). */
export const Adapt = z.strictObject({
  id: z.literal('adapt'),
  /** real seconds: the world runs at `scale` for `hold`, then eases back to full speed over `recover` */
  slowmo: z.strictObject({ scale: z.number().positive().max(1), hold: z.number().min(0), recover: z.number().min(0) }),
  /** real seconds germs can't hurt the cell (tag `invulnerable`), and the tag that stops its blink meanwhile */
  invulnerable: z.strictObject({ duration: z.number().min(0), tag: z.string().min(1), steadyTag: z.string().min(1) }),
  /** a new part: scale 0 -> 1 with an elastic overshoot (`peak` = the first swing's height, 1.4 = 40% past full size) */
  grow: z.strictObject({ duration: z.number().positive(), peak: z.number().min(1), wobbles: z.number().min(0) }),
  /** a rank-up: the part swells by `scale` and settles */
  pulse: z.strictObject({ duration: z.number().positive(), scale: z.number().min(1) }),
  /** rings on the floor, in the adaptation's colour */
  ring: z.strictObject({
    count: z.number().int().min(0),
    /** seconds between rings */
    stagger: z.number().min(0),
    duration: z.number().positive(),
    /** radius in metres, start and end */
    from: z.number().min(0),
    to: z.number().positive(),
    opacity: z.number().min(0).max(1),
    /** white flash on the body, seconds (0 = none) */
    flash: z.number().min(0),
  }),
  /** risky picks: ring and flash move toward `color` by `mix`, and the sound is `sfx` */
  risky: z.strictObject({ color, mix: z.number().min(0).max(1), sfx: z.string().min(1) }),
  /** the sound event for a safe pick (see sfx.json) */
  sfx: z.string().min(1),
  /** colour when the adaptation has no look */
  fallbackColor: color,
});
export type AdaptTuning = z.infer<typeof Adapt>;

const Spring = z.strictObject({
  /** oscillations per second */
  freq: z.number().positive(),
  /** 0 never settles, 1 settles without overshoot */
  damp: z.number().min(0),
});

/** One body pose, drawn on top of everything else. Springs chase it, so entering and leaving it overshoots. */
export const AnimPose = z.strictObject({
  /** along the facing: > 0 long and thin (a strike), < 0 short and wide (a squash back). Volume is kept. */
  stretch: z.number().default(0),
  /** height only: > 0 taller, < 0 flatter (the sides give way) */
  lift: z.number().default(0),
  /** the body moves along its facing, in radii (negative pulls back) */
  shift: z.number().default(0),
  /** uniform growth: 0.4 = 40% bigger */
  scale: z.number().default(0),
  /** rocking amplitude (radians) at the pose's full strength */
  tremble: z.number().min(0).default(0),
  /** reach the pose over the whole state instead of at once (wind-ups) */
  build: z.boolean().default(false),
  /** how fast the springs chase this pose (defaults to `pose.spring`) */
  spring: Spring.optional(),
  /** extra rotation (radians) for named limb nodes (`arm_R`: { x: -1.6 } swings the arm forward); eased in like the rest of the pose */
  limbs: z.record(z.string(), z.strictObject({ x: z.number().default(0), y: z.number().default(0), z: z.number().default(0) })).default({}),
});
export type AnimPoseDef = z.infer<typeof AnimPose>;

const AnimNode = z.strictObject({
  /** `sine` rotates about `axis`, `drift` wanders the node's position, `pulse` swells it */
  kind: z.enum(['sine', 'drift', 'pulse', 'stride', 'blink']),
  axis: z.enum(['x', 'y', 'z']).default('y'),
  /** radians (sine), radii (drift) or scale (pulse) */
  amount: z.number(),
  hz: z.number().positive(),
  /** phase added per node of the same kind (`cilia_0`, `cilia_1`...), so they wave instead of nodding together */
  phaseStep: z.number().default(0),
  /** moving speeds the wiggle up: hz and amount grow by this much at full speed */
  moveBoost: z.number().min(0).default(0),
  /** `stride`: where in its cycle the limb starts (0..1; the opposite limb is 0.5). `blink`: the offset of this eye's blink. */
  phase: z.number().default(0),
  /** a standing rotation (radians) added to the node's own, e.g. arms hanging down */
  rest: z.strictObject({ x: z.number().default(0), y: z.number().default(0), z: z.number().default(0) }).optional(),
  /** `blink`: seconds the eye stays shut (`amount` is its closed scale on y, `hz` blinks per second) */
  hold: z.number().positive().default(0.12),
});

/** data/tuning/anim.json: how every body moves (src/game/render/Animator.ts). A character's `model.anim` overrides it. */
export const Anim = z.strictObject({
  id: z.literal('anim'),
  /** every deviation from the rest pose is scaled by this (a heavy germ moves less) */
  amount: z.number().min(0).default(1),
  /** false: the body's root is never leaned, squashed or shifted (a GLB whose skeletal clips carry the motion); node wiggles still run */
  procedural: z.boolean().default(true),
  idle: z.strictObject({
    /** height breathing, fraction of height */
    breath: z.strictObject({ amount: z.number().min(0), hz: z.number().positive() }),
    /** the membrane quivering: width and depth swell out of phase */
    wobble: z.strictObject({ amount: z.number().min(0), hz: z.number().positive() }),
  }),
  move: z.strictObject({
    /** tilt into the velocity, radians at full speed */
    lean: z.strictObject({ angle: z.number().min(0), spring: Spring }),
    /** hop per step, in radii; `hz` steps per second at full speed */
    bob: z.strictObject({ amount: z.number().min(0), hz: z.number().positive() }),
    /** squash on starting, stretch on stopping: speed change (fraction of move speed) x `kick` becomes a velocity on the squash spring */
    squash: z.strictObject({ kick: z.number().min(0), spring: Spring }),
    air: z.strictObject({
      /** height stretch per m/s of vertical speed, up to `max` */
      stretch: z.number().min(0),
      max: z.number().min(0),
      /** crouch on take-off; landing squash scales with the fall speed (1 at `landSpeed` m/s) */
      jumpKick: z.number().min(0),
      landKick: z.number().min(0),
      landSpeed: z.number().positive(),
    }),
  }),
  /** the default springs chasing a pose */
  pose: z.strictObject({ spring: Spring }),
  /** a hit: the body jiggles, kicked along the hit */
  hurt: z.strictObject({ kick: z.number().min(0), spring: Spring, tilt: z.number().min(0) }),
  /** skill state name -> pose name (a state's own `anim` wins). Unlisted states settle to rest. */
  states: z.record(z.string(), z.string()),
  poses: z.record(z.string(), AnimPose),
  /**
   * wiggle for the named nodes of a body: `tail`, `cilia_0`, `cilia_1`, `tentacle_0`, `nucleus`; limbs by exact name:
   * `arm_L`/`arm_R`/`leg_L`/`leg_R` (kind `stride`: swings with the speed), `eye_L`/`eye_R` (kind `blink`)
   */
  nodes: z.record(z.string(), AnimNode),
});
export type AnimTuning = z.infer<typeof Anim>;

/** One entry of tuning/clips.json: the skeletal clip a state of the body plays. */
const ClipEntry = z.strictObject({
  /** the clip's name (see `clipNames` on a GLB); defaults to the entry's own key */
  clip: z.string().optional(),
  /** loops while the state lasts (idle, run); otherwise it plays once */
  loop: z.boolean().default(false),
  /** the clip stays on its last frame after its skill ends, until the body is revived (die) */
  hold: z.boolean().default(false),
  /** squeeze or stretch the clip so it lasts as long as the skill (every state's duration added up) */
  fit: z.boolean().default(false),
  /** seconds into the clip where it starts: skips a wind-up the skill already has, so the clip's strike lands in the skill's strike */
  start: z.number().min(0).default(0),
  /** playback speed on top of `fit` */
  speed: z.number().positive().default(1),
  /** crossfade into this clip, seconds (default: the tuning's `fade`) */
  fade: z.number().min(0).optional(),
});
export type ClipEntryDef = z.infer<typeof ClipEntry>;

/**
 * data/tuning/clips.json: which skeletal clip a body plays (src/game/render/ClipPlayer.ts), for GLBs that carry clips.
 * Keys of `states` are skill ids (`swing_1`, `dash`, `hurt`, `die`) or the reserved locomotion names `idle`, `run`, `air`.
 * A GLB without a clip for a key keeps the procedural pose (tuning/anim.json), which always runs on top.
 */
export const Clips = z.strictObject({
  id: z.literal('clips'),
  /** default crossfade, seconds */
  fade: z.number().min(0),
  /** `run` plays above this fraction of the body's move speed */
  runAbove: z.number().min(0),
  /** `run` plays faster with speed: its time scale follows the speed (fraction of move speed), clamped to this range */
  runSpeed: z.tuple([z.number().positive(), z.number().positive()]),
  states: z.record(z.string(), ClipEntry),
});
export type ClipsTuning = z.infer<typeof Clips>;

/** data/tuning/scene.json: renderer, lights, post-processing and the look of the world (src/game/render/Environment.ts). */
export const Scene = z.strictObject({
  id: z.literal('scene'),
  renderer: z.strictObject({
    /** tone-mapping exposure (ACES) */
    exposure: z.number().positive(),
    /** shadow map size in pixels, set at boot */
    shadowMap: z.number().int().min(256).max(4096),
  }),
  /** the body-coloured fog, also the clear colour */
  fog: z.strictObject({ color, near: z.number().min(0), far: z.number().positive() }),
  lights: z.strictObject({
    /** warm key from above, casts the soft shadows */
    key: z.strictObject({ color, intensity: z.number().min(0), position: z.tuple([z.number(), z.number(), z.number()]), shadowRadius: z.number().min(0), shadowBias: z.number() }),
    /** cool-pink sky over a deep red ground */
    hemi: z.strictObject({ sky: color, ground: color, intensity: z.number().min(0) }),
    /** from behind the cells (opposite the camera) so they pop off the floor */
    rim: z.strictObject({ color, intensity: z.number().min(0), position: z.tuple([z.number(), z.number(), z.number()]) }),
    /** a second, differently coloured light from the other back corner: two-colour edge light on every actor */
    back: z.strictObject({ color, intensity: z.number().min(0), position: z.tuple([z.number(), z.number(), z.number()]) }),
  }),
  post: z.strictObject({
    bloom: z.strictObject({
      strength: z.number().min(0),
      radius: z.number().min(0).max(1),
      /** only pixels brighter than this glow (linear, before tone mapping) */
      threshold: z.number().min(0),
    }),
    /** the corners fade toward `color` (a deep tint, not black) */
    vignette: z.strictObject({ strength: z.number().min(0).max(1), softness: z.number().min(0.01).max(2), color }),
    /** colour grade after tone mapping: shadows and highlights are pushed toward a tint, then contrast and saturation */
    grade: z.strictObject({
      saturation: z.number().min(0),
      contrast: z.number().min(0),
      shadows: color,
      highlights: color,
      /** 0..1: how hard the tints bite */
      tint: z.number().min(0).max(1),
    }),
  }),
  /** the soft dark pool under every actor and along the wall feet (fake ambient occlusion) */
  contact: z.strictObject({
    opacity: z.number().min(0).max(1),
    /** blob diameter as a multiple of the body diameter */
    size: z.number().positive(),
    /** darkness of the strip at the base of the walls */
    wallAo: z.number().min(0).max(1),
  }),
  /** branching capillaries painted on the floor and glowing in the walls */
  veins: z.strictObject({
    seed: z.number().int(),
    /** vessels per texture (floor: whole room; each wall face gets its own) */
    trunks: z.number().int().min(0).max(80),
    depth: z.number().int().min(0).max(4),
    width: z.number().positive(),
    floorColor: color,
    floorCore: color,
    floorOpacity: z.number().min(0).max(1),
    wallColor: color,
    wallCore: color,
    /** emissive strength of the wall veins; 0 keeps the plain wall glow */
    wallGlow: z.number().min(0),
    pulseHz: z.number().min(0),
    /** 0..1 of the glow that breathes */
    pulseDepth: z.number().min(0).max(1),
  }),
  /** floating dust and big soft out-of-focus blobs that drift between the camera and the fight */
  motes: z.strictObject({
    dust: z.number().int().min(0).max(600),
    bokeh: z.number().int().min(0).max(100),
    color,
    bokehColor: color,
    dustSize: z.number().positive(),
    bokehSize: z.number().positive(),
    dustOpacity: z.number().min(0).max(1),
    bokehOpacity: z.number().min(0).max(1),
    /** metres from the player the cloud reaches (it wraps, so it follows) */
    radius: z.number().positive(),
    maxHeight: z.number().positive(),
    /** metres per second */
    drift: z.number().min(0),
  }),
  /** procedural tissue: voronoi cells, soft red/pink, a slight normal map; one tile repeats over the whole floor */
  floor: z.strictObject({
    seed: z.number().int(),
    /** texture size in pixels (power of two) */
    resolution: z.number().int().min(64).max(2048),
    /** voronoi cells per tile side */
    cells: z.number().int().min(2).max(64),
    /** metres per tile side */
    tileSize: z.number().positive(),
    cellColor: color,
    edgeColor: color,
    /** 0..1: how much each cell's colour varies */
    variation: z.number().min(0).max(1),
    /** width of the dark seam between cells, 0..1 of a cell */
    seam: z.number().min(0).max(1),
    normalStrength: z.number().min(0),
    roughness: z.number().min(0).max(1),
    /** the outside of the arena is this much darker (multiplier) */
    outsideDim: z.number().min(0).max(1),
    /** optional painted tile (public/ path) used instead of the procedural cells; `?lowfx`, a load failure or no entry keep the procedural floor */
    texture: z
      .strictObject({
        url: z.string(),
        /** tiles across the room's width */
        repeat: z.number().positive(),
        /** colour multiplier on the texture (white = as painted; darker cuts brightness) */
        tint: color,
        roughness: z.number().min(0).max(1).optional(),
      })
      .optional(),
  }),
  /** the wall ring: lumpy flesh instead of a grey box */
  wall: z.strictObject({
    color,
    emissive: color,
    emissiveIntensity: z.number().min(0),
    roughness: z.number().min(0).max(1),
    /** how far the surface bulges, metres */
    lumpiness: z.number().min(0),
    /** how many lumps along a metre */
    lumpFrequency: z.number().positive(),
    /** a glowing rim light along the base of the wall */
    rimColor: color,
    rimOpacity: z.number().min(0).max(1),
  }),
  /** instanced red blood cells and specks drifting outside the arena */
  life: z.strictObject({
    cells: z.number().int().min(0).max(1000),
    specks: z.number().int().min(0).max(2000),
    color,
    speckColor: color,
    /** the ring they live in: metres from the arena centre */
    innerRadius: z.number().min(0),
    outerRadius: z.number().positive(),
    minHeight: z.number(),
    maxHeight: z.number(),
    size: z.tuple([z.number().positive(), z.number().positive()]),
    /** metres per second, drift direction in degrees */
    speed: z.number().min(0),
    directionDeg: z.number(),
    /** tumbling, radians per second */
    spin: z.number().min(0),
  }),
});
export type SceneTuning = z.infer<typeof Scene>;

/** data/tuning/hud.json: fonts, palette and the per-tag icon/colour of the pick cards (src/ui/theme.ts, src/ui/dom.ts). */
export const Hud = z.strictObject({
  id: z.literal('hud'),
  /** CSS font stacks (system fonts only, nothing to download) */
  fonts: z.strictObject({ body: z.string().min(1), display: z.string().min(1) }),
  palette: z.strictObject({
    panel: color,
    panelEdge: color,
    text: color,
    dim: color,
    accent: color,
    danger: color,
    dna: color,
    dnaDeep: color,
    hp: color,
    hpDeep: color,
    hpTrail: color,
    gold: color,
  }),
  /** the card shows the first of these an adaptation has, in this order; `kinds` is the fallback by adaptation kind */
  tags: z.array(z.strictObject({ tag: z.string().min(1), icon: z.string().min(1), color, label: z.string().min(1) })),
  kinds: z.record(z.string(), z.strictObject({ icon: z.string().min(1), color, label: z.string().min(1) })),
  risky: z.strictObject({ icon: z.string().min(1), color, label: z.string().min(1) }),
  /** the pick cards slide in one after the other */
  cardStagger: z.number().min(0),
  /** seconds a hit's white trail takes to catch up on the HP bar */
  hpTrail: z.number().min(0),
});
export type HudTuning = z.infer<typeof Hud>;

/** data/tuning/trails.json: glowing tails behind projectiles and DNA, and the pop when DNA lands (src/game/render/Trails.ts). */
const TrailLook = z.strictObject({
  /** seconds a point of the tail lasts; the tail tapers to nothing over it */
  life: z.number().positive(),
  /** tail width at the head, in world units (projectiles: x the shot's size) */
  width: z.number().positive(),
  /** 0..1 at the head */
  opacity: z.number().min(0).max(1),
});
export const Trails = z.strictObject({
  id: z.literal('trails'),
  /** a shot's tail is in the shot's own colour */
  projectile: TrailLook.extend({ fallbackColor: color }),
  /** DNA tail while it magnets toward the cell (in the drop's germ colour; `color` when it has none) */
  dna: TrailLook.extend({ color }),
  /** the drop itself: a glowing orb with two beads circling it, tinted by the germ it came from */
  orb: z.strictObject({
    radius: z.number().positive(),
    /** halo sprite size (world units) and strength */
    glow: z.number().positive(),
    glowOpacity: z.number().min(0).max(1),
    /** 0..1 blend of the germ colour toward white for the core */
    brighten: z.number().min(0).max(1),
    /** circling beads: orbit radius, size, half-height apart; 0 radius = none */
    bead: z.strictObject({ orbit: z.number().min(0), size: z.number().positive(), rise: z.number().min(0) }),
    bobAmp: z.number().min(0),
    bobHz: z.number().min(0),
    /** radians per second */
    spin: z.number(),
    /** colour when the drop has no germ colour */
    color,
  }),
  /** the pop where DNA lands on the cell, and the meter flash that goes with it */
  land: z.strictObject({
    color,
    /** the ring grows to this radius */
    radius: z.number().positive(),
    time: z.number().positive(),
    opacity: z.number().min(0).max(1),
    /** meter flash (HUD): how long, and how much the bar swells */
    meterTime: z.number().positive(),
    meterScale: z.number().min(1),
  }),
});
export type TrailsTuning = z.infer<typeof Trails>;

/** data/tuning/smear.json: the curved sweep a swing leaves on the floor (src/game/render/Smear.ts). Styles are keyed by a skill's `vfx` name. */
const SmearLook = z.strictObject({
  /** seconds the whole smear lasts */
  life: z.number().positive(),
  /** seconds the bright head takes to cross the arc */
  sweep: z.number().positive(),
  /** how much of the arc the glowing tail trails behind the head (0..1) */
  tail: z.number().positive().max(2),
  /** inner edge as a share of the radius: the smear is a band, not a pie slice */
  inner: z.number().min(0).max(0.95),
  /** the inner edge's brightness against the outer edge (0..1) */
  innerDim: z.number().min(0).max(1),
  /** brightness at the head; above 1 reads hot under bloom */
  peak: z.number().positive(),
  /** height above the floor */
  lift: z.number().min(0),
  /** arc steps: more is smoother */
  segments: z.number().int().min(4).max(64),
  /** row (0-3) of public/vfx/slash_ribbons.png the band is painted with; left out = the plain gradient band */
  tex: z.number().int().min(0).max(3).optional(),
  /** outer edge as a share of the radius (default 1): the textured ribbon is centred between `inner` and this */
  outer: z.number().positive().max(1.5).optional(),
  /** particle recipe thrown off the bright head every frame while it sweeps (the blade's edge sparks) */
  edge: z.string().optional(),
  /** `line` is a straight stab (length = the skill's radius, `width` across) instead of an arc; the head runs from the cell to the tip */
  shape: z.enum(['arc', 'line']).optional(),
  /** width of a `line` shape in metres */
  width: z.number().positive().optional(),
  /** particle recipe thrown once, at the tip, when the head arrives (an arc throws it at both of its ends) */
  tip: z.string().optional(),
  /** a textured arc drawn whole: the sweep only reveals it, the texture lies along the arc by position (a crescent with both ends tapered) */
  full: z.boolean().optional(),
  /** particle recipe drawn once at the swing, aimed along it (a painted crescent on the floor, bigger than the hit area); sized for a 2.5 m swing and scaled by the real radius */
  decal: z.string().optional(),
  /** false hides the band itself (the decal is the look); its edge and tip sparks still fly */
  band: z.boolean().optional(),
});
export const Smear = z.strictObject({
  id: z.literal('smear'),
  base: SmearLook,
  styles: z.record(
    z.string(),
    SmearLook.partial().extend({
      /** 1 sweeps from the right of the facing to the left, -1 the other way */
      dir: z.union([z.literal(1), z.literal(-1)]).optional(),
      /** the head blends toward this colour (the hot leading edge) */
      hot: color.optional(),
    }),
  ),
});
export type SmearTuning = z.infer<typeof Smear>;

/** data/tuning/killpop.json: the flash a kill leaves at the death spot (src/game/render/Fx.ts, vfx 'kill_pop'). Sizes scale with the body, so a brute pops bigger than a chaser. */
export const KillPop = z.strictObject({
  id: z.literal('killpop'),
  /** the white ring that spreads over the floor */
  ring: z.strictObject({ color, radiusPerSize: z.number().positive(), time: z.number().positive(), opacity: z.number().min(0).max(1) }),
  /** the hot disc at the centre */
  flash: z.strictObject({ radiusPerSize: z.number().positive(), time: z.number().positive(), opacity: z.number().min(0).max(1) }),
  /** one shared point light (none on ?lowfx), moved to the latest kill */
  light: z.strictObject({ color, intensity: z.number().min(0), distance: z.number().positive(), height: z.number().min(0), time: z.number().positive() }),
});
export type KillPopTuning = z.infer<typeof KillPop>;

/** data/tuning/afterimage.json: the fading ghost copies of the cell a dash leaves (vfx "afterimage", src/game/render/Fx.ts). */
export const Afterimage = z.strictObject({
  id: z.literal('afterimage'),
  /** metres of travel between ghosts, and the most one dash leaves */
  spacing: z.number().positive(),
  max: z.number().int().min(1).max(12),
  /** seconds each ghost takes to fade out */
  life: z.number().positive(),
  /** 0..1 brightness of a fresh ghost */
  opacity: z.number().min(0).max(1),
  color,
  /** a ghost is a glowing ball of the body's size times this; it shrinks by `shrink` (0..1) as it fades */
  scale: z.number().positive(),
  shrink: z.number().min(0).max(1),
  /** ghosts are copies of the body (silhouette in `color`) instead of glowing balls, stretched `stretch` times along the dash */
  body: z.boolean().optional(),
  stretch: z.number().min(1).max(4).optional(),
});
export type AfterimageTuning = z.infer<typeof Afterimage>;

/** data/tuning/telegraph.json: the floor wedge that warns of a germ's strike (src/game/render/Fx.ts, vfx 'telegraph'). The attack's own colour tints it. */
export const Telegraph = z.strictObject({
  id: z.literal('telegraph'),
  /** the whole danger zone, readable from the first frame: a dark underlay (the colour x `shade`, normal blending) so it shows on a floor of the same hue */
  zone: z.strictObject({ opacity: z.number().min(0).max(1), shade: z.number().min(0).max(1) }),
  /** the fill growing out from the body: dim at the centre (`core`) to bright at the leading edge, `from`..`to` over the wind-up */
  fill: z.strictObject({ core: z.number().min(0).max(1), from: z.number().min(0).max(1), to: z.number().min(0).max(2) }),
  /** the glowing outline: `width` is a share of the radius, brightness pulses `min`..`max` and the pulse speeds up from `hzStart` to `hzEnd` (Hz) toward the strike */
  edge: z.strictObject({ width: z.number().positive().max(0.5), min: z.number().min(0), max: z.number().min(0), hzStart: z.number().positive(), hzEnd: z.number().positive() }),
  /** the flash the moment the wind-up ends and the strike lands */
  land: z.strictObject({ time: z.number().positive(), color, opacity: z.number().min(0).max(1) }),
  /** the player's own wind-up (a slam's gather): a quiet outline so the strike's look (the slam ring) carries the moment; the zone and fill opacity are scaled by `fill`, the landing flash by `land`, the outline's opacity by `edge` and its thickness by `width` (both default 1) */
  own: z.strictObject({ fill: z.number().min(0).max(1), land: z.number().min(0).max(1), edge: z.number().min(0).max(1).optional(), width: z.number().min(0.1).max(1).optional() }).optional(),
});
export type TelegraphTuning = z.infer<typeof Telegraph>;

const range = z.union([z.number(), z.tuple([z.number(), z.number()])]);
/** One burst of soft atlas sprites. Every number may be a `[min, max]` pair (rolled per sprite). */
export const ParticleLayer = z.strictObject({
  /** atlas cell name(s) (`cells` below); a list picks one per sprite */
  frame: z.union([z.string(), z.array(z.string()).min(1)]),
  count: range,
  /** seconds before the sprite appears (staggers rings) */
  delay: range.optional(),
  life: range,
  /** metres per second along the aim */
  speed: range.optional(),
  /** half-angle (degrees) the speed fans around the aim; 180 = all round. Ignored when there is no aim. */
  spread: z.number().min(0).max(180).optional(),
  /** upward speed on top of `speed` */
  lift: range.optional(),
  gravity: z.number().optional(),
  /** share of the speed lost per second */
  drag: z.number().min(0).optional(),
  /** diameter in metres at birth and at death */
  size: range,
  sizeEnd: range.optional(),
  /** start angle (degrees) and spin (degrees per second) */
  rot: range.optional(),
  spin: range.optional(),
  /** stretch along the way it moves: length x (1 + stretch * speed); 0 = round billboard */
  stretch: z.number().min(0).optional(),
  /** lies on the floor facing up (rings, splats) instead of facing the camera */
  flat: z.boolean().optional(),
  /** alpha-blended goo (opaque body, wet highlight) instead of additive light; `alpha` is then its opacity (0..1) */
  solid: z.boolean().optional(),
  /** the cell is painted in colour (`paint_*`, `sp_*`): its own colours show through, the recipe colour only multiplies them (white keeps them) */
  paint: z.boolean().optional(),
  /** turn the sprite (a flat one) to face the burst's aim, plus this many degrees; needs a `dir` when emitted */
  aim: z.number().optional(),
  /** multiplies the colour (darker floor splats, brighter wet blobs); default 1 */
  shade: z.number().min(0).max(3).optional(),
  /** where it starts: spread over a disc of this radius, and this high above the origin */
  radius: range.optional(),
  height: range.optional(),
  /** colour over life, evenly spaced; "$" is the colour the caller passes (team / germ colour) */
  color: z.array(z.union([color, z.literal('$')])).min(1),
  /** brightness over life, evenly spaced (above 1 burns out additively) */
  alpha: z.array(z.number().min(0).max(4)).min(1),
});
export type ParticleLayerDef = z.infer<typeof ParticleLayer>;

/** data/tuning/particles.json: the sprite atlas and the recipes (src/game/render/Particles.ts). New look = a new recipe. */
export const Particles = z.strictObject({
  id: z.literal('particles'),
  /** atlas image under public/, its grid, and the cell names row-major from the top-left */
  atlas: z.strictObject({
    image: z.string(),
    grid: z.number().int().min(1),
    cells: z.array(z.string()).min(1),
    /** cells that cover more than one grid square (name -> squares across, from the named cell down and right): painted sprites at full size */
    spans: z.record(z.string(), z.number().int().min(1)).optional(),
  }),
  /** most sprites alive at once */
  capacity: z.number().int().min(16),
  /** share of every count kept on ?lowfx */
  lowfxCount: z.number().min(0).max(1),
  recipes: z.record(z.string(), z.strictObject({ layers: z.array(ParticleLayer).min(1) })),
});
export type ParticlesTuning = z.infer<typeof Particles>;

/** data/tuning/impact.json: what a hit looks like by weight (src/game/render/Fx.ts). Damage picks the weight unless the caller names one (a boss is always `boss`). */
export const Impact = z.strictObject({
  id: z.literal('impact'),
  /** damage at or above which a hit is heavy / a finisher */
  heavyAt: z.number().positive(),
  finisherAt: z.number().positive(),
  tiers: z.strictObject({
    light: z.strictObject({ recipe: z.string(), squash: z.number().min(0) }),
    heavy: z.strictObject({ recipe: z.string(), squash: z.number().min(0) }),
    finisher: z.strictObject({ recipe: z.string(), squash: z.number().min(0) }),
    boss: z.strictObject({ recipe: z.string(), squash: z.number().min(0) }),
  }),
});
export type ImpactTuning = z.infer<typeof Impact>;
export type ImpactWeight = keyof ImpactTuning['tiers'];

/** data/tuning/screen.json: the screen-space feedback (src/game/render/ScreenFx.ts): the hurt flash and the low-HP pulse. */
export const Screen = z.strictObject({
  id: z.literal('screen'),
  hurt: z.strictObject({
    /** vignette colour at the screen edge */
    color,
    /** edge opacity of a hit of `fullAt` damage (smaller hits scale down to `min`) */
    peak: z.number().min(0).max(1),
    min: z.number().min(0).max(1),
    /** damage that counts as a full-strength hit */
    fullAt: z.number().positive(),
    /** seconds the vignette takes to fade */
    duration: z.number().positive(),
    /** camera shake added per hit (CameraShake units, 0.1 light .. 0.5 slam) */
    shake: z.number().min(0),
    /** colour fringe at the edges, px at full strength, and how long it lasts (s) */
    chroma: z.strictObject({ px: z.number().min(0), duration: z.number().positive() }),
    /** saturation the picture drops to at full strength (1 = none) and how long it takes to come back (s) */
    desat: z.strictObject({ to: z.number().min(0).max(1), duration: z.number().positive() }),
  }),
  lowHp: z.strictObject({
    /** below this HP fraction the edge pulses */
    below: z.number().min(0).max(1),
    /** pulses per second at `below` and at 0 HP */
    hz: z.tuple([z.number().positive(), z.number().positive()]),
    /** edge opacity of the pulse (min..max swing) at `below` and at 0 HP */
    low: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
    high: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
  }),
});
export type ScreenTuning = z.infer<typeof Screen>;

/** A cue-map rule (data/tuning/cues.json): when a skill announces `event` (with these tags and weight), play this look, sound and camera. */
export const CueRule = z.strictObject({
  event: z.enum(['windup', 'swing', 'hit', 'kill', 'hurt', 'land', 'dash', 'adapt', 'zone']),
  /** every tag must be on the cue (the skill's tags, the effect type and the owner's team) */
  tags: z.array(z.string()).optional(),
  weight: z.enum(['light', 'heavy', 'finisher', 'boss']).optional(),
  /** a named look (smear.json style, Fx name or particle recipe); a skill's own `vfx` beats it */
  vfx: z.string().optional(),
  /** a preset from tuning/sfx.json */
  sfx: z.string().optional(),
  pitch: z.number().positive().optional(),
  /** camera shake amount */
  shake: z.number().min(0).optional(),
  /** seconds the owner and the victim freeze (never global time) */
  hitstop: z.number().min(0).optional(),
});
export type CueRule = z.infer<typeof CueRule>;

/** data/tuning/cues.json: events + tags + weight -> look, sound, camera. The most specific rule wins per channel. */
export const Cues = z.strictObject({
  id: z.literal('cues'),
  rules: z.array(CueRule),
  /** damage at or above which a skill that names no `weight` counts as heavy / a finisher */
  heavyAt: z.number().positive(),
  finisherAt: z.number().positive(),
});
export type CuesTuning = z.infer<typeof Cues>;

/** data/tuning/liquid.json: real liquid on the floor (src/game/render/Liquid.ts): acid zones, death spills, puddles. Kinds are keyed by the zone's `liquid` / `spill`. */
const LiquidLook = z.strictObject({
  /** seconds to spread out to full size (a quick splat, then it settles) */
  spread: z.number().positive(),
  /** how far past full size the splat flies before it settles (share of the radius) */
  overshoot: z.number().min(0).max(0.6),
  /** how far the edge bulges in and out (share of the radius), and how fast (Hz) */
  wobble: z.number().min(0).max(0.5),
  wobbleHz: z.number().positive(),
  /** bumps around the edge */
  lobes: z.number().int().min(2).max(12),
  /** strength of the wet highlight */
  gloss: z.number().min(0).max(3),
  /** the bright glowing rim at the edge, as a share of the radius, and how hot it burns (0 = body colour, 1+ = brighter than the body) */
  rim: z.number().min(0).max(0.6),
  rimGlow: z.number().min(0).max(3),
  /** brightness of the body (1 = the colour as given) */
  body: z.number().min(0.2).max(2.5),
  /** the outline is a blob inset from the full radius (0.85 = 85%, the rest is margin so it never passes the damage area), with static lumps of this size (share of the radius) */
  inset: z.number().min(0.4).max(1),
  lobeAmp: z.number().min(0).max(0.4),
  /** self-lit share, so it reads in shadow */
  glow: z.number().min(0).max(1),
  opacity: z.number().min(0).max(1),
  /** bubbles drawn in the surface (0..1 density) and how many fit across the diameter (fewer = bigger) */
  bubbles: z.number().min(0).max(1),
  bubbleCells: z.number().min(1).max(8),
  /** seconds fading out at the end of its life */
  fade: z.number().positive(),
  /** particle recipe for bubbles popping on the surface / fumes rising off it, and how often (s) for the whole pool; left out = none */
  bubbleRecipe: z.string().optional(),
  fumeRecipe: z.string().optional(),
  fumeEvery: z.number().positive().optional(),
});
export const Liquid = z.strictObject({
  id: z.literal('liquid'),
  base: LiquidLook,
  kinds: z.record(z.string(), LiquidLook.partial()),
});
export type LiquidTuning = z.infer<typeof Liquid>;
export type LiquidLookDef = z.infer<typeof LiquidLook>;

/** data/tuning/groundaoe.json: the ground slam look (src/game/render/GroundAoe.ts): crack decal, shockwave, debris, dust. Keyed by the `vfx` name of the strike. */
const GroundAoeLook = z.strictObject({
  crack: z.strictObject({
    /** main cracks running out from the centre */
    rays: z.number().int().min(3).max(20),
    /** kinks per main crack: 1 is two straight runs (lightning), unset is the many-kinked jagged crack */
    bends: z.number().int().min(0).max(6).optional(),
    /** only main cracks at least this share of the full reach may fork; shorter ones stay clean (default 0: all may fork) */
    forkMin: z.number().min(0).max(1).optional(),
    /** crack width at the centre in texture pixels (of 512): they taper to a point */
    width: z.number().positive(),
    /** decal size as a share of the strike's radius */
    reach: z.number().positive().max(2),
    /** strikes smaller than this (metres) leave no crack: a small blast is a splash, not a slam (default 0) */
    minRadius: z.number().min(0).optional(),
    /** seconds to shoot out to full size, to stay, and to fade */
    grow: z.number().positive(),
    hold: z.number().min(0),
    fade: z.number().positive(),
    /** the crack's hot core colour and the glow around it; "$" is the strike's colour */
    color: z.union([color, z.literal('$')]),
    glow: z.union([color, z.literal('$')]),
    /** dark scorch disc under the cracks (0..1) */
    scorch: z.number().min(0).max(1),
  }),
  debris: z.strictObject({
    /** chunks thrown: base + perMetre * radius */
    base: z.number().min(0),
    perMetre: z.number().min(0),
    speed: z.number().positive(),
    size: z.number().positive(),
    life: z.number().positive(),
    color: color,
  }),
  /** particle recipes: the shockwave ring and the dust that rolls out */
  ring: z.string().optional(),
  dust: z.string().optional(),
  /** camera shake added with the slam (0 = the skill's own shake only) */
  shake: z.number().min(0),
});
export const GroundAoe = z.strictObject({
  id: z.literal('groundaoe'),
  base: GroundAoeLook,
  /** the strike vfx names that read as a ground slam; each may override any part of the base */
  cues: z.record(z.string(), z.strictObject({ crack: GroundAoeLook.shape.crack.partial().optional(), debris: GroundAoeLook.shape.debris.partial().optional(), ring: z.string().optional(), dust: z.string().optional(), shake: z.number().min(0).optional() })),
});
export type GroundAoeTuning = z.infer<typeof GroundAoe>;
export type GroundAoeLookDef = z.infer<typeof GroundAoeLook>;
export const TUNING = { encounter: EncounterTuning, packs: PacksTuning, arena: Arena, dna: Dna, waves: Waves, camera: Camera, gen: Gen, sfx: Sfx, readability: Readability, hints: Hints, deathcard: DeathCard, adapt: Adapt, anim: Anim, clips: Clips, music: Music, scene: Scene, hud: Hud, trails: Trails, smear: Smear, killpop: KillPop, afterimage: Afterimage , telegraph: Telegraph, particles: Particles, impact: Impact, screen: Screen, cues: Cues, liquid: Liquid, groundaoe: GroundAoe } as const;
export type Tuning = { [K in keyof typeof TUNING]: z.infer<(typeof TUNING)[K]> };
