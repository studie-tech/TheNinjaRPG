import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { quest, questHistory, sectorMap } from "@/drizzle/schema";
import { MoveToObjective } from "@/validators/objectives";
import { QuestReward } from "@/validators/rewardPackages";
import { insertQuestHistory, insertQuests } from "../setup/factories";
import { readMigration } from "../setup/migrations";
import {
  describeWithDatabase,
  getTestDatabase,
  queryRawSql,
  resetTables,
  runRawSql,
} from "../setup/testDatabase";

const horizon = "EU8bqLdzXrtBi0A6jYweg";
const gate = "An3HqyV6lhWaGeVCkwp8_";
const steps = ["0hXsXLaSTiIv4E-Ys1JUh", "nNxvaVjDYFyRsj_rSYebW"];
const statements = (await readMigration("0240_dusty_mole_man.sql"))
  .split(/;\n/)
  .filter(
    (sql) =>
      sql.includes("SELECT 'QuestPosts301v5'") ||
      sql.includes("JOIN `SectorMap` AS published") ||
      sql.includes(`WHERE \`id\` = '${gate}' AND \`revision\``),
  )
  .join(";\n");

const readGate = async () =>
  (await getTestDatabase()).query.quest.findFirst({
    where: eq(quest.id, gate),
  });
const maps = async () =>
  (await getTestDatabase()).query.sectorMap.findMany({
    orderBy: sectorMap.version,
  });

describeWithDatabase("World quest publication", () => {
  let migration: string;
  beforeEach(async () => {
    await resetTables(questHistory, quest, sectorMap);
    await insertQuests([
      {
        id: gate,
        questType: "errand",
        consecutiveObjectives: true,
        content: {
          objectives: steps.map((id, i) =>
            MoveToObjective.parse({
              id,
              task: "move_to_location",
              sectorType: "user_village",
              locationType: "specific",
              nextObjectiveId: steps[i + 1],
            }),
          ),
          reward: QuestReward.parse({ reward_money: 123 }),
        },
      },
    ]);
    await runRawSql(`INSERT INTO SectorMap
      (id, sector, name, width, height, status, version, sourceHash, normalizedJson)
      VALUES ('${horizon}',301,'Horizon',26,26,'PUBLISHED',4,
      '1a2b12d88a0278c9e87e805c5c247ac00b9782338d891705506cafe715364637',
      '{"anchors":[{"key":"spawn.default","x":1,"y":1}],"tiles":[{"x":1,"y":1}]}')`);
    // Bind the production guards to the compact fixtures before simulating staff edits.
    const [row] = await queryRawSql<{ digest: string; revision: string }>(
      "SELECT SHA2(normalizedJson, 256) digest, revision FROM SectorMap CROSS JOIN Quest",
    );
    if (!row) throw new Error("Missing source revisions");
    migration = statements
      .replace(
        "58d6d856d2a36fed6007b91d6ab5d341a6bb2a86156ab027eee9520777888bee",
        row.digest,
      )
      .replace(
        "865215cdf369372348c5ee1dc9c22b81e8d2499e2c9072b08c682739b35f95b9",
        row.revision,
      );
  });

  it("keeps the active attempt and its rewards while publishing the gate once", async () => {
    const before = await readGate();
    await insertQuestHistory([
      { questId: gate, questType: "errand", questVersion: before?.updatedAt },
    ]);
    await runRawSql(migration);
    await runRawSql(migration);
    const revisions = await maps();
    expect(revisions.map((m) => m.status)).toEqual(["ARCHIVED", "PUBLISHED"]);
    expect(revisions[1]?.normalizedJson.tiles).toEqual(
      revisions[0]?.normalizedJson.tiles,
    );
    const posts = revisions[1]?.normalizedJson.anchors ?? [];
    expect(posts.filter((a) => a.key === "gatewright")).toHaveLength(1);
    expect(posts.some((a) => a.key === "spawn.default")).toBe(true);
    expect(posts.some((a) => a.key === "east.blossoms")).toBe(false);
    const updated = await readGate();
    expect(updated?.content.encounter?.steps[0]?.anchor).toBe("gatewright");
    expect(updated?.content.objectives.map((o) => o.id)).toEqual(steps);
    expect(updated?.content.reward).toEqual(before?.content.reward);
    expect(updated?.updatedAt).toEqual(before?.updatedAt);
    expect(updated?.revision).not.toBe(before?.revision);
    const history = await (await getTestDatabase()).query.questHistory.findFirst();
    expect(history?.questVersion).toEqual(updated?.updatedAt);
  });

  it("preserves a staff edit to the mission", async () => {
    await runRawSql("UPDATE Quest SET description='Edited'");
    const edited = await readGate();
    await runRawSql(migration);
    expect(await readGate()).toEqual(edited);
  });

  it.each([
    "UPDATE SectorMap SET normalizedJson=JSON_SET(normalizedJson,'$.name','Edited')",
    "INSERT INTO SectorMap (id,sector,name,width,height,status,version,normalizedJson) SELECT 'draft',sector,name,width,height,'DRAFT',5,normalizedJson FROM SectorMap",
  ])("holds the route when a map has changed (%#)", async (edit) => {
    await runRawSql(edit);
    const before = await maps();
    await runRawSql(migration);
    expect(await maps()).toEqual(before);
    expect((await readGate())?.content.encounter).toBeUndefined();
  });
});
