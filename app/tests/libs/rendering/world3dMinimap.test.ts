import { expect, it } from "bun:test";
import { minimapMarkers } from "@/libs/minimapMarkers";
import { minimapPin } from "@/libs/rendering/world3d/minimap";

it("keeps north above the player or to their right when looking west", () => {
  const north = minimapPin(0, -5, 0);
  expect(north.edge).toBe(false);
  expect(north.y).toBeLessThan(0);
  const turned = minimapPin(0, -5, Math.PI / 2);
  expect(turned.x).toBeCloseTo(-north.y);
  expect(turned.y).toBeCloseTo(0);
  expect(minimapPin(-5, 0, Math.PI / 2).y).toBeCloseTo(north.y);
});

it("keeps a distant objective on the same bearing as it reaches the rim", () => {
  const { x, y, edge } = minimapPin(300, 400, 0);
  expect(edge).toBe(true);
  expect(x / y).toBeCloseTo(3 / 4);
  expect(Math.hypot(x, y)).toBeLessThan(80);
  expect(minimapPin(3, 4, 0).edge).toBe(false);
});

it("uses the current village doors and avoids duplicate dungeon and quest pins", () => {
  const door = { longitude: 4, latitude: 7, hasPage: 1 };
  const location = {
    sector: 301,
    longitude: 1,
    latitude: 2,
    name: "Ruins",
    scale: 1,
    description: "",
    assetId: "ruins",
  };
  expect(
    minimapMarkers(
      301,
      [
        { ...door, route: "/townhall" },
        { ...door, route: "/hospital", hasPage: 0 },
        { ...door, route: "/dungeon", hasPage: 0, longitude: 8 },
      ],
      [
        { ...location, id: "dungeon:custom" },
        { ...location, id: "quest:active", active: true },
        { ...location, id: "far", sector: 302 },
        { ...location, id: "here" },
      ],
      301,
    ),
  ).toEqual([
    { kind: "village", sector: 301, showBearing: true, tile: { col: 4, row: 7 } },
    { kind: "dungeon", sector: 301, tile: { col: 8, row: 7 } },
    { kind: "landmark", sector: 301, tile: { col: 1, row: 2 } },
  ]);
});

it("keeps the Town Hall badge but reserves the rim arrow for a remote destination", () => {
  const townHall = { route: "/townhall", longitude: 4, latitude: 7, hasPage: 1 };
  const local = { kind: "village", sector: 301, tile: { col: 4, row: 7 } } as const;
  expect(minimapMarkers(301, [townHall], [], 0)).toEqual([
    { kind: "village", sector: 0, showBearing: true },
    { ...local, showBearing: false },
  ]);
  expect(minimapMarkers(301, [townHall], [])).toEqual([
    { ...local, showBearing: true },
  ]);
});
