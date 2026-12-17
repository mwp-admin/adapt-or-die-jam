import type { Content } from './loader';

/**
 * A state tag that carries data (anything but `true`) is a behaviour tag, and
 * with no registered behaviour it would silently do nothing. Returns one message
 * per such tag in skills and in rewrite `addTags`. Data-less tags
 * (`invulnerable`) are plain status tags and need no behaviour.
 */
export function missingBehaviours(content: Pick<Content, 'skills' | 'adaptations'>, registered: Iterable<string>): string[] {
  const known = new Set(registered);
  const out: string[] = [];
  const check = (where: string, tags: Record<string, unknown> | undefined): void => {
    for (const [name, data] of Object.entries(tags ?? {})) {
      if (data !== true && !known.has(name)) out.push(`${where}: tag "${name}" carries data but has no registered behaviour`);
    }
  };
  for (const skill of content.skills.values()) {
    for (const state of skill.states) check(`skill ${skill.id} › state ${state.name}`, state.tags);
  }
  for (const ad of content.adaptations.values()) {
    ad.rules.forEach((rule, i) => {
      if ('rewrite' in rule) check(`adaptation ${ad.id} › rule ${i}`, rule.rewrite.addTags);
    });
  }
  return out;
}
