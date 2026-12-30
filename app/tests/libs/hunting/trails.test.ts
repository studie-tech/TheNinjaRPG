import { expect, it } from "bun:test";
import { huntAnchor, quarry } from "@/libs/hunting/quarry";
import {
  huntingSignProblem,
  huntTrail,
  previewHuntingSign,
} from "@/libs/hunting/trails";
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

it("reserves distinct signs and approaches for each resident of a sector and stages its reaction", () => {
  const { map } = huntingRange();
  expect(new Set(quarry.map((q) => q.contractId)).size).toBe(18);
  for (const sector of new Set(quarry.map((q) => q.sector))) {
    const home = { ...map, sector };
    const occupied = new Set<string>();
    for (const q of quarry.filter((q) => q.sector === sector)) {
      const trail = huntTrail(
        home,
        { id: q.contractId, aiId: q.aiId, sectors: [sector] },
        0,
      )!;
      expect(trail.sign).toBe(q.sign);
      expect(trail.behavior).toBe(q.behavior);
      expect(trail.motion.at(-1)).toEqual(trail.target);
      expect(trail.path.at(-2)).toEqual(trail.approach);
      if (q.behavior === "guard") expect(trail.motion).toEqual([trail.target]);
      if (q.behavior === "flee") expect(trail.motion).toEqual(trail.path);
      if (q.behavior === "ambush") expect(trail.motion).toHaveLength(2);
      for (const point of [trail.track, ...trail.path]) {
        const key = JSON.stringify(point);
        expect(occupied.has(key)).toBe(false);
        occupied.add(key);
      }
    }
  }
});

it("requires both a saved tracking rule and a reachable published sign to introduce a new creature", () => {
  const { map, contract } = huntingRange();
  const custom = { ...contract, id: "new", aiId: "boar" };
  const tracking = { sign: "A torn root", behavior: "ambush" as const };
  const track = { x: 7, y: 8 };
  const authored = {
    ...map,
    anchors: [...map.anchors, { key: huntAnchor(custom.id), ...track }],
  };
  expect(huntTrail(map, { ...custom, tracking }, 0)).toBeUndefined();
  expect(huntTrail(authored, custom, 0)).toBeUndefined();
  expect(huntTrail(authored, { ...custom, tracking }, 0)).toMatchObject({
    track,
    ...tracking,
  });
});

it("previews the complete replacement rotation and the actual ambush approach", () => {
  const { map, contract } = huntingRange();
  const trap = {
    ...contract,
    tracking: { sign: "Bent grass", behavior: "ambush" as const },
  };
  const current = huntTrail(map, trap, 0)!;
  const preview = previewHuntingSign(map, current.track, trap);
  expect(preview.before[0]).toEqual(current);
  expect(preview.anchor).toEqual({ key: huntAnchor(contract.id), ...current.track });
  const pinned = { ...map, anchors: [...map.anchors, preview.anchor!] };
  expect(preview.after).toEqual([huntTrail(pinned, trap, 0)!]);
  expect(preview.after?.[0]?.motion).toHaveLength(2);
  expect(huntingSignProblem(pinned)).toBeUndefined();
  expect(previewHuntingSign(pinned, current.track, trap).error).toBeDefined();
  const masked = {
    ...pinned,
    anchors: [...pinned.anchors, { ...current.track, key: huntAnchor("other") }],
  };
  expect(huntingSignProblem(masked)).toContain("reachable");
  expect(
    huntingSignProblem({
      ...pinned,
      anchors: [
        ...pinned.anchors,
        { ...current.track, key: huntAnchor(contract.id, 1) },
      ],
    }),
  ).toContain("reachable");
  expect(previewHuntingSign(map, { x: 0, y: 1 }, contract).error).toContain(
    "reachable",
  );
  expect(
    previewHuntingSign(map, current.track, { ...contract, sectors: [340] }).error,
  ).toContain("sector");
  expect(map.anchors).toHaveLength(1);
});
