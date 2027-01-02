import { beforeEach, expect, it } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { eq } from "drizzle-orm";
import { SECTOR_MAP_VERSION } from "@/drizzle/constants";
import {
  actionLog,
  quest,
  sectorMap,
  userData,
  village,
  villageStructure,
} from "@/drizzle/schema";
import { unpackSectorMap } from "@/libs/sector-map/packing";
import { worldMapRouter } from "@/server/api/routers/worldMap";
import { invalidatePublishedMapCache } from "@/server/utils/sectorMap";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import { DefeatOpponents } from "@/validators/objectives";
import { insertQuests, insertUsers } from "../../../setup/factories";
import { huntingMap } from "../../../setup/hunting";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("versioned village layouts", () => {
  beforeEach(async () => {
    await resetTables(actionLog, quest, villageStructure, village, sectorMap, userData);
    invalidatePublishedMapCache();
    await insertUsers([
      { userId: "move-cache-staff", role: "CONTENT", villageId: "move-cache-village" },
    ]);
    const db = await getTestDatabase();
    await db.insert(village).values({
      id: "move-cache-village",
      name: "Settlement",
      kageId: "move-cache-staff",
      type: "OUTLAW",
      sector: 0,
    });
    await db.insert(villageStructure).values({
      id: "move-cache-structure",
      villageId: "move-cache-village",
      name: "Hall",
      route: "/hall",
      hasPage: 1,
      image: "",
      longitude: 0,
      latitude: 0,
    });
    const map = huntingMap();
    const tiles = [
      { ...map.tiles[0]!, x: 0, y: 0 },
      { ...map.tiles[0]!, x: 1, y: 0 },
    ];
    await db.insert(sectorMap).values({
      id: "move-cache-map",
      sector: 0,
      name: "Map",
      width: 2,
      height: 1,
      status: "PUBLISHED",
      normalizedJson: { ...map, sector: 0, width: 2, height: 1, tiles },
    });
  });

  const buildings = [{ id: "move-cache-structure", x: 1, y: 0, rotation: 90 }];
  const editor = async () => {
    const db = await getTestDatabase();
    const api = callerForDatabase(worldMapRouter, "move-cache-staff", db);
    const read = async (id: string) =>
      ({
        ...(await api.getSectorMapById({ id })).normalizedJson,
        formatVersion: SECTOR_MAP_VERSION,
      }) as const;
    const map = { ...(await read("move-cache-map")), buildings };
    return { api, read, map, db };
  };

  it.each(["errand", "mission"] as const)(
    "allows draft work but protects a published %s's resident during a map edit",
    async (questType) => {
      const { api, map } = await editor();
      const conversation = { line: "Welcome", questions: [] };
      await insertQuests([
        {
          name: "Harvest",
          questType,
          requiredVillage: "move-cache-village",
          hidden: false,
          content: {
            encounter: {
              briefing: conversation,
              handIn: { ...conversation, objectiveId: "a", label: "Return" },
              steps: [
                {
                  ...conversation,
                  objectiveId: "a",
                  anchor: "garden",
                  label: "Visit",
                  action: "Pick",
                  seconds: 3,
                  followUp: "",
                },
              ],
            },
          },
        },
      ]);
      expect((await api.encounterPosts()).routes).toContainEqual({
        name: "Harvest",
        requiredVillage: "move-cache-village",
        anchors: ["garden"],
      });
      const result = await api.saveSectorMap({ map, latestVersion: 1, publish: true });
      expect(result).toMatchObject({
        success: false,
        message: "Harvest: Missing quest post “garden”.",
      });
      expect(
        (await api.saveSectorMap({ map, latestVersion: 1, publish: false })).success,
      ).toBe(true);
    },
  );

  it("guards a patrol post on every candidate map, including wilderness sectors", async () => {
    const { api, map } = await editor();
    const conversation = { line: "Report", questions: [] };
    await insertQuests([
      {
        name: "Patrol",
        questType: "mission",
        requiredVillage: "move-cache-village",
        hidden: false,
        content: {
          objectives: [
            DefeatOpponents.parse({
              id: "fight",
              task: "defeat_opponents",
              sectorType: "from_list",
              sectorList: ["3", "4"],
              opponentAIs: [{ ids: ["patrol"], number: 1 }],
            }),
          ],
          encounter: {
            briefing: conversation,
            handIn: { ...conversation, objectiveId: "home", label: "Report" },
            steps: [
              {
                ...conversation,
                objectiveId: "fight",
                anchor: "ford",
                label: "Reach the ford",
                action: "Fight",
                seconds: 0,
                followUp: "",
              },
            ],
          },
        },
      },
    ]);
    const publish = (sector: number) =>
      api.saveSectorMap({
        map: { ...map, buildings: [], sector },
        latestVersion: 0,
        publish: true,
      });
    for (const sector of [3, 4])
      expect(await publish(sector)).toMatchObject({
        success: false,
        message: "Patrol: The field post “ford” needs a resident.",
      });
    expect((await publish(5)).success).toBe(true);
    expect((await api.encounterPosts({ sectors: [3, 4, 5] })).fields).toEqual([
      { sector: 5, anchors: [] },
    ]);
  });

  it("returns only the committed structure identity and new coordinates", async () => {
    const { db, api, map } = await editor();
    const result = await api.saveSectorMap({ map, latestVersion: 1, publish: true });
    if (!result.success) throw new Error(result.message);
    expect(result).toMatchObject({
      success: true,
      userDelta: {
        village: {
          id: "move-cache-village",
          structures: {
            update: [{ id: "move-cache-structure", longitude: 1, latitude: 0 }],
          },
        },
      },
    });
    const saved = await db.query.villageStructure.findFirst({
      where: eq(villageStructure.id, "move-cache-structure"),
    });
    expect(saved).toMatchObject(result.userDelta!.village!.structures!.update[0]!);
    const cache = new QueryClient();
    const key = ["profile", "structure-update"];
    const unchanged = { id: "other-structure", longitude: 9, latitude: 9 };
    cache.setQueryData(key, {
      userData: {
        userId: "move-cache-staff",
        villageId: "move-cache-village",
        village: {
          id: "move-cache-village",
          structures: [
            { id: "move-cache-structure", name: "Hall", longitude: 0, latitude: 0 },
            unchanged,
          ],
        },
      },
    });
    await updateUserCache(cache, key, result, {
      revision: prepareUserUpdate(cache, key),
    });
    expect(
      cache.getQueryData<{ userData: { village: { structures: unknown[] } } }>(key)
        ?.userData.village.structures,
    ).toEqual([
      { id: "move-cache-structure", name: "Hall", longitude: 1, latitude: 0 },
      unchanged,
    ]);
    cache.clear();
  });

  it("leaves the actor profile untouched when moving another village's structure", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ villageId: null })
      .where(eq(userData.userId, "move-cache-staff"));
    const { api, map } = await editor();
    const result = await api.saveSectorMap({ map, latestVersion: 1, publish: true });
    expect(result).toMatchObject({ success: true, userPatch: {}, userDelta: {} });
    expect(
      await db.query.villageStructure.findFirst({
        where: eq(villageStructure.id, "move-cache-structure"),
      }),
    ).toMatchObject({ longitude: 1, latitude: 0 });
  });
  it("saves complete drafts without moving entrances, then publishes and restores the original village", async () => {
    const { db, api, read, map } = await editor();
    const entrance = () => db.query.villageStructure.findFirst();
    const draft = await api.saveSectorMap({ map, latestVersion: 1, publish: false });
    if (!draft.success) throw new Error(draft.message);
    expect(await entrance()).toMatchObject({ longitude: 0, latitude: 0 });
    const saved = await read(draft.id);
    expect(saved.buildings).toEqual(buildings);
    const published = await api.saveSectorMap({
      map: saved,
      latestVersion: 2,
      publish: true,
    });
    if (!published.success) throw new Error(published.message);
    expect(await entrance()).toMatchObject({ longitude: 1, latitude: 0 });
    const original = await read("move-cache-map");
    expect(original.buildings).toEqual([{ id: "move-cache-structure", x: 0, y: 0 }]);
    expect(
      (await api.saveSectorMap({ map: original, latestVersion: 3, publish: true }))
        .success,
    ).toBe(true);
    expect(await entrance()).toMatchObject({ longitude: 0, latitude: 0 });
    expect((await read(published.id)).buildings).toEqual(buildings);
  });

  it("publishes every entrance and rotation in a village swap to the travel window", async () => {
    const { api, db, map } = await editor();
    const services = Array.from({ length: 16 }, (_, i) => ({
      id: `service-${i}`,
      villageId: "move-cache-village",
      name: `House ${i}`,
      image: "",
      hasPage: 1,
      longitude: i + 1,
      latitude: 0,
    }));
    await db.insert(villageStructure).values(services);
    const layout = [
      { id: "move-cache-structure", x: 16, y: 0, rotation: 0 },
      ...services.map((s, i) => ({ id: s.id, x: i, y: 0, rotation: (i + 1) * 15 })),
    ];
    const save = (x: number) =>
      api.saveSectorMap({
        map: {
          ...map,
          width: 17,
          tiles: layout.map((_, x) => ({ ...map.tiles[0]!, x })),
          buildings: layout.map((b, i) => (i === 0 ? { ...b, x } : b)),
        },
        latestVersion: 1,
        publish: true,
      });
    expect((await save(1)).success).toBe(false);
    const saved = await save(16);
    if (!saved.success) throw new Error(saved.message);
    expect(saved.userDelta.village?.structures.update).toHaveLength(layout.length);
    const window = await api.getPackedSectorWindow({ sector: 0 });
    const live = window.sectors.find((e) => e.sector === 0);
    if (!live) throw new Error("Missing published village");
    expect(unpackSectorMap(live.map).buildings).toEqual(layout);
    for (const b of layout) {
      expect(live.structures.find((s) => s.id === b.id)).toMatchObject({
        longitude: b.x,
        latitude: b.y,
      });
    }
    expect(await db.query.actionLog.findMany()).toHaveLength(layout.length);
  });

  it("rejects foreign, missing and out-of-bounds buildings without consuming a version", async () => {
    const { api, map } = await editor();
    for (const bad of [
      [],
      [{ id: "other", x: 0, y: 0 }],
      [{ id: "move-cache-structure", x: 2, y: 0 }],
    ]) {
      expect(
        (
          await api.saveSectorMap({
            map: { ...map, buildings: bad },
            latestVersion: 1,
            publish: true,
          })
        ).success,
      ).toBe(false);
    }
    expect(await api.listSectorMaps({ sector: 0 })).toHaveLength(1);
  });
});
