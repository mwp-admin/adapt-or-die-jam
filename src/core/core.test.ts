import { describe, expect, it } from 'vitest';
import { ActionController, type Action, type EndReason } from './actions';
import { Character, Component, OverrideStack } from './character';
import { Emitter } from './events';
import { ExprError, num, parseExpr } from './expr';
import { TagSet, matchTags } from './tags';

describe('expressions', () => {
  it('evaluates arithmetic with precedence, vars and functions', () => {
    expect(num('9 + 7*charge', { charge: 0.5 })).toBe(12.5);
    expect(num('(2 + 2) * 3')).toBe(12);
    expect(num('-2 + 5')).toBe(3);
    expect(num('clamp(fallHeight, 0, 4) / 2', { fallHeight: 10 })).toBe(2);
    expect(num('min(1, rank) + max(1, rank)', { rank: 3 })).toBe(4);
    expect(num('charge')).toBe(0);
  });

  it('per-rank arrays index by rank and clamp', () => {
    expect(num([0.3, 0.45, 0.6], { rank: 2 })).toBe(0.45);
    expect(num([0.3, 0.45, 0.6], { rank: 9 })).toBe(0.6);
    expect(num([0.3, 0.45, 0.6])).toBe(0.3);
  });

  it('rejects unknown names and bad syntax, never evals', () => {
    expect(() => parseExpr('charge + window')).toThrow(ExprError);
    expect(() => parseExpr('2 +')).toThrow(/end of expression/);
    expect(() => parseExpr('min(1)')).toThrow(/2 arguments/);
    expect(() => parseExpr('alert(1)')).toThrow(/unknown name 'alert'/);
  });
});

describe('TagSet', () => {
  it('is reference-counted', () => {
    const t = new TagSet();
    const a = t.add('invulnerable');
    const b = t.add('invulnerable');
    a();
    a();
    expect(t.has('invulnerable')).toBe(true);
    b();
    expect(t.has('invulnerable')).toBe(false);
  });

  it('matches queries with negation', () => {
    expect(matchTags(['projectile', '!drawback'], ['projectile', 'spore'])).toBe(true);
    expect(matchTags(['projectile', '!drawback'], ['projectile', 'drawback'])).toBe(false);
    expect(matchTags([], [])).toBe(true);
  });
});

describe('Emitter', () => {
  it('delivers typed events, wildcard and unsubscribe', () => {
    const e = new Emitter<{ hit: { dmg: number } }>();
    const got: string[] = [];
    const off = e.on('hit', (p) => got.push(`hit ${p.dmg}`));
    e.on('*', (type) => got.push(`* ${type}`));
    e.emit('hit', { dmg: 3 });
    off();
    e.emit('hit', { dmg: 4 });
    expect(got).toEqual(['hit 3', '* hit', '* hit']);
  });
});

describe('OverrideStack', () => {
  it('restores the base value when the last override is released', () => {
    const mover = { steer: 1, face: 'move' };
    const s = new OverrideStack();
    const off = s.push(mover, { steer: 0.2, face: 'aim' });
    expect(mover).toEqual({ steer: 0.2, face: 'aim' });
    off();
    expect(mover).toEqual({ steer: 1, face: 'move' });
    expect(s.size).toBe(0);
  });

  it('handles out-of-order release', () => {
    const body = { gravityScale: 1 };
    const s = new OverrideStack();
    const a = s.push(body, { gravityScale: 0 });
    const b = s.push(body, { gravityScale: 0.5 });
    a();
    expect(body.gravityScale).toBe(0.5);
    b();
    expect(body.gravityScale).toBe(1);
  });
});

class Counter extends Component {
  constructor(private name: string, private shared: string[]) {
    super();
  }
  override update(): void {
    this.shared.push(this.name);
  }
}

describe('Character', () => {
  it('updates components in add order and finds them by class', () => {
    const ch = new Character('player');
    const order: string[] = [];
    const a = ch.add(new Counter('a', order));
    ch.add(new Counter('b', order));
    ch.update(1 / 60);
    expect(order).toEqual(['a', 'b']);
    expect(ch.get(Counter)).toBe(a);
    expect(a.ch).toBe(ch);
    expect(() => ch.get(ActionController)).toThrow(/player has no ActionController/);
  });
});

class TestAction implements Action {
  done = false;
  interruptible = false;
  log: string[] = [];
  constructor(readonly id: string, readonly priority = 0, private onEnd?: (r: EndReason) => void) {}
  start(): void {
    this.log.push('start');
  }
  update(): void {
    this.log.push('update');
  }
  end(reason: EndReason): void {
    this.log.push(`end:${reason}`);
    this.onEnd?.(reason);
  }
}

function setup() {
  const ch = new Character();
  const ac = ch.add(new ActionController());
  const events: string[] = [];
  ch.events.on('actionStart', (e) => events.push(`start ${e.id}`));
  ch.events.on('actionEnd', (e) => events.push(`end ${e.id} ${e.reason}`));
  return { ch, ac, events };
}

describe('ActionController', () => {
  it('runs one action at a time; same priority is blocked outside an interruptible window', () => {
    const { ac } = setup();
    const a = new TestAction('a');
    const b = new TestAction('b');
    expect(ac.tryStart(a)).toBe(true);
    expect(ac.tryStart(b)).toBe(false);
    a.interruptible = true;
    expect(ac.tryStart(b)).toBe(true);
    expect(a.log).toEqual(['start', 'end:interrupted']);
    expect(ac.current).toBe(b);
  });

  it('higher priority interrupts, lower never does', () => {
    const { ac } = setup();
    const swing = new TestAction('swing', 0);
    const dash = new TestAction('dash', 1);
    ac.tryStart(swing);
    expect(ac.tryStart(dash)).toBe(true);
    expect(ac.tryStart(new TestAction('swing2', 0))).toBe(false);
    expect(swing.log.at(-1)).toBe('end:interrupted');
  });

  it('force skips the check (hold takes over its own tap)', () => {
    const { ac } = setup();
    ac.tryStart(new TestAction('stagger', 5));
    expect(ac.tryStart(new TestAction('spin', 0), { force: true })).toBe(true);
  });

  it('ends finished actions on update and emits start/end events', () => {
    const { ch, ac, events } = setup();
    const a = new TestAction('a');
    ac.tryStart(a);
    ch.update(0.016);
    a.done = true;
    ch.update(0.016);
    expect(ac.current).toBeNull();
    expect(a.log).toEqual(['start', 'update', 'update', 'end:finished']);
    expect(events).toEqual(['start a', 'end a finished']);
  });

  it('End always runs: forceEnd(death) and a throwing update', () => {
    const { ac } = setup();
    const a = new TestAction('a');
    ac.tryStart(a);
    ac.forceEnd('death');
    expect(a.log.at(-1)).toBe('end:death');

    const b = new TestAction('b');
    b.update = () => {
      throw new Error('boom');
    };
    ac.tryStart(b);
    expect(() => ac.update(0.016)).toThrow('boom');
    expect(b.log.at(-1)).toBe('end:error');
    expect(ac.current).toBeNull();
  });

  it('refuses to start an action from inside end()', () => {
    const { ac } = setup();
    const a = new TestAction('a', 0, () => ac.tryStart(new TestAction('c', 9)));
    ac.tryStart(a);
    expect(() => ac.forceEnd()).toThrow(/inside an action's end/);
    expect(ac.current).toBeNull();
  });
});
