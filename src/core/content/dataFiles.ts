// Browser/Vite: every data/**/*.json, bundled at build time. Feed to loadContent / ContentStore.
export const dataFiles: Record<string, unknown> = import.meta.glob('../../../data/**/*.json', { eager: true, import: 'default' });
