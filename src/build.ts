export const BUILD = {
  number: __BUILD_NUMBER__,
  commit: __COMMIT__,
};

export function buildLabel(b: { number: string; commit: string } = BUILD): string {
  return `build #${b.number} · ${b.commit}`;
}
