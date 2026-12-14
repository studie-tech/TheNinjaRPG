import { MapAnchored } from "@/layout/map/MapAnchored";
import { type MapAnchors, TILE_HEX_BOX } from "@/libs/mapAnchors";

/**
 * The battlefield's answer to a tap beyond the selected action's reach: the tapped tile is
 * ringed red, and a line over the field says how far the action reaches and how far the tap
 * was, as a status that screen readers announce. The line keeps clear of the field's top
 * edge, where a lesson's pointer can hang from the controls above.
 */
export const CombatReachNotice = ({
  anchors,
  notice,
}: {
  anchors: MapAnchors;
  notice?: CombatReachMiss;
}) => (
  <>
    <MapAnchored
      anchors={anchors}
      anchor={
        notice
          ? { kind: "tile", sector: 0, x: notice.tile.col, y: notice.tile.row }
          : null
      }
      box={TILE_HEX_BOX}
    >
      {notice && (
        <svg
          key={notice.key}
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible"
        >
          <polygon
            points={HEX_POINTS}
            className="fill-red-500/15 stroke-red-500"
            strokeWidth={3}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
    </MapAnchored>
    {notice && (
      <p
        key={notice.key}
        role="status"
        className="motion-safe:animate-speech-pop pointer-events-none absolute inset-x-0 top-12 z-10 mx-auto w-fit max-w-[calc(100%-1rem)] rounded-lg bg-black/90 px-3 py-1.5 text-center text-white shadow-xl"
      >
        <strong>Out of reach.</strong> {describeReachMiss(notice)}
      </p>
    )}
  </>
);

/** What the notice says about a tap beyond an action's reach. */
export const describeReachMiss = (miss: Omit<CombatReachMiss, "key" | "tile">) => {
  const { actionName: name, range, distance, fighterName, isMove } = miss;
  if (range === 0) return `${name} only reaches your own tile.`;
  const reach = `${name} reaches ${tiles(range)}`;
  if (isMove) return `${reach} at a time: tap a highlighted tile.`;
  return fighterName
    ? `${reach}; ${fighterName} is ${tiles(distance)} away.`
    : `${reach}; that tile is ${tiles(distance)} away.`;
};

const tiles = (count: number) => `${count} ${count === 1 ? "tile" : "tiles"}`;

/** A flat-topped hex filling its box, in a 100 x 100 view. */
const HEX_POINTS = "0,50 25,0 75,0 100,50 75,100 25,100";

/** A tap beyond the selected action's reach, as the notice shows it. */
export type CombatReachMiss = {
  /** Grows with every tap, so a repeated answer pops in again. */
  key: number;
  /** Where the tap landed: the tapped fighter's own tile, or the tapped tile. */
  tile: { col: number; row: number };
  actionName: string;
  range: number;
  distance: number;
  fighterName?: string;
  isMove: boolean;
};
