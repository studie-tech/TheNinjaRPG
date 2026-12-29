import { describe, expect, it } from "bun:test";
import type { TravelWindowEntry } from "@/libs/rendering/scenes/travel";
import {
  createReaderArrival,
  travelSectorKey,
} from "@/libs/rendering/scenes/travelData";
import { groundedSectorKey } from "@/libs/rendering/sectorGeneration";

const structure = {
  id: "tower",
  image: "tower.webp",
  longitude: 4,
  latitude: 5,
  hasPage: 1,
  lastUpgradedAt: new Date(0),
};
const entry = {
  sector: 724,
  dx: 0,
  dy: 0,
  map: { width: 26, height: 26, metadata: { sourceHash: "v1" } },
  structures: [structure],
  villageType: "VILLAGE",
  globalTileType: 1,
} as unknown as TravelWindowEntry;
const key = (value = entry, version = "v1", light = false) =>
  travelSectorKey(value, version, light, []);

describe("travel sector identity", () => {
  it("retains static content across border crossings and regenerated structure timestamps", () => {
    expect(
      key({
        ...entry,
        dx: -1,
        dy: 1,
        structures: [{ ...entry.structures[0]!, lastUpgradedAt: new Date() }],
      }),
    ).toBe(key());
  });
  it("replaces changed terrain, scenery, layout and library data", () => {
    expect(key({ ...entry, map: { ...entry.map, name: "Revised" } })).not.toBe(key());
    expect(
      key({ ...entry, structures: [{ ...entry.structures[0]!, image: "new.webp" }] }),
    ).not.toBe(key());
    expect(
      key({ ...entry, structures: [{ ...entry.structures[0]!, route: "/bank" }] }),
    ).not.toBe(key());
    expect(key(entry, "v2")).not.toBe(key());
    expect(key(entry, "v1", true)).not.toBe(key());
  });
  it("invalidates neighboring wall footings while retaining identical cells in any insertion order", () => {
    const a = groundedSectorKey(key(), new Set(["4,0", "5,0"]));
    expect(groundedSectorKey(key(), new Set(["5,0", "4,0"]))).toBe(a);
    expect(groundedSectorKey(key(), new Set(["6,0"]))).not.toBe(a);
  });
});

it("faces an explicitly requested reader once, without steering a return or manual orbit", () => {
  const arrive = createReaderArrival();
  const visit = {
    sector: 210,
    col: 7,
    row: 3,
    routeTarget: { sector: 210, x: 5, y: 2, readerQuestId: "chart" },
  };
  const here = { ...visit, col: 5, row: 2 };
  expect(arrive(visit, false, true)).toBeUndefined();
  expect(arrive(here, false, false)).toBeUndefined();
  expect(arrive(here, false, true)).toContain("post:field:chart");
  expect(arrive(here, false, true)).toBeUndefined();
  arrive(visit, false, true);
  expect(arrive(here, false, true)).toBeUndefined();
  const next = { ...visit.routeTarget };
  arrive({ ...visit, routeTarget: next }, false, true);
  arrive({ ...visit, routeTarget: next }, true, true);
  expect(arrive({ ...here, routeTarget: next }, false, true)).toBeUndefined();
  expect(arrive({ ...here, routeTarget: { ...next } }, false, true)).toBeUndefined();
  const tile = { x: 5, y: 2, sector: 210 };
  arrive({ ...visit, routeTarget: tile }, false, true);
  expect(arrive({ ...here, routeTarget: tile }, false, true)).toBeUndefined();
});
