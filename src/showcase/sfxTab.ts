// SFX tab: owned by echo. This stub lists the entries of `sfx` in public/samples/showcase.json as "coming" until echo replaces it.
import { comingNote, type Tab } from './tabs';

export const sfxTab: Tab = {
  id: 'sfx',
  label: 'SFX',
  mount(panel) {
    comingNote(panel, 'SFX');
    return () => {};
  },
};
