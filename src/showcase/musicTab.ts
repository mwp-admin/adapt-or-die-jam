// Music tab: owned by echo. This stub lists the entries of `music` in public/samples/showcase.json as "coming" until echo replaces it.
import { comingNote, type Tab } from './tabs';

export const musicTab: Tab = {
  id: 'music',
  label: 'Music',
  mount(panel) {
    comingNote(panel, 'Music');
    return () => {};
  },
};
