import { describe, expect, it } from 'vitest';
import { ActionController } from './actions';
import { Character, Component } from './character';
import { loadContent } from './content/loader';
import { readDataDir } from './content/readDataDir';
import type { SlotName } from './content/schema';
import { Registry } from './registry';
import { ContentSkillSource, SlotController, type InputSource } from './slots';

const content = loadContent(readDataDir('src/core/fixtures')).content!;
const DT = 1 / 60;

class FakeInput extends Component implements InputSource {
  private heldSet = new Set<SlotName>();
  private downs = new Set<SlotName>();
  private ups = new Set<SlotName>();
  private nextDown = new Set<SlotName>();
  private nextUp = new Set<SlotName>();
  press(b: SlotName) {
    this.heldSet.add(b);
    this.nextDown.add(b);
  }
  release(b: SlotName) {
    this.heldSet.delete(b);
    this.nextUp.add(b);
  }
  /** Press and release inside one tick. */
  tap(b: SlotName) {
    this.nextDown.add(b);
    this.nextUp.add(b);
  }
  down = (b: SlotName) => this.downs.has(b);
  up = (b: SlotName) => this.ups.has(b);
  held = (b: SlotName) => this.heldSet.has(b);
  override update() {
    this.downs = this.nextDown;
    this.ups = this.nextUp;
    this.nextDown = new Set();
    this.nextUp = new Set();
  }
}

function setup(opts: { air?: boolean; slots?: Record<string, unknown> } = {}) {
  const reg = new Registry();
  const ch = new Character('player');
  const input = ch.add(new FakeInput());
  const def = structuredClone(content.characters.get('player')!);
  if (opts.slots) Object.assign(def.slots, opts.slots);
  const source = new ContentSkillSource({ content }, def);
  // tick order: input -> slots -> actions
  const slots = ch.add(new SlotController({ input, source, registry: reg, spawn: () => {} }));
  const ac = ch.add(new ActionController());
  const started: { id: string; tags: readonly string[] }[] = [];
  ch.events.on('cast', (e) => started.push({ id: e.skill, tags: e.tags }));
  let grounded = ch.tags.add('grounded');
  let airTag: (() => void) | null = null;
  const setAir = (air: boolean) => {
    if (air) {
      grounded();
      airTag ??= ch.tags.add('airborne');
    } else if (airTag) {
      airTag();
      airTag = null;
      grounded = ch.tags.add('grounded');
    }
  };
  if (opts.air) setAir(true);
  const tick = (seconds = DT) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) ch.update(DT);
  };
  const ids = () => started.map((s) => s.id);
  return { ch, input, ac, slots, tick, started, ids, setAir };
}

describe('SlotController: tap combo', () => {
  it('tap fires on press', () => {
    const { input, tick, ids, ac } = setup();
    input.press('primary');
    tick();
    expect(ids()).toEqual(['swing_1']);
    expect(ac.current!.id).toBe('swing_1');
  });

  it('pressing in the interruptible window plays the next step; the last step is tagged finisher', () => {
    const { input, tick, ids, started, ch } = setup();
    const finishers: string[] = [];
    ch.events.on('finisher', (e) => finishers.push(e.skill));
    for (let i = 0; i < 3; i++) {
      input.press('primary');
      tick();
      input.release('primary');
      tick(0.35); // windup 0.08 + strike 0.10 + recover 0.16 -> follow (interruptible)
    }
    expect(ids()).toEqual(['swing_1', 'swing_2', 'swing_3']);
    expect(started[0]!.tags).not.toContain('finisher');
    expect(started[2]!.tags).toContain('finisher');
    expect(finishers).toEqual(['swing_3']);
  });

  it('a press during a non-interruptible state is buffered and plays when the window opens', () => {
    const { input, tick, ids } = setup();
    input.tap('primary');
    tick();
    input.tap('primary'); // swing_1 windup: not interruptible
    tick();
    expect(ids()).toEqual(['swing_1']);
    tick(0.1); // buffer (0.12) expires before follow (0.34)
    expect(ids()).toEqual(['swing_1']);
  });

  it('a buffered press fires when the window opens inside the buffer', () => {
    const { input, tick, ids } = setup();
    input.tap('primary');
    tick(0.3); // t=0.3: follow opens at 0.34
    input.tap('primary');
    tick(0.1);
    expect(ids()).toEqual(['swing_1', 'swing_2']);
  });

  it('comboGrace: pressing just after a step ends continues; later resets to step 1', () => {
    const a = setup();
    a.input.tap('primary');
    a.tick(0.52 + 0.1); // swing_1 over (0.08+0.10+0.16+0.18), 0.1 into grace (0.15)
    a.input.tap('primary');
    a.tick();
    expect(a.ids()).toEqual(['swing_1', 'swing_2']);

    const b = setup();
    b.input.tap('primary');
    b.tick(0.52 + 0.3);
    b.input.tap('primary');
    b.tick();
    expect(b.ids()).toEqual(['swing_1', 'swing_1']);
  });

  it('after the finisher the combo wraps to step 1', () => {
    const { input, tick, ids } = setup();
    for (let i = 0; i < 4; i++) {
      input.tap('primary');
      tick(i === 2 ? 0.57 : 0.35); // swing_3's follow opens at 0.56
    }
    expect(ids()).toEqual(['swing_1', 'swing_2', 'swing_3', 'swing_1']);
  });
});

const withSpin = { primary: { ...content.characters.get('player')!.slots.primary, hold: 'spin', repeat: false } };

