import { afterEach, expect, it, vi } from "bun:test";
import type { z } from "zod";
import { SECTOR_MAP_MAX_DIMENSION } from "@/drizzle/constants";
import type { Quest } from "@/drizzle/schema";
import { resourcePockets } from "@/libs/fieldResources";
import { generateSectorMap } from "@/libs/sector-map/generate";
import { gatheringRouter } from "@/server/api/routers/gathering";
import { findResourceDestinations } from "@/server/utils/fieldResources";
import * as sectorMaps from "@/server/utils/sectorMap";
import { CollectItem } from "@/validators/objectives";
import { planetScaleFixture } from "../../../setup/planetscale";
import { trackerQuest } from "../../../setup/quest";
import { sectorMap } from "../../../setup/sectorMap";

afterEach(() => vi.restoreAllMocks());

const copper = "etRS8lEAPgfAf7wl8iyl_";
const iron = "HPUZcNvaep3HcymPIFbOC";
const user = {
  userId: "collector",
  sector: 54,
  role: "USER" as const,
  playsAsPlayer: false,
  villageId: null,
};
const collection = (id: string, sector: number) =>
  trackerQuest(
    id,
    [
      CollectItem.parse({
        id: "ore",
        task: "collect_item",
        item_name: "Ore",
        sectorType: "specific",
        sector,
        locationType: "random",
        collectItemIds: ["ore"],
        collect_time_minutes: 1,
      }),
    ],
    "gathering",
    { teamEnabled: false, retryDelay: "none" },
  ) as unknown as Quest;

it("keeps the contract available when the published destination has no site", async () => {
  const water = generateSectorMap(55, false);
  const island = sectorMap(8, 8, undefined, { sector: 56 });
  const { database, statements } = planetScaleFixture((query) => {
    const blob = query.includes("normalizedJson");
    return {
      fields: [
        { name: "id", type: "VARCHAR" },
        { name: "sector", type: "INT32" },
        { name: "version", type: "INT32" },
        ...(blob ? [{ name: "normalizedJson", type: "JSON" as const }] : []),
      ],
      rows: [
        ["water", "55", "1", ...(blob ? [JSON.stringify(water)] : [])],
        ["island", "56", "2", ...(blob ? [JSON.stringify(island)] : [])],
        ["older", "56", "1", ...(blob ? [JSON.stringify(water)] : [])],
      ],
    };
  });
  const quests = [collection(copper, 55), collection(iron, 56)];
  expect(resourcePockets(water, quests).get(copper)).toEqual([]);
  for (const warm of [false, true]) {
    const destinations = await findResourceDestinations(database, user, quests, quests);
    expect(destinations.has(copper)).toBeFalse();
    expect(destinations.get(iron)).toBe(56);
    expect(statements).toHaveLength(warm ? 1 : 2);
    expect(statements[0]).toContain("PUBLISHED");
    expect(statements[0]).toContain("version");
    expect(statements[0]).not.toContain("normalizedJson");
    if (!warm) expect(statements[1]).toContain("normalizedJson");
    statements.length = 0;
  }
});

it("checks only the nearest map and respects sites reserved by higher level quests", async () => {
  const { database } = planetScaleFixture(() => ({
    fields: [
      { name: "id", type: "VARCHAR" },
      { name: "sector", type: "INT32" },
      { name: "version", type: "INT32" },
    ],
    rows: ["54", "55", "56"].map((sector) => [sector, sector, "1"]),
  }));
  const island = sectorMap(
    6,
    6,
    (x, y) => ({
      zone: x === 3 && y === 3 ? "wilderness" : "water",
    }),
    { sector: 54 },
  );
  const maps = vi
    .spyOn(sectorMaps, "fetchPublishedSectorMaps")
    .mockResolvedValue(new Map([[54, island]]));
  const ore = collection(copper, 54);
  Object.assign(ore.content.objectives[0]!, {
    sectorType: "from_list",
    sectorList: ["56", "55", "54"],
  });
  const locked = { ...collection(iron, 54), requiredLevel: 90 };
  expect(resourcePockets(island, [ore]).get(copper)).toEqual([{ x: 3, y: 3 }]);
  const destinations = await findResourceDestinations(
    database,
    user,
    [ore],
    [ore, locked],
  );
  expect(destinations.has(copper)).toBeFalse();
  expect(maps).toHaveBeenCalledTimes(1);
  expect(maps.mock.calls[0]?.[1]).toEqual([54]);
});

it("accepts work on a site beyond the default map dimensions", () => {
  const map = sectorMap(32, 32);
  map.anchors.push({ key: `resource.${copper}.0`, x: 28, y: 28 });
  const [site] = resourcePockets(map, [collection(copper, 1)]).get(copper)!;
  expect(site).toEqual({ x: 28, y: 28 });
  const work = gatheringRouter.work._def.inputs[0] as z.ZodType;
  const input = {
    ...site,
    sector: 1,
    questId: copper,
    generation: 0,
    revision: 1,
    mapId: "mine",
    action: "start",
  };
  expect(work.parse(input)).toEqual(input);
  for (const coordinate of [-1, 0.5, SECTOR_MAP_MAX_DIMENSION]) {
    expect(work.safeParse({ ...input, x: coordinate }).success).toBeFalse();
    expect(work.safeParse({ ...input, y: coordinate }).success).toBeFalse();
  }
});
