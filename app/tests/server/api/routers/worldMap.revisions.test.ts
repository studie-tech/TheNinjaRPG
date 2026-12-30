import { beforeEach, expect, it } from "bun:test";
import { SECTOR_MAP_VERSION } from "@/drizzle/constants";
import { sectorMap, userData } from "@/drizzle/schema";
import { huntAnchor } from "@/libs/hunting/quarry";
import { worldMapRouter } from "@/server/api/routers/worldMap";
import { invalidatePublishedMapCache } from "@/server/utils/sectorMap";
import { insertUsers } from "../../../setup/factories";
import { sectorMap as makeMap } from "../../../setup/sectorMap";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("sector editor revisions", () => {
  beforeEach(async () => {
    await resetTables(sectorMap, userData);
    invalidatePublishedMapCache();
    await insertUsers([
      { userId: "editor", role: "CONTENT" },
      { userId: "player", role: "USER" },
    ]);
  });
  const map = { ...makeMap(3, 3), formatVersion: SECTOR_MAP_VERSION } as const;
  it("preserves the live map until publish, keeps archived versions readable and rejects stale saves", async () => {
    const api = callerForDatabase(worldMapRouter, "editor", await getTestDatabase());
    const live = await api.saveSectorMap({ map, latestVersion: 0, publish: true });
    if (!("id" in live)) throw Error(live.message);
    const draft = await api.saveSectorMap({
      map: { ...map, name: "Grove" },
      latestVersion: 1,
      publish: false,
    });
    if (!("id" in draft)) throw Error(draft.message);
    expect((await api.archiveSectorMap({ id: live.id })).success).toBe(false);
    expect(
      (await api.saveSectorMap({ map, latestVersion: 1, publish: true })).success,
    ).toBe(false);
    const rows = () =>
      api
        .listSectorMaps({ sector: map.sector })
        .then((rows) => rows.map((row) => row.status));
    expect(await rows()).toEqual(["DRAFT", "PUBLISHED"]);
    expect((await api.archiveSectorMap({ id: draft.id })).success).toBe(true);
    const saved = await api.getSectorMapById({ id: draft.id });
    expect(saved.normalizedJson.name).toBe("Grove");
    expect(
      await api.saveSectorMap({
        map: { ...saved.normalizedJson, formatVersion: SECTOR_MAP_VERSION },
        latestVersion: 2,
        publish: true,
      }),
    ).toMatchObject({ success: true, version: 3 });
    expect(await rows()).toEqual(["PUBLISHED", "ARCHIVED", "ARCHIVED"]);
    expect((await api.getSectorMapById({ id: live.id })).normalizedJson).toEqual(map);
  });
  it("reloads an authored sign draft and refuses to publish a blocked trail", async () => {
    const db = await getTestDatabase();
    const api = callerForDatabase(worldMapRouter, "editor", db);
    const range = { ...makeMap(16, 16), formatVersion: SECTOR_MAP_VERSION } as const;
    const sign = { key: huntAnchor("forest"), x: 7, y: 8 };
    const draft = { ...range, anchors: [...range.anchors, sign] };
    const saved = await api.saveSectorMap({
      map: draft,
      latestVersion: 0,
      publish: false,
    });
    if (!("id" in saved)) throw new Error(saved.message);
    const readback = await api.getSectorMapById({ id: saved.id });
    expect(readback.normalizedJson.anchors).toContainEqual(sign);
    const conflict = {
      ...draft,
      anchors: [...draft.anchors, { ...sign, key: "resident" }],
    };
    expect(
      (await api.saveSectorMap({ map: conflict, latestVersion: 1, publish: true }))
        .success,
    ).toBe(false);
    expect(await api.listSectorMaps({ sector: range.sector })).toHaveLength(1);
  });

  it("rejects unauthorized and incomplete revisions without consuming a version", async () => {
    const db = await getTestDatabase();
    const api = callerForDatabase(worldMapRouter, "editor", db);
    const input = { map, latestVersion: 0, publish: false };
    expect(
      (await callerForDatabase(worldMapRouter, "player", db).saveSectorMap(input))
        .success,
    ).toBe(false);
    expect(
      (await api.saveSectorMap({ ...input, map: { ...map, tiles: [] } })).success,
    ).toBe(false);
    const attempts = await Promise.all([
      api.saveSectorMap(input),
      api.saveSectorMap(input),
    ]);
    expect(attempts.filter((result) => result.success)).toHaveLength(1);
    expect(await api.listSectorMaps({ sector: map.sector })).toHaveLength(1);
  });
});
