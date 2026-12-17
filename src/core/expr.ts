// Number values in data: a number, an expression string ("9 + 7*charge") or a
// per-rank array ([0.3, 0.45, 0.6]). Expressions are parsed once, never eval'd.

export const EXPR_VARS = ['charge', 'rank', 'fallHeight'] as const;
export type ExprVar = (typeof EXPR_VARS)[number];
export type Vars = Partial<Record<ExprVar, number>>;

export type NumValue = number | string | readonly number[];

type Node =
  | { k: 'num'; v: number }
  | { k: 'var'; name: ExprVar }
  | { k: 'neg'; a: Node }
  | { k: 'bin'; op: '+' | '-' | '*' | '/'; a: Node; b: Node }
  | { k: 'call'; fn: 'min' | 'max' | 'clamp'; args: Node[] };

const FN_ARITY = { min: 2, max: 2, clamp: 3 } as const;

export class ExprError extends Error {}

function tokenize(src: string): string[] {
  const tokens = src.match(/\d+\.?\d*|\.\d+|[A-Za-z_]\w*|[-+*/(),]|\S/g) ?? [];
  for (const t of tokens) {
    if (!/^(\d+\.?\d*|\.\d+|[A-Za-z_]\w*|[-+*/(),])$/.test(t)) throw new ExprError(`unexpected '${t}'`);
  }
  return tokens;
}

/** Parses an expression. Throws ExprError with a readable message. */
export function parseExpr(src: string): Node {
  const tokens = tokenize(src);
  let i = 0;
  const peek = (): string | undefined => tokens[i];
  const next = (): string => {
    const t = tokens[i++];
    if (t === undefined) throw new ExprError('unexpected end of expression');
    return t;
  };
  const expect = (t: string): void => {
    const got = next();
    if (got !== t) throw new ExprError(`expected '${t}', got '${got}'`);
  };

  function sum(): Node {
    let a = product();
    while (peek() === '+' || peek() === '-') {
      const op = next() as '+' | '-';
      a = { k: 'bin', op, a, b: product() };
    }
    return a;
  }
  function product(): Node {
    let a = unary();
    while (peek() === '*' || peek() === '/') {
      const op = next() as '*' | '/';
      a = { k: 'bin', op, a, b: unary() };
    }
    return a;
  }
  function unary(): Node {
    if (peek() === '-') {
      next();
      return { k: 'neg', a: unary() };
    }
    return atom();
  }
  function atom(): Node {
    const t = next();
    if (t === '(') {
      const n = sum();
      expect(')');
      return n;
    }
    if (/^[\d.]/.test(t)) return { k: 'num', v: Number(t) };
    if (t in FN_ARITY) {
      const fn = t as keyof typeof FN_ARITY;
      expect('(');
      const args = [sum()];
      while (peek() === ',') {
        next();
        args.push(sum());
      }
      expect(')');
      if (args.length !== FN_ARITY[fn]) throw new ExprError(`${fn}() takes ${FN_ARITY[fn]} arguments`);
      return { k: 'call', fn, args };
    }
    if ((EXPR_VARS as readonly string[]).includes(t)) return { k: 'var', name: t as ExprVar };
    throw new ExprError(`unknown name '${t}' (vars: ${EXPR_VARS.join(', ')}; functions: min, max, clamp)`);
  }

  const node = sum();
  if (i < tokens.length) throw new ExprError(`unexpected '${tokens[i]}'`);
  return node;
}

function evalNode(n: Node, vars: Vars): number {
  switch (n.k) {
    case 'num':
      return n.v;
    case 'var':
      return vars[n.name] ?? 0;
    case 'neg':
      return -evalNode(n.a, vars);
    case 'bin': {
      const a = evalNode(n.a, vars);
      const b = evalNode(n.b, vars);
      if (n.op === '+') return a + b;
      if (n.op === '-') return a - b;
      if (n.op === '*') return a * b;
      return b === 0 ? 0 : a / b;
    }
    case 'call': {
      const v = n.args.map((x) => evalNode(x, vars));
      if (n.fn === 'min') return Math.min(v[0]!, v[1]!);
      if (n.fn === 'max') return Math.max(v[0]!, v[1]!);
      return Math.min(Math.max(v[0]!, v[1]!), v[2]!);
    }
  }
}

const cache = new Map<string, Node>();

/** Resolves a data number. Rank arrays index by `rank` (1-based, clamped). */
export function num(value: NumValue, vars: Vars = {}): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    let node = cache.get(value);
    if (!node) {
      node = parseExpr(value);
      cache.set(value, node);
    }
    return evalNode(node, vars);
  }
  const i = Math.min(Math.max(Math.floor(vars.rank ?? 1), 1), value.length) - 1;
  return value[i] ?? 0;
}
