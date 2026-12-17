// Browser/Vite: every data/meta/**/*.json, bundled at build time. Feed to loadMeta.
export const metaFiles: Record<string, unknown> = import.meta.glob('../../data/meta/**/*.json', { eager: true, import: 'default' });
