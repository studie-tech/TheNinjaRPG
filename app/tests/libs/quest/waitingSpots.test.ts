import { describe, expect, it } from "bun:test";
import { waitingSpots } from "@/libs/quest/villageCast";
import { dutyOfficer } from "@/libs/quest/villageOfficer";
import { getNeighborCoordinates, postCells } from "@/libs/sector-map/validation";
import { sectorMap } from "../../setup/sectorMap";

describe("waiting companions", () => {
  it("keeps the first actor on the pickup tile and stages the rest on different adjacent hexes", () => {
    const map = sectorMap(7, 7);
    for (const center of [
      { x: 2, y: 3 },
      { x: 3, y: 3 },
    ]) {
      const spots = waitingSpots(map, center, 4);
      expect(spots[0]).toEqual(center);
      expect(spots).toHaveLength(4);
      expect(new Set(spots.map(({ x, y }) => x + y * map.width)).size).toBe(4);
      for (const other of spots.slice(1))
        expect(getNeighborCoordinates(center)).toContainEqual(other);
      expect(waitingSpots(map, center, 2)).toEqual(spots.slice(0, 2));
    }
  });

  it("keeps posts, residents, water and buildings clear even at a narrow pickup", () => {
    const center = { x: 2, y: 2 };
    const post = { key: "gate", x: 1, y: 2, post: { side: 1, resident: dutyOfficer } };
    const map = sectorMap(
      5,
      5,
      (x, y) => (x === 3 && y === 2 ? { zone: "water" } : {}),
      {
        anchors: [post],
        buildings: [{ id: "hall", x: 2, y: 1 }],
      },
    );
    const spots = waitingSpots(map, center, 4);
    expect(spots).toHaveLength(4);
    expect(spots[0]).toEqual(center);
    for (const { x, y } of [...postCells(post), { x: 2, y: 1 }, { x: 3, y: 2 }])
      expect(spots).not.toContainEqual({ x, y });
    expect(spots.slice(1, 3)).toContainEqual({ x: 2, y: 3 });
    expect(spots.slice(1, 3)).toContainEqual({ x: 3, y: 1 });
  });

  it("stages open-water pickups together while keeping clear of the shrine", () => {
    const map = sectorMap(5, 5, () => ({ zone: "water", terrain: "ocean" }), {
      anchors: [{ key: "shrine.default", x: 2, y: 3 }],
    });
    const center = { x: 2, y: 2 };
    const spots = waitingSpots(map, center, 4);
    expect(spots[0]).toEqual(center);
    expect(spots).toHaveLength(4);
    expect(new Set(spots.map(({ x, y }) => x + y * map.width)).size).toBe(4);
    expect(spots).not.toContainEqual({ x: 2, y: 3 });
    for (const other of spots.slice(1))
      expect(getNeighborCoordinates(center)).toContainEqual(other);
  });

  it("omits unplaceable guests instead of stacking them or spilling beyond the map", () => {
    const map = sectorMap(1, 2);
    const center = { x: 0, y: 0 };
    expect(waitingSpots(map, center, 0)).toEqual([]);
    expect(waitingSpots(map, center, 4)).toEqual([center, { x: 0, y: 1 }]);
    expect(waitingSpots(map, { x: 1, y: 0 }, 4)).toEqual([]);
  });
});