describe('SlotController: repeat', () => {
  it('holding keeps pressing the combo each time a step opens its window', () => {
    const { input, tick, ids } = setup();
    input.press('primary');
    tick(1.5);
    expect(ids()).toEqual(['swing_1', 'swing_2', 'swing_3', 'swing_1']);
    input.release('primary');
    tick(1);
    expect(ids()).toHaveLength(4);
  });

  it('does not repeat in the air; resumes on landing while still held', () => {
    const { input, tick, ids, setAir } = setup();
    input.press('primary');
    tick();
    setAir(true);
    tick(1);
    expect(ids()).toEqual(['swing_1']);
    setAir(false);
    tick();
    expect(ids()).toEqual(['swing_1', 'swing_1']);
  });
});

describe('SlotController: hold', () => {
  it('holding past holdTime interrupts the press\'s own action with the hold skill', () => {
    const { input, tick, ids, ac, ch } = setup({ slots: withSpin });
    input.press('primary');
    tick(0.15);
    expect(ac.current!.id).toBe('swing_1');
    tick(0.1);
    expect(ids()).toEqual(['swing_1', 'spin']);
    expect(ac.current!.id).toBe('spin');
    expect(ch.tags.has('heavy')).toBe(true);
    expect(ch.tags.has('melee')).toBe(true);
  });

  it('releasing before holdTime never fires the hold', () => {
    const { input, tick, ids } = setup({ slots: withSpin });
    input.press('primary');
    tick(0.1);
    input.release('primary');
    tick(0.5);
    expect(ids()).toEqual(['swing_1']);
  });

  it('hold does not take over when another action (dash) is running', () => {
    const { input, tick, ids, ac } = setup({ slots: withSpin });
    input.press('primary');
    tick(0.05);
    input.press('dash');
    tick(0.01);
    expect(ac.current!.id).toBe('dash');
    tick(0.2);
    expect(ids()).not.toContain('spin');
  });

  it('release signals the action the button started (variable jump height)', () => {
    const { input, tick, ac } = setup();
    input.press('jump');
    tick(0.1);
    expect(ac.current!.id).toBe('jump');
    input.release('jump');
    tick();
    // rise state exits on release: jump ends instead of lasting its 0.35 s
    expect(ac.current).toBeNull();
  });

  it('a tap that is already released when the action starts sees the release', () => {
    const { input, tick, ac } = setup();
    input.tap('jump');
    tick(0.1);
    expect(ac.current).toBeNull();
  });
});

describe('SlotController: air variants', () => {
  it('airTap replaces tap while airborne, chosen at press', () => {
    const { input, tick, ids } = setup({ air: true });
    input.press('primary');
    tick();
    expect(ids()).toEqual(['air_slam']);
  });

  it('coyote time (grounded still set) counts as grounded', () => {
    const { input, tick, ids, ch } = setup({ air: true });
    ch.tags.add('grounded');
    input.press('primary');
    tick();
    expect(ids()).toEqual(['swing_1']);
  });

  it('air hold: air_slam hangs, then charged_slam takes over at holdTime; no ground hold in the air', () => {
    const { input, tick, ids, ac } = setup({ air: true, slots: { primary: { ...content.characters.get('player')!.slots.primary, airHold: 'charged_slam' } } });
    input.press('primary');
    tick(0.25);
    expect(ids()).toEqual(['air_slam', 'charged_slam']);
    expect(ac.current!.id).toBe('charged_slam');
  });

  it('without airHold, holding in the air does not fire spin', () => {
    const { input, tick, ids } = setup({ air: true });
    input.press('primary');
    tick(0.4);
    expect(ids()).toEqual(['air_slam']);
  });

  it('release ends charged_slam charge (exitOn release goes to the fall state)', () => {
    const { input, tick, ac } = setup({ air: true, slots: { primary: { ...content.characters.get('player')!.slots.primary, airHold: 'charged_slam' } } });
    input.press('primary');
    tick(0.5);
    expect((ac.current as { state?: { name: string } }).state!.name).toBe('charge');
    input.release('primary');
    tick(0.05);
    expect((ac.current as { state?: { name: string } }).state!.name).toBe('fall');
  });
});

describe('SlotController: cooldown and requires', () => {
  it('dash cooldown blocks a second dash until it elapses', () => {
    const { input, tick, ids, slots } = setup();
    input.tap('dash');
    tick(0.3); // dash 0.18 + recover 0.08 over
    input.tap('dash');
    tick(0.1);
    expect(ids()).toEqual(['dash']);
    expect(slots.cooldownLeft('dash')).toBeGreaterThan(0);
    tick(0.5);
    input.tap('dash');
    tick();
    expect(ids()).toEqual(['dash', 'dash']);
  });

  it('requires: jump needs grounded, and a press just before landing is buffered', () => {
    const { input, tick, ids, setAir } = setup({ air: true });
    input.tap('jump');
    tick();
    expect(ids()).toEqual([]);
    setAir(false);
    tick(0.05);
    expect(ids()).toEqual(['jump']);
  });

  it('a buffered press expires after inputBuffer', () => {
    const { input, tick, ids, setAir } = setup({ air: true });
    input.tap('jump');
    tick(0.2);
    setAir(false);
    tick(0.1);
    expect(ids()).toEqual([]);
  });
});

describe('SlotController: restore', () => {
  it('leaves no overrides or tags after everything ends', () => {
    const { input, tick, ch, ac } = setup();
    input.press('primary');
    tick(0.3);
    input.release('primary');
    ac.forceEnd();
    expect(ch.overrides.size).toBe(0);
    expect(ch.tags.list()).toEqual(['grounded']);
  });

  it('an external interrupt (stagger) resets the combo', () => {
    const { input, tick, ids, ac } = setup();
    input.tap('primary');
    tick(0.17);
    ac.forceEnd('interrupted');
    input.tap('primary');
    tick();
    expect(ids()).toEqual(['swing_1', 'swing_1']);
  });
});
