import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { quest } from "@/drizzle/schema";
import { readMigration } from "../setup/migrations";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
  runRawSql,
} from "../setup/testDatabase";

const CHAPTER = "khBAD-GDRwvU2q9_UjQ4H";
const migration = await readMigration("0217_free_marvel_apes.sql");
const chapterInsert = (await readMigration("0210_aspiring_felicia_hardy.sql"))
  .split(/;\n/)
  .find((entry) => entry.includes(`VALUES ('${CHAPTER}'`))!
  .replace(/^\s*--.*$/gm, "");
const readChapter = async () => {
  const row = await (await getTestDatabase()).query.quest.findFirst({
    where: eq(quest.id, CHAPTER),
  });
  if (!row) throw new Error("Chapter 10 is missing");
  return row;
};

describeWithDatabase("element discovery instructions", () => {
  beforeEach(async () => {
    await resetTables(quest);
    await runRawSql(chapterInsert);
  });

  it("repairs the seeded objective without changing its task, rewards or other content", async () => {
    const before = await readChapter();
    await runRawSql(migration);
    const after = await readChapter();
    const objective = after.content.objectives.find((entry) => entry.id === "c2")!;
    expect(objective.description).toContain("awakens automatically");
    expect(objective.description).toContain("finish your Genin exam first");
    expect(objective.description).not.toContain("Black Market");
    const expected = structuredClone(before);
    expected.content.objectives.find((entry) => entry.id === "c2")!.description =
      objective.description;
    // The stored revision follows the rewritten content.
    expect(after).toEqual({ ...expected, revision: expect.any(String) });
    await runRawSql(migration);
    expect(await readChapter()).toEqual(after);
  });

  it("finds the objective by id after reordering and preserves staff-edited instructions", async () => {
    const database = await getTestDatabase();
    const before = await readChapter();
    before.content.objectives.reverse();
    await database
      .update(quest)
      .set({ content: before.content })
      .where(eq(quest.id, CHAPTER));
    await runRawSql(migration);
    const reordered = await readChapter();
    expect(
      reordered.content.objectives.find((entry) => entry.id === "c2")?.description,
    ).toContain("awakens automatically");
    reordered.content.objectives.find((entry) => entry.id === "c2")!.description =
      "Check your element after graduation.";
    await database
      .update(quest)
      .set({ content: reordered.content })
      .where(eq(quest.id, CHAPTER));
    await runRawSql(migration);
    expect(await readChapter()).toEqual({ ...reordered, revision: expect.any(String) });
  });
});
