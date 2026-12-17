// Random adaptations: rolled at offer time from the parts in tuning/gen.json, so picks are
// not a fixed list. A roll is a trigger -> payload proc ("When you dash: a ring...") or a
// boost (a tag-matched mod), with a random strength; risky rolls are stronger and carry a
// drawback rule. The result goes through the same schema as a hand-made adaptation.
import { Adaptation, type AdaptationDef, type GenDef, type LookDef, type RuleDef } from '../content/schema';

export type Rand = () => number;

export interface Rolled {
  def: AdaptationDef;
  /** what it is made of ("dash+ring", "boost:wide_swings"): one offer never shows the same twice */
  sig: string;
}

export interface RollOptions {
  /** false = never risky (the offer already has its risky card) */
  allowRisky?: boolean;
  /** sigs already on the table */
  avoid?: ReadonlySet<string>;
  /** offer weight of a part with these tags (DnaSystem.weightOf): "you become what you eat" */
  bias?: (tags: readonly string[]) => number;
}

const INTEGER_STATS = new Set(['count', 'chain', 'pierce', 'bounce']);

function pick<T extends { weight: number }>(list: readonly T[], rand: Rand, tagsOf?: (x: T) => readonly string[], bias?: RollOptions['bias']): T {
  const w = (x: T) => x.weight * (bias && tagsOf ? bias(tagsOf(x)) : 1);
  let r = rand() * list.reduce((s, x) => s + w(x), 0);
  for (const x of list) if ((r -= w(x)) < 0) return x;
  return list[list.length - 1]!;
}

const uniq = (tags: readonly (string | undefined)[]) => [...new Set(tags.filter((t): t is string => !!t && !t.startsWith('!')))];
type Trigger = GenDef['triggers'][number];
type Payload = GenDef['payloads'][number];
const triggerTags = (t: Trigger) => uniq([t.proc.on, ...(t.proc.match ?? [])]);
const payloadTags = (p: Payload) => uniq([p.spawn.type, ...(p.spawn.tags ?? []), ...p.tags]);

const word = (list: readonly string[], rand: Rand) => list[Math.floor(rand() * list.length)]!;
const tidy = (v: number) => (Math.abs(v) >= 10 ? Math.round(v) : Math.round(v * 10) / 10);
const fill = (text: string, vals: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vals ? String(vals[k]) : m));

/** Rolls one adaptation called `id`. Retries a few times to avoid `opts.avoid`. */
export function rollAdaptation(gen: GenDef, id: string, rand: Rand = Math.random, opts: RollOptions = {}): Rolled {
  let out = rollOnce(gen, id, rand, opts);
  for (let i = 0; i < 12 && opts.avoid?.has(out.sig); i++) out = rollOnce(gen, id, rand, opts);
  return out;
}

function rollOnce(gen: GenDef, id: string, rand: Rand, opts: RollOptions): Rolled {
  const risky = opts.allowRisky !== false && rand() < gen.riskyChance;
  const [lo, hi] = gen.roll;
  const strength = (lo + rand() * (hi - lo)) * (risky ? gen.riskyPower : 1);
  const ranks = Array.from({ length: gen.maxRank }, (_, i) => gen.rankPower[Math.min(i, gen.rankPower.length - 1)]!);
  const isProc = rand() < gen.procShare;

  let name: string;
  let desc: string;
  let sig: string;
  const rules: RuleDef[] = [];
  const look: LookDef[] = [];
  let tags: string[];
  /** A stronger roll grows a bigger part (scalar sizes only; per-rank arrays are the author's call). */
  const sized = (l: LookDef): LookDef => (typeof l.size === 'number' || l.size === undefined ? { ...l, size: tidy((l.size ?? 1) * Math.min(1.5, Math.max(0.85, strength))) } : l);
  if (isProc) {
    const trigger = pick(gen.triggers, rand, triggerTags, opts.bias);
    const payload = pick(gen.payloads, rand, payloadTags, opts.bias);
    tags = uniq([...triggerTags(trigger), ...payloadTags(payload)]);
    const power = strength * trigger.power;
    const spawn: Record<string, unknown> = { ...payload.spawn };
    const first: Record<string, number> = {};
    for (const stat of payload.scale) {
      const base = spawn[stat];
      if (typeof base !== 'number') continue;
      const per = ranks.map((r) => (INTEGER_STATS.has(stat) ? Math.max(1, Math.round(base * power * r)) : tidy(base * power * r)));
      spawn[stat] = per;
      first[stat] = per[0]!;
    }
    for (const [k, v] of Object.entries(payload.spawn)) if (typeof v === 'number' && !(k in first)) first[k] = v;
    const { chance, ...proc } = trigger.proc;
    rules.push({ proc: { ...proc, ...(chance === undefined ? {} : { chance }), ...(payload.dir ? { dir: payload.dir } : {}), spawn } } as RuleDef);
    look.push(sized({ ...payload.look, ...(trigger.look ?? {}) }));
    name = `${word(trigger.word, rand)} ${word(payload.word, rand)}`;
    const when = `${trigger.text}${chance !== undefined && chance < 1 ? ` (${Math.round(chance * 100)}%)` : ''}`;
    desc = `${when}: ${fill(payload.text, { ...first, where: trigger.where, s: first.count === 1 ? '' : 's' })}.`;
    sig = `${trigger.id}+${payload.id}`;
  } else {
    const boost = pick(gen.boosts, rand, (b) => b.match, opts.bias);
    tags = uniq(boost.match);
    const per = ranks.map((r) => {
      if (boost.op === 'mul') return Math.round((1 + (boost.value - 1) * strength * r) * 100) / 100;
      return INTEGER_STATS.has(boost.stat) ? Math.max(1, Math.round(boost.value * strength * r)) : tidy(boost.value * strength * r);
    });
    rules.push({ mod: { match: boost.match, [boost.op]: { [boost.stat]: per } } } as RuleDef);
    look.push(sized(boost.look));
    name = word(boost.word, rand);
    const n = boost.op === 'mul' ? Math.round((per[0]! - 1) * 100) : per[0]!;
    desc = `${fill(boost.text, { n, s: n === 1 ? '' : 's' })}.`;
    sig = `boost:${boost.id}`;
  }

  if (risky) {
    const drawbacks = gen.drawbacks.filter((d) => isProc || !d.procOnly);
    const d = pick(drawbacks, rand);
    rules.push(JSON.parse(JSON.stringify(d.rule).replaceAll('"SELF"', JSON.stringify(id))) as RuleDef);
    look.push(gen.riskyLook);
    desc += ` RISKY: ${d.text}.`;
  }

  const def = Adaptation.parse({ id, name, desc, kind: isProc ? 'proc' : 'mod', tags, risk: risky ? 'risky' : 'safe', maxRank: gen.maxRank, look, rules });
  return { def, sig };
}
