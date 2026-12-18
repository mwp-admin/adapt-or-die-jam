import { readFileSync } from 'node:fs';

/** data/world/arena.json `scale`. The legacy room specs write spots as authored (1x) and multiply by this. */
export const K = (JSON.parse(readFileSync('data/world/arena.json', 'utf8')) as { scale: number }).scale;
