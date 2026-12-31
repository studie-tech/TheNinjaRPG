import { describe, expect, it, vi } from "bun:test";
import {
  anchoredRect,
  createMapAnchors,
  isOnCanvas,
  type MapAnchorPoint,
  waypointPlacement,
} from "@/libs/mapAnchors";

const point = (patch: Partial<MapAnchorPoint> = {}): MapAnchorPoint => ({
  x: 100,
  foot: 120,
  top: 80,
  tile: 40,
  width: 400,
  height: 300,
  ...patch,
});
const lemu = { kind: "actor", key: "npc:lemu:0:0" } as const;

describe("map anchors", () => {
  it("keeps a waypoint above its subject and points to the correct edge behind the camera", () => {
    expect(waypointPlacement(point({ top: 150 }))).toEqual({
      x: 100,
      y: 124,
      angle: 0,
    });
    expect(waypointPlacement(point({ x: -10 }))).toEqual({ x: 30, y: 150, angle: 90 });
    expect(waypointPlacement(point({ x: -10, behind: true }))).toEqual({
      x: 370,
      y: 150,
      angle: -90,
    });
    expect(waypointPlacement(point({ foot: -20 })).angle).toBe(180);
  });
  it("tells the scene what overlays hold on to, until they let go", () => {
    const anchors = createMapAnchors();
    const stop = anchors.follow("bubble", lemu, vi.fn());
    expect([...anchors.wanted()].map(([id, { anchor }]) => [id, anchor])).toEqual([
      ["bubble", lemu],
    ]);
    stop();
    expect(anchors.wanted().size).toBe(0);
  });

  it("reports a point when it moves by a pixel, and only then", () => {
    const anchors = createMapAnchors();
    const listener = vi.fn();
    anchors.follow("bubble", lemu, listener);
    anchors.report("bubble", point());
    anchors.report("bubble", point({ x: 100.2 }));
    expect(listener).toHaveBeenCalledTimes(1);
    anchors.report("bubble", point({ x: 104 }));
    anchors.report("bubble", null);
    anchors.report("bubble", null);
    expect(listener.mock.calls.map(([at]) => at?.x ?? null)).toEqual([100, 104, null]);
    expect(anchors.pointOf("bubble")).toBeNull();
  });

  it("gives an overlay that changes its anchor the new point at once", () => {
    const anchors = createMapAnchors();
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = anchors.follow("bubble", lemu, first);
    anchors.report("bubble", point());
    anchors.follow("bubble", { kind: "objective" }, second);
    // The replaced overlay's cleanup leaves the new one following.
    stopFirst();
    anchors.report("bubble", point());
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("asks a scene at rest for a frame when an overlay starts following", () => {
    const anchors = createMapAnchors();
    const invalidate = vi.fn();
    const stop = anchors.onWanted(invalidate);
    anchors.follow("bubble", lemu, vi.fn());
    stop();
    anchors.follow("glow", lemu, vi.fn());
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("lays a tile's own box over the tile, centred half a tile above where figures stand", () => {
    expect(anchoredRect(point(), { width: 2, height: 1, isOnTile: true })).toEqual({
      left: 60,
      top: 80,
      width: 80,
      height: 40,
    });
    // What stands on a tile rises from just below its centre.
    expect(anchoredRect(point(), { width: 1, height: 2 }).top).toBe(50);
  });

  it("knows when a point is off its canvas", () => {
    expect(isOnCanvas(point())).toBe(true);
    expect(isOnCanvas(point({ x: -1 }))).toBe(false);
    expect(isOnCanvas(point({ foot: 301 }))).toBe(false);
  });
});

it("places a rotated physical tile's box around its projected corners and reports rotations", () => {
  const polygon = [
    { x: 10, y: 40 },
    { x: 20, y: 20 },
    { x: 60, y: 10 },
    { x: 90, y: 30 },
    { x: 80, y: 50 },
    { x: 40, y: 60 },
  ];
  const at = point({ polygon });
  expect(anchoredRect(at, { width: 2, height: 1, isOnTile: true })).toEqual({
    left: 10,
    top: 10,
    width: 80,
    height: 50,
  });
  const anchors = createMapAnchors();
  const listener = vi.fn();
  anchors.follow("tile", { kind: "tile", sector: 1, x: 2, y: 3 }, listener);
  anchors.report("tile", at);
  anchors.report("tile", {
    ...at,
    polygon: polygon.map((p) => ({ ...p, x: p.x + 0.2 })),
  });
  expect(listener).toHaveBeenCalledTimes(1);
  anchors.report("tile", {
    ...at,
    polygon: polygon.map((p) => ({ ...p, x: p.x + 2 })),
  });
  expect(listener).toHaveBeenCalledTimes(2);
});

it("follows a rotating corner and later loses the outline with a stationary centre", () => {
  const anchors = createMapAnchors();
  const listener = vi.fn();
  anchors.follow("tile", { kind: "tile", sector: 1, x: 2, y: 3 }, listener);
  for (const y of [10, 10.1, 10.5, 11]) {
    anchors.report(
      "tile",
      point({
        polygon: [
          { x: 1, y: 5 },
          { x: 2, y },
        ],
      }),
    );
  }
  expect(listener).toHaveBeenCalledTimes(2);
  anchors.report("tile", point());
  anchors.report("tile", point({ polygon: [] }));
  expect(listener).toHaveBeenCalledTimes(3);
  anchors.report("tile", point({ width: 401 }));
  anchors.report("tile", point({ width: 401, height: 301 }));
  expect(listener).toHaveBeenCalledTimes(5);
  anchors.report("tile", null);
  anchors.report("tile", null);
  expect(listener).toHaveBeenCalledTimes(6);
  expect(anchors.pointOf("tile")).toBeNull();
});
