import { expect, it } from "bun:test";
import { huntTrail } from "@/libs/hunting/trails";
import { minimapMarkers } from "@/libs/minimapMarkers";
import { getNeighborCoordinates } from "@/libs/sector-map/validation";
import { huntingRange } from "../../setup/hunting";

it("keeps a trail stable on a reordered map, rotates after wins, and reserves an open hex for each approach", () => {
  const { map, contract } = huntingRange();
  const first = huntTrail(map, contract, 0)!;
  expect(first.path.length).toBeGreaterThanOrEqual(3);
  expect(first.path.at(-1)).toEqual(first.target);
  expect(first.path.at(-2)).toEqual(first.approach);
  for (const [index, p] of first.path.entries())
    expect(getNeighborCoordinates(first.path[index - 1] ?? first.track)).toContainEqual(
      p,
    );
  expect(huntTrail({ ...map, tiles: [...map.tiles].reverse() }, contract, 0)).toEqual(
    first,
  );
  expect(huntTrail(map, contract, 1)?.target).not.toEqual(first.target);
  expect(huntTrail(map, { ...contract, aiId: "ambient" }, 0)).toBeUndefined();
  expect(huntTrail(map, { ...contract, sectors: [1] }, 0)).toBeUndefined();
});

it("respects staff sign locations and excludes water, blocked or disconnected pockets and occupied posts", () => {
  const { map, contract } = huntingRange();
  const preferred = { x: 7, y: 8 };
  const anchored = {
    ...map,
    anchors: [...map.anchors, { key: `hunt.${contract.id}.0`, ...preferred }],
  };
  expect(huntTrail(anchored, contract, 0)?.track).toEqual(preferred);
  const post = {
    ...anchored,
    anchors: [...anchored.anchors, { key: "quest.shore", ...preferred }],
  };
  expect(huntTrail(post, contract, 0)?.track).not.toEqual(preferred);
  for (const tile of [
    { blocked: true },
    { battleBiome: "ocean" as const },
    { zone: "water" as const },
  ]) {
    expect(
      huntTrail(
        { ...map, tiles: map.tiles.map((t) => ({ ...t, ...tile })) },
        contract,
        0,
      ),
    ).toBeUndefined();
  }
  expect(
    huntTrail(
      { ...map, tiles: map.tiles.filter((t) => t.y !== 1 && t.x !== 1) },
      contract,
      0,
    ),
  ).toBeUndefined();
});

it("pins the sign until preparation starts and then pins the safe approach", () => {
  const { map, contract } = huntingRange();
  const site = { ...huntTrail(map, contract, 0)!, sector: map.sector };
  for (const session of [null, { readyAt: null }, { readyAt: new Date() }]) {
    const point = session?.readyAt ? site.approach : site.track;
    const markers = minimapMarkers(map.sector, [], [], undefined, undefined, [
      { ...site, session },
    ]);
    expect(markers).toEqual([
      { sector: map.sector, kind: "hunting", tile: { col: point.x, row: point.y } },
    ]);
  }
});
