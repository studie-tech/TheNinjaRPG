import { afterEach, expect, it } from "bun:test";
import { sectorMap as mapRow, village } from "@/drizzle/schema";
import { dutyOfficer } from "@/libs/quest/villageOfficer";
import { listPyramidContacts } from "@/queries/worldMap";
import { publishedVillagePosts } from "@/server/utils/villageEncounters";
import { sectorMap } from "../setup/sectorMap";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

describeWithDatabase("Published map posts", () => {
  afterEach(async () => {
    await resetTables(village, mapRow);
  });
  it("uses only the latest publication per sector for quest checks and Pyramid directions", async () => {
    await resetTables(village, mapRow);
    const db = await getTestDatabase();
    await db.insert(village).values([
      { id: "home", sector: 5, name: "Valley", kageId: "kage" },
      { id: "unmapped", sector: 6, name: "Hill", kageId: "other" },
    ]);
    const dialogue = {
      line: "A lead.",
      label: "News",
      prompt: "Where?",
      answer: "The tower.",
    };
    const post = {
      side: 1,
      resident: { ...dutyOfficer, name: "Guide" },
      pyramid: { questId: "tower", briefing: dialogue, ending: dialogue },
    };
    const map = (sector: number, x = 4) =>
      sectorMap(8, 8, undefined, {
        sector,
        anchors: [{ key: "watch", x, y: 3, post }],
      });
    const base = {
      name: "Valley map",
      width: 8,
      height: 8,
      sector: 5,
      normalizedJson: map(5),
    };
    await db.insert(mapRow).values([
      {
        ...base,
        id: "old",
        status: "PUBLISHED",
        version: 1,
        normalizedJson: map(5, 1),
      },
      { ...base, id: "active", status: "PUBLISHED", version: 2 },
      { ...base, id: "draft", status: "DRAFT", version: 3, normalizedJson: map(5, 7) },
      {
        ...base,
        id: "wild",
        status: "PUBLISHED",
        version: 1,
        sector: 15,
        normalizedJson: map(15),
      },
    ]);
    const { villages, fields } = await publishedVillagePosts(db, [5, 15]);
    expect(villages.sort((a, b) => a.sector - b.sector)).toMatchObject([
      { id: "home", anchors: map(5).anchors },
      { id: "unmapped", anchors: [] },
    ]);
    expect(fields.sort((a, b) => a.sector - b.sector)).toEqual([
      { sector: 5, anchors: map(5).anchors },
      { sector: 15, anchors: map(15).anchors },
    ]);
    expect(await listPyramidContacts(db)).toEqual([
      {
        name: "Guide",
        questId: "tower",
        village: "Valley",
        sector: 5,
        longitude: 4,
        latitude: 3,
      },
    ]);
  });
});
