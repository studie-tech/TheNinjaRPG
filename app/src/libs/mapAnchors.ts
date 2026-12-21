/** Something on a map that an overlay holds on to. */
export type MapAnchor =
  /** A character, by its actor key (see `travelActorKey`); it may walk. */
  | { kind: "actor"; key: string }
  /** A tile of the sector map. */
  | { kind: "tile"; sector: number; x: number; y: number }
  /** A service building in a particular sector. */
  | { kind: "structure"; sector: number; id: string }
  /** The viewer's first objective marker. */
  | { kind: "objective" };

/** Where an anchor stands on the map canvas, in its CSS pixels. */
export type MapAnchorPoint = {
  x: number;
  /** The ground it stands on, and the top of what stands there. */
  foot: number;
  top: number;
  /** Height of one tile at the current zoom. */
  tile: number;
  /** The canvas it was measured on. A point outside it is off screen. */
  width: number;
  height: number;
  /** Projected facade width for a building, including parts outside the canvas. */
  span?: number;
  /** Projected tile corners in canvas CSS pixels, when a physical map can rotate. */
  polygon?: readonly { x: number; y: number }[];
};

/** Takes an anchor's point whenever it moves, or null once it is nowhere on the map. */
export type MapAnchorListener = (point: MapAnchorPoint | null) => void;

/**
 * Connects overlays to a map scene. Overlays subscribe with what they hold on to; the scene
 * reads `wanted` each frame and reports the points that moved. Positions reach the overlays
 * without a React render, so a bubble can follow a running character.
 */
export const createMapAnchors = () => {
  const subscriptions = new Map<
    string,
    { anchor: MapAnchor; listener: MapAnchorListener }
  >();
  const reported = new Map<string, { key: string; point: MapAnchorPoint | null }>();
  const wantedListeners = new Set<() => void>();
  return {
    /** Runs when an overlay starts following, so a scene at rest draws the frame it needs. */
    onWanted: (listener: () => void) => {
      wantedListeners.add(listener);
      return () => wantedListeners.delete(listener);
    },
    /** Every anchor overlays currently hold on to, by the overlay's id. */
    wanted: () => subscriptions as ReadonlyMap<string, { anchor: MapAnchor }>,
    /** Follow an anchor until the returned cleanup runs; an id follows one anchor at a time. */
    follow: (id: string, anchor: MapAnchor, listener: MapAnchorListener) => {
      const entry = { anchor, listener };
      subscriptions.set(id, entry);
      reported.delete(id);
      for (const notify of wantedListeners) notify();
      return () => {
        if (subscriptions.get(id) !== entry) return;
        subscriptions.delete(id);
        reported.delete(id);
      };
    },
    /** Tell an overlay where its anchor is; whole pixels that did not change are skipped. */
    report: (id: string, point: MapAnchorPoint | null) => {
      const key = point
        ? [
            point.x,
            point.foot,
            point.top,
            point.tile,
            point.width,
            point.height,
            point.span ?? 0,
            ...(point.polygon?.flatMap(({ x, y }) => [x, y]) ?? []),
          ]
            .map(Math.round)
            .join(":")
        : "";
      if (reported.get(id)?.key === key) return;
      reported.set(id, { key, point });
      subscriptions.get(id)?.listener(point);
    },
    /** The last point reported for an overlay. */
    pointOf: (id: string) => reported.get(id)?.point ?? null,
  };
};
export type MapAnchors = ReturnType<typeof createMapAnchors>;

/** Whether a point lies on its canvas. */
export const isOnCanvas = (point: MapAnchorPoint) =>
  point.x >= 0 &&
  point.x <= point.width &&
  point.foot >= 0 &&
  point.foot <= point.height;

/** A box over an anchor, in tiles. */
export type AnchoredBox = {
  width: number;
  height: number;
  /** Laid over the tile itself, centred on it, rather than standing on it. */
  isOnTile?: boolean;
};

/** A tile's own hex, twice as wide as it is tall, laid over the tile itself. */
export const TILE_HEX_BOX: AnchoredBox = { width: 2, height: 1, isOnTile: true };

/** Where such a box lies on the canvas: what stands on a tile rises from just below its centre. */
export const anchoredRect = (point: MapAnchorPoint, box: AnchoredBox) => {
  if (box.isOnTile && point.polygon?.length) {
    const left = Math.min(...point.polygon.map((p) => p.x));
    const top = Math.min(...point.polygon.map((p) => p.y));
    const spanX = Math.max(...point.polygon.map((p) => p.x)) - left;
    const spanY = Math.max(...point.polygon.map((p) => p.y)) - top;
    const width = (spanX * box.width) / 2;
    const height = spanY * box.height;
    return {
      left: left + (spanX - width) / 2,
      top: top + (spanY - height) / 2,
      width,
      height,
    };
  }
  const width = point.tile * box.width;
  const height = point.tile * box.height;
  return {
    left: point.x - width / 2,
    // A tile's centre lies half a tile above where a figure on it stands.
    top: box.isOnTile
      ? point.foot - point.tile / 2 - height / 2
      : point.foot + point.tile * 0.25 - height,
    width,
    height,
  };
};

/** Keep the entrance on the visible corner of the roof and below the map controls. */
export const buildingEntrance = (point: MapAnchorPoint) => {
  const { span, x, top, foot, width, height } = point;
  if (!span) return null;
  const rise = foot - top;
  const right = Math.min(x + span / 2, width - 8);
  const left = Math.max(x - span / 2, 8);
  const y = Math.max(top + rise * 0.2, 80);
  const bottom = Math.min(foot, height - 8);
  if (right <= left || bottom <= y) return null;
  const size = Math.min(44, span * 0.18);
  const touch = Math.max(size, Math.min(44, span / 2, rise / 2));
  // Reserve the bottom corners for steering and location actions.
  const inset = right - touch < 120 || width - right < 120 ? 120 : 8;
  return {
    right: Math.max(right, 8 + touch),
    top: Math.min(y, Math.max(80, height - inset - touch)),
    size,
    touch,
  };
};
