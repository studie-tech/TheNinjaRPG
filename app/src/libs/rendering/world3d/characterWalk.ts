// The planted sole travels 1.54 world units per loop on the shared walk clip at unit scale.
export const characterWalkCycles = (distance: number, scale: number) =>
  scale > 0 ? distance / (1.54 * scale) : 0;
