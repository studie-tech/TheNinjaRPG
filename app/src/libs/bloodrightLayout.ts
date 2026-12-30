/**
 * A Bloodright picture is laid out in units of its own and scaled to the page, so it keeps
 * its proportions on every screen. The tall picture has the chosen option below the ring and
 * is 360 units wide, a phone's width in CSS pixels; the wide one has it beside the ring.
 */
export const BLOODRIGHT_PICTURES = {
  tall: { width: 360, height: 466.7, centerX: 180, centerY: 166 },
  wide: { width: 540, height: 356, centerX: 152, centerY: 198 },
};
export type BloodrightFrame = (typeof BLOODRIGHT_PICTURES)["tall"];

/** The wide picture is used from the width at which its units reach one CSS pixel. */
export const bloodrightFrame = (pageWidth: number): BloodrightFrame =>
  pageWidth >= BLOODRIGHT_PICTURES.wide.width
    ? BLOODRIGHT_PICTURES.wide
    : BLOODRIGHT_PICTURES.tall;

/** Distance from the emblem's middle to the middle of an option's circle. */
const RING_RADIUS = 116.7;
/** Largest circle; crowded rings shrink theirs to keep a gap between neighbors. */
const CIRCLE_RADIUS = 16;
const CIRCLE_GAP = 4;
/** Where a lit branch meets the emblem. */
export const BLOODRIGHT_EMBLEM_EDGE = 71.3;

/** Even places around the emblem, clockwise from the top, for any number of options. */
export const bloodrightRing = (count: number, frame: BloodrightFrame) => {
  const step = (Math.PI * 2) / Math.max(1, count);
  const halfChord = count > 1 ? RING_RADIUS * Math.sin(step / 2) : RING_RADIUS;
  // Shrink the minimum gap on dense rings so every circle has a positive radius.
  const gap = Math.min(CIRCLE_GAP, halfChord);
  const radius = Math.min(CIRCLE_RADIUS, halfChord - gap / 2);
  return {
    /** Radius of every option's circle; branches start at its edge. */
    radius,
    // Extend the touch target only as far as the midpoint between neighbors.
    hitPadding: Math.min(6, halfChord - radius),
    branchStart: RING_RADIUS - radius,
    places: Array.from({ length: count }, (_, index) => ({
      angle: index * step,
      x: frame.centerX + Math.sin(index * step) * RING_RADIUS,
      y: frame.centerY - Math.cos(index * step) * RING_RADIUS,
    })),
  };
};
export type BloodrightRing = ReturnType<typeof bloodrightRing>;
