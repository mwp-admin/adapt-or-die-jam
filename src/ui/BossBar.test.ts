// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Emitter } from '../core/events';
import { BossBar, type BossStatusLike } from './BossBar';

type Ev = { bossStart: BossStatusLike; bossHp: BossStatusLike; bossPhase: BossStatusLike; bossDead: BossStatusLike };
const st = (hp: number, phase = 0): BossStatusLike => ({ name: 'Spore Queen', hp, max: 200, phase });

describe('BossBar', () => {
  it('shows on start, follows hp and phase, hides on death', () => {
    const bar = new BossBar(document.body);
    const ev = new Emitter<Ev>();
    bar.track(ev);
    expect(bar.visible).toBe(false);
    ev.emit('bossStart', st(200));
    expect(bar.visible).toBe(true);
    expect(document.querySelector('.boss-name')!.textContent).toBe('Spore Queen');
    ev.emit('bossHp', st(100));
    expect((document.querySelector('.boss-fill') as HTMLElement).style.width).toBe('50.0%');
    ev.emit('bossPhase', st(100, 1));
    expect(document.querySelector('.boss-phase')!.textContent).toBe('Phase 2');
    ev.emit('bossDead', st(0, 1));
    expect(bar.visible).toBe(false);
  });
  it('stops listening after detach', () => {
    const bar = new BossBar(document.body);
    const ev = new Emitter<Ev>();
    bar.track(ev)();
    ev.emit('bossStart', st(200));
    expect(bar.visible).toBe(false);
  });
});
