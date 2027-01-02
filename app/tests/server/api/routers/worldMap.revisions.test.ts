import { beforeEach, expect, it } from "bun:test";
import { SECTOR_MAP_VERSION } from "@/drizzle/constants";
import { huntingHabitat, huntingSession, sectorMap, userData } from "@/drizzle/schema";
import { huntAnchor } from "@/libs/hunting/quarry";
import { worldMapRouter } from "@/server/api/routers/worldMap";
import { invalidatePublishedMapCache } from "@/server/utils/sectorMap";
import { insertUsers } from "../../../setup/factories";
import {
  huntingContract,
  huntingHabitatContent,
  huntingRange,
} from "../../../setup/hunting";
import { sectorMap as makeMap } from "../../../setup/sectorMap";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("sector editor revisions", () => {
  beforeEach(async () => {
    await resetTables(sectorMap, userData, huntingHabitat, huntingSession);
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
  it("rejects stranded gathering pins but keeps the older map readable for repair", async () => {
    const db = await getTestDatabase();
    const api = callerForDatabase(worldMapRouter, "editor", db);
    const bare = makeMap(10, 10, (x, y) =>
      x === 5 && y === 5 ? { zone: "water" } : {},
    );
    const site = (x: number) => {
      const anchors = [...bare.anchors, { key: "resource.copper.0", x, y: 5 }];
      return { ...bare, formatVersion: SECTOR_MAP_VERSION, anchors } as const;
    };
    const saved = await api.saveSectorMap({
      map: site(4),
      latestVersion: 0,
      publish: true,
    });
    if (!("id" in saved)) throw Error(saved.message);
    for (const publish of [false, true]) {
      expect(
        await api.saveSectorMap({ map: site(5), latestVersion: 1, publish }),
      ).toMatchObject({
        success: false,
        message: expect.stringContaining("Gathering site at 5, 5"),
      });
    }
    await db.update(sectorMap).set({ normalizedJson: site(5) });
    expect((await api.getSectorMapById({ id: saved.id })).normalizedJson).toEqual(
      site(5),
    );
    expect(
      await api.saveSectorMap({ map: site(6), latestVersion: 1, publish: true }),
    ).toMatchObject({ success: true, version: 2 });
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

  it("preserves the last working sign through publication, replacement and rollback", async () => {
    const db = await getTestDatabase();
    const api = callerForDatabase(worldMapRouter, "editor", db);
    const bare = makeMap(16, 16);
    const contract = {
      ...huntingContract(),
      tracking: { behavior: "ambush" as const, sign: "Torn roots" },
    };
    const content = { ...huntingHabitatContent(), contracts: [contract] };
    const sign = { key: huntAnchor(contract.id), x: 7, y: 8 };
    const range = { ...bare, anchors: [...bare.anchors, sign] };
    const publish = (next: typeof bare, latestVersion: number) =>
      api.saveSectorMap({
        map: { ...next, formatVersion: SECTOR_MAP_VERSION },
        latestVersion,
        publish: true,
      });
    const old = await publish(bare, 0);
    if (!("id" in old)) throw Error(old.message);
    expect((await publish(range, 1)).success).toBe(true);
    await db
      .insert(huntingHabitat)
      .values({ id: "forest", content, updatedAt: new Date() });
    const draft = await recordQueries(() =>
      api.saveSectorMap({
        map: { ...bare, formatVersion: SECTOR_MAP_VERSION },
        latestVersion: 2,
        publish: false,
      }),
    );
    expect(draft.result.success).toBe(true);
    expect(draft.statements.some((s) => s.includes("Hunting"))).toBe(false);
    const rollback = (await api.getSectorMapById({ id: old.id })).normalizedJson;
    expect(await publish(rollback, 3)).toMatchObject({
      success: false,
      message: expect.stringContaining("Forest boar"),
    });
    const replacement = { ...bare, anchors: [...bare.anchors, { ...sign, x: 9 }] };
    const updated = await recordQueries(() => publish(replacement, 3));
    expect(updated.result.success).toBe(true);
    expect(updated.statements.some((s) => s.includes("HuntingSession"))).toBe(false);
    await db.update(huntingHabitat).set({ content: { ...content, enabled: false } });
    await db.insert(huntingSession).values({
      id: "hunt",
      userId: "player",
      habitatId: "forest",
      contractId: contract.id,
      sector: bare.sector,
      content: { ...content, fieldHunt: true },
      startedAt: new Date(),
    });
    const blocked = await recordQueries(() => publish(bare, 4));
    expect(blocked.result).toMatchObject({
      success: false,
      message: expect.stringContaining("active hunt"),
    });
    const lookups = blocked.statements.filter((s) => s.includes("HuntingSession"));
    expect(lookups).toHaveLength(1);
    expect(lookups[0]).toContain("limit 1");
    expect(lookups[0]).toContain("habitatId");
    expect(lookups[0]).toContain("contractId");
    expect(lookups[0]).toContain("sector");
    expect(await api.listSectorMaps({ sector: bare.sector })).toHaveLength(4);
    await db.update(huntingSession).set({ content });
    expect((await publish(bare, 4)).success).toBe(true);
  });

  it("protects new and live native ranges without blocking edits to an already missing trail", async () => {
    const db = await getTestDatabase();
    const api = callerForDatabase(worldMapRouter, "editor", db);
    const { contract } = huntingRange();
    const sector = contract.sectors[0]!;
    const content = {
      ...huntingHabitatContent(),
      sectors: [sector],
      contracts: [contract],
    };
    const range = makeMap(16, 16, undefined, { sector });
    const small = makeMap(3, 3, undefined, { sector });
    const publish = (next: typeof small, latestVersion: number) =>
      api.saveSectorMap({
        map: { ...next, formatVersion: SECTOR_MAP_VERSION },
        latestVersion,
        publish: true,
      });
    await db
      .insert(huntingHabitat)
      .values({ id: "forest", content, updatedAt: new Date() });
    expect(await publish(small, 0)).toMatchObject({
      success: false,
      message: expect.stringContaining("Rust Ferret"),
    });
    await db.delete(huntingHabitat);
    expect((await publish(small, 0)).success).toBe(true);
    await db
      .insert(huntingHabitat)
      .values({ id: "forest", content, updatedAt: new Date() });
    expect((await publish({ ...small, name: "Old forest" }, 1)).success).toBe(true);
    expect((await publish(range, 2)).success).toBe(true);
    expect((await publish(small, 3)).success).toBe(false);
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
