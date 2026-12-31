/** Something on a map that an overlay holds on to. */
export type MapAnchor =
  /** A character, by its actor key (see `travelActorKey`); it may walk. */
  | {
      kind: "actor";
      key: string;
      /** Head height in world units for non-human speakers. */
      height?: number;
    }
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
  /** Behind a perspective camera the projected X coordinate is mirrored. */
  behind?: boolean;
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
  const reported = new Map<string, MapAnchorPoint | null>();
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
      const previous = reported.get(id);
      if (point ? previous && samePixels(previous, point) : previous === null) return;
      reported.set(id, point);
      subscriptions.get(id)?.listener(point);
    },
    /** The last point reported for an overlay. */
    pointOf: (id: string) => reported.get(id) ?? null,
  };
};
export type MapAnchors = ReturnType<typeof createMapAnchors>;

/** Scenes submit fresh projections each frame. Compare them without building string keys. */
const samePixels = (a: MapAnchorPoint, b: MapAnchorPoint) => {
  if (
    a.behind !== b.behind ||
    Math.round(a.x) !== Math.round(b.x) ||
    Math.round(a.foot) !== Math.round(b.foot) ||
    Math.round(a.top) !== Math.round(b.top) ||
    Math.round(a.tile) !== Math.round(b.tile) ||
    Math.round(a.width) !== Math.round(b.width) ||
    Math.round(a.height) !== Math.round(b.height)
  )
    return false;
  const from = a.polygon;
  const to = b.polygon;
  if (!from || !to) return !from?.length && !to?.length;
  if (from.length !== to.length) return false;
  for (let i = 0; i < from.length; i++) {
    const p = from[i];
    const q = to[i];
    if (
      !p ||
      !q ||
      Math.round(p.x) !== Math.round(q.x) ||
      Math.round(p.y) !== Math.round(q.y)
    )
      return false;
  }
  return true;
};

/** Whether a point lies on its canvas. */
export const isOnCanvas = (point: MapAnchorPoint) =>
  !point.behind &&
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
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    for (const corner of point.polygon) {
      left = Math.min(left, corner.x);
      top = Math.min(top, corner.y);
      right = Math.max(right, corner.x);
      bottom = Math.max(bottom, corner.y);
    }
    const spanX = right - left;
    const spanY = bottom - top;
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

/** Keep a usable target on the panel without pinning off-screen doors to the HUD. */
export const buildingEntrance = (point: MapAnchorPoint) => {
  if (!isOnCanvas(point)) return null;
  return {
    x: point.x,
    y: point.foot,
    size: Math.min(44, Math.max(24, point.tile * 0.35)),
    touch: 44,
  };
};

/** Point down over a subject in view, or toward the nearest turn at a safe screen edge. */
export const waypointPlacement = (point: MapAnchorPoint) => {
  const { x, width, height, top, foot, behind } = point;
  const edge = 30;
  if (behind || x < edge || x > width - edge) {
    const right = behind ? x < width / 2 : x > width / 2;
    return { x: right ? width - edge : edge, y: height / 2, angle: right ? -90 : 90 };
  }
  if (foot < 0) return { x, y: 82, angle: 180 };
  return { x, y: Math.min(height - 70, Math.max(82, top - 26)), angle: 0 };
};
