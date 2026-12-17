// Real Town on the real data/meta, for UI tests. Not imported by the game.
import { readDataDir } from '../core/content/readDataDir';
import { Town, loadMeta } from '../meta';

export function testTown(setup?: (t: Town) => void): Town {
  const { meta, errors } = loadMeta(readDataDir('data/meta'));
  if (!meta) throw new Error(errors.map((e) => `${e.file} ${e.path}: ${e.message}`).join('\n'));
  const t = new Town(meta);
  setup?.(t);
  return t;
}
