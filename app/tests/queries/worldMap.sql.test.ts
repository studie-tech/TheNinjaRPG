import { afterEach, expect, it } from "bun:test";
import { sectorMap as mapRow, village } from "@/drizzle/schema";
import { dutyOfficer } from "@/libs/quest/villageOfficer";
import { listPyramidContacts } from "@/queries/worldMap";
import { sectorMap } from "../setup/sectorMap";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

describeWithDatabase("Battle Pyramid directions", () => {
  afterEach(async () => {
    await resetTables(village, mapRow);
  });
  it("only lists the resident of a published village map without exposing their story", async () => {
    await resetTables(village, mapRow);
    const db = await getTestDatabase();
    await db
      .insert(village)
      .values({ id: "home", sector: 5, name: "Valley", kageId: "kage" });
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
    const map = (sector: number) =>
      sectorMap(8, 8, undefined, {
        sector,
        anchors: [{ key: "watch", x: 4, y: 3, post }],
      });
    const base = {
      name: "Valley map",
      width: 8,
      height: 8,
      sector: 5,
      normalizedJson: map(5),
    };
    await db.insert(mapRow).values([
      { ...base, id: "active", status: "PUBLISHED", version: 1 },
      { ...base, id: "draft", status: "DRAFT", version: 2 },
      {
        ...base,
        id: "wild",
        status: "PUBLISHED",
        version: 1,
        sector: 15,
        normalizedJson: map(15),
      },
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
