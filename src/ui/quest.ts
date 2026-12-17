// The one-line quest: where the arrow points and what the HUD says. Steps are data (quest.json).
import type { TownView } from './townApi';
import steps from './quest.json';

export interface QuestStep {
  id: string;
  /** Interactable id the arrow points at (tree, bone_forge, ...). */
  target: string;
  text: string;
  /** Step is done when ALL of these hold. */
  done: { flag?: string; building?: string; level?: number }[];
}

/** First step that isn't done yet, or null when the quest line is finished. */
export function currentQuest(town: TownView, list: readonly QuestStep[] = steps as QuestStep[]): QuestStep | null {
  for (const s of list) {
    const done = s.done.every((c) => (c.flag ? town.flag(c.flag) : true) && (c.building ? town.buildingLevel(c.building) >= (c.level ?? 1) : true));
    if (!done) return s;
  }
  return null;
}
