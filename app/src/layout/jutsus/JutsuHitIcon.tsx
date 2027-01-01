import type { AttackMethod } from "@/drizzle/constants";
import { cn } from "@/libs/shadui";

/**
 * Which tiles a jutsu hits, drawn as a small piece of the battlefield. The middle is the aimed
 * tile, or the player where it spreads around them. Tiles go up to the edge where it hits all.
 */
export function JutsuHitIcon({
  method,
  className,
}: {
  method: AttackMethod;
  className?: string;
}) {
  const isEverywhere = method === "ALL";
  const hit = HIT_TILES[method];
  return (
    <svg viewBox="-17 -17 34 34" className={cn("rounded-full", className)} aria-hidden>
      {(isEverywhere ? FIELD : FIELD.slice(0, 7)).map(({ key, points }, index) => (
        <polygon
          key={key}
          points={points}
          className={
            isEverywhere || hit.includes(index)
              ? "fill-current"
              : "fill-current/15 stroke-current/45"
          }
          strokeWidth={0.5}
        />
      ))}
    </svg>
  );
}

/** From the middle of one tile to its corners, and how much of that is drawn. */
const TILE_RADIUS = 4.3;
const DRAWN_RADIUS = 3.8;

const toTile = (q: number, r: number) => {
  const x = TILE_RADIUS * Math.sqrt(3) * (q + r / 2);
  const y = TILE_RADIUS * 1.5 * r;
  const points = [30, 90, 150, 210, 270, 330].map((degrees) => {
    const angle = (degrees * Math.PI) / 180;
    const corner = [
      x + DRAWN_RADIUS * Math.cos(angle),
      y + DRAWN_RADIUS * Math.sin(angle),
    ];
    return corner.map((value) => value.toFixed(2)).join(",");
  });
  return { key: `${q},${r}`, points: points.join(" ") };
};

/** The middle tile, the six around it clockwise from the right, then those further out. */
const FIELD = (() => {
  const near = [
    [0, 0],
    [1, 0],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [0, -1],
    [1, -1],
  ] as const;
  const steps = [-3, -2, -1, 0, 1, 2, 3];
  const far = steps.flatMap((q) =>
    steps
      .filter(
        (r) => Math.abs(q + r) <= 3 && Math.max(...[q, r, q + r].map(Math.abs)) > 1,
      )
      .map((r) => [q, r] as const),
  );
  return [...near, ...far].map(([q, r]) => toTile(q, r));
})();

const AROUND = [1, 2, 3, 4, 5, 6];

/** The hit tiles among the middle one and its neighbours, by their place in the field. */
const HIT_TILES: Record<AttackMethod, number[]> = {
  SINGLE: [0],
  ALL: [0, ...AROUND],
  AOE_CIRCLE_SPAWN: [0, ...AROUND],
  AOE_LINE_SHOOT: [4, 0, 1],
  AOE_WALL_SHOOT: [3, 0, 6],
  AOE_LARGE_WALL_SHOOT: [3, 0, 6],
  AOE_CIRCLE_SHOOT: AROUND,
  AOE_SPIRAL_SHOOT: AROUND,
  COORDINATES: [2, 4, 6],
};
