// The contract between the showcase shell and its tabs. A tab mounts into the panel body and returns what undoes it.
// The three tabs are separate files so each owner (pix: models, echo: vfx/sfx/music) edits only their own.
import type { Stage } from './stage';
import type { ShowcaseData } from './data';

export interface Tab {
  id: string;
  label: string;
  /** Build the tab's UI into `panel`; return a cleanup (stop sounds, remove scene objects, ...). */
  mount(panel: HTMLElement, stage: Stage, data: ShowcaseData): () => void;
}

/** A button that says "coming" for a sample that is not ready yet: the list is complete from the start. */
export function comingNote(panel: HTMLElement, what: string): void {
  const d = document.createElement('div');
  d.className = 'sc-coming';
  d.textContent = `${what}: coming`;
  panel.append(d);
}
