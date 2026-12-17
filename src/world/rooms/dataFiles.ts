// Browser/Vite: every data/world/**/*.json, bundled at build time. Feed to loadWorld.
export const worldFiles: Record<string, unknown> = import.meta.glob('../../../data/world/**/*.json', { eager: true, import: 'default' });
