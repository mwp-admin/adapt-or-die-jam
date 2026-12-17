// Tags: one lowercase word. A TagSet is reference-counted, so two sources can
// add `invulnerable` and removing one keeps the other.

export type TagQuery = readonly string[];

export class TagSet {
  private counts = new Map<string, number>();

  /** Adds one reference. Returns the matching remove (safe to call twice). */
  add(tag: string): () => void {
    this.counts.set(tag, (this.counts.get(tag) ?? 0) + 1);
    let removed = false;
    return () => {
      if (removed) return;
      removed = true;
      this.remove(tag);
    };
  }

  remove(tag: string): void {
    const n = this.counts.get(tag) ?? 0;
    if (n <= 1) this.counts.delete(tag);
    else this.counts.set(tag, n - 1);
  }

  has(tag: string): boolean {
    return this.counts.has(tag);
  }

  matches(query: TagQuery): boolean {
    return matchTags(query, (t) => this.has(t));
  }

  list(): string[] {
    return [...this.counts.keys()].sort();
  }
}

/** All entries must hold; `"!x"` means x must be absent. Empty query matches. */
export function matchTags(query: TagQuery, has: ((tag: string) => boolean) | Iterable<string>): boolean {
  const test = typeof has === 'function' ? has : setHas(has);
  return query.every((q) => (q.startsWith('!') ? !test(q.slice(1)) : test(q)));
}

function setHas(tags: Iterable<string>): (tag: string) => boolean {
  const s = tags instanceof Set ? (tags as Set<string>) : new Set(tags);
  return (t) => s.has(t);
}
