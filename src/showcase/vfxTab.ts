// VFX tab: owned by echo. This stub lists the entries of `vfx` in public/samples/showcase.json as "coming" until echo replaces it.
import { comingNote, type Tab } from './tabs';

export const vfxTab: Tab = {
  id: 'vfx',
  label: 'VFX',
  mount(panel) {
    comingNote(panel, 'VFX');
    return () => {};
  },
};
