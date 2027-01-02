import { expect, it } from "bun:test";
import type mysql from "mysql2/promise";
import { readMigration, withMigrationSandbox } from "../setup/migrations";
import { describeWithDatabase } from "../setup/testDatabase";

describeWithDatabase("Live quest dialogue migration", () => {
  it("preserves ordered choices, rewards and the original media across reruns", async () => {
    const sql = await readMigration("0240_dusty_mole_man.sql");
    const cleanup = sql.slice(sql.indexOf("UPDATE `GameAsset` SET `type` = 'STATIC'"));
    await withMigrationSandbox(
      { snapshot: "0239", baseline: ["GameAsset", "Quest"] },
      async ({ query }) => {
        const first = {
          id: "start",
          task: "dialog",
          nextObjectiveId: [{ text: "Follow", nextObjectiveId: "arrival" }],
        };
        const second = { id: "arrival", task: "win_quest" };
        const resident = { name: "Guide", npcPortrait: "guide.webp" };
        const dialogue = (actor: typeof resident & { showNpcPortrait?: true }) => ({
          meeting: {
            reader: { resident: actor },
            speakers: [
              { reader: { resident: actor } },
              { reader: { resident: { name: "Guest" } } },
            ],
          },
        });
        const reward = { reward_money: 5 };
        await query(`INSERT INTO GameAsset (id, name, type, image, url, hidden)
          VALUES ('portrait','Guide','SCENE_CHARACTER','guide.webp','guide.webp',0),
                 ('hall','Hall','SCENE_BACKGROUND','hall.webp','hall.webp',0),
                 ('icon','Icon','STATIC','icon.webp','icon.webp',0)`);
        await query(
          `INSERT INTO Quest (id, name, questType, content)
          VALUES ('a','Gate','mission',?),('b','Hall','mission',?)`,
          [
            JSON.stringify({
              reward,
              postDialogue: dialogue({ ...resident, showNpcPortrait: true }),
              objectives: [{ ...first, sceneCharacters: ["portrait"] }, second],
            }),
            JSON.stringify({ objectives: [], sceneBackground: "hall" }),
          ],
        );
        await query(cleanup);
        await query(cleanup);
        const [quests] = await query<mysql.RowDataPacket[]>(
          "SELECT content FROM Quest ORDER BY id",
        );
        expect(quests.map((row) => row.content)).toEqual([
          { reward, postDialogue: dialogue(resident), objectives: [first, second] },
          { objectives: [] },
        ]);
        const [assets] = await query<mysql.RowDataPacket[]>(
          "SELECT type, hidden, image FROM GameAsset ORDER BY id",
        );
        expect(
          assets.map(({ type, hidden, image }) => ({ type, hidden, image })),
        ).toEqual([
          { type: "STATIC", hidden: 1, image: "hall.webp" },
          { type: "STATIC", hidden: 0, image: "icon.webp" },
          { type: "STATIC", hidden: 1, image: "guide.webp" },
        ]);
      },
    );
  });
});
