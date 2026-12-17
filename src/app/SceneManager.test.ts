import { describe, expect, it } from 'vitest';
import { type AppContext, type Scene, type SceneId, SceneManager } from './SceneManager';

function fake(id: SceneId, log: string[]): Scene {
  return {
    id,
    label: id,
    enter: () => log.push(`enter ${id}`),
    update: () => log.push(`update ${id}`),
    render: () => {},
    exit: () => log.push(`exit ${id}`),
  };
}

describe('SceneManager', () => {
  it('exits the old scene before entering the new one, at flush time', () => {
    const log: string[] = [];
    const m = new SceneManager({ input: {} as AppContext['input'], renderer: {} as AppContext['renderer'], prompt: {} as AppContext['prompt'], town: {} as AppContext['town'], ui: {} as AppContext['ui'] });
    m.register(fake('town', log));
    m.register(fake('map', log));
    m.go('town');
    m.flush();
    m.go('map');
    expect(log).toEqual(['enter town']);
    m.flush();
    expect(log).toEqual(['enter town', 'exit town', 'enter map']);
    expect(m.active?.id).toBe('map');
  });

  it('rejects an unknown scene', () => {
    const m = new SceneManager({ input: {} as AppContext['input'], renderer: {} as AppContext['renderer'], prompt: {} as AppContext['prompt'], town: {} as AppContext['town'], ui: {} as AppContext['ui'] });
    expect(() => m.go('run')).toThrow(/unknown scene/);
  });
});
