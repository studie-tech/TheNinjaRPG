import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { quest } from "@/drizzle/schema";
import { getActiveObjective } from "@/libs/objectives";
import { getNewTrackers } from "@/libs/quest";
import { readMigration } from "../setup/migrations";
import { trackerGoal, trackerQuest, trackerUser } from "../setup/quest";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
  runRawSql,
} from "../setup/testDatabase";

const CHAPTER = "fBl8FVD4ZRDsFiNk4kSC6";
const migration = await readMigration("0238_loud_photon.sql");
const chapterInserts = (await readMigration("0210_aspiring_felicia_hardy.sql"))
  .split(/;\n/)
  .filter((entry) => entry.includes("INSERT INTO `Quest`"))
  .map((entry) => entry.replace(/^\s*--.*$/gm, ""));
const readQuests = async () =>
  (await getTestDatabase()).query.quest.findMany({ orderBy: quest.id });
const readChapter = async () => {
  const row = (await readQuests()).find((entry) => entry.id === CHAPTER);
  if (!row) throw new Error("Chapter 8 is missing");
  return row;
};
type Chapter = Awaited<ReturnType<typeof readChapter>>;
const objectiveOf = (row: Chapter, id: string) => {
  const objective = row.content.objectives.find((entry) => entry.id === id);
  if (!objective) throw new Error(`Objective ${id} is missing`);
  return objective;
};
const saveContent = async (row: Chapter) =>
  (await getTestDatabase())
    .update(quest)
    .set({ content: row.content, updatedAt: row.updatedAt })
    .where(eq(quest.id, CHAPTER));

/** A Genin in the middle of the chapter, as their next request evaluates it. */
const visitWithErrands = (
  row: Chapter,
  errands: number,
  goals: { id: string; done?: boolean; value?: number; next?: string }[],
) => {
  const definition = trackerQuest(row.id, row.content.objectives, row.questType, {
    name: row.name,
    consecutiveObjectives: row.consecutiveObjectives,
    content: structuredClone(row.content),
  });
  const result = getNewTrackers(
    trackerUser(
      [definition],
      [
        {
          id: row.id,
          startAt: "2026-12-20T10:00:00.000Z",
          goals: goals.map(({ next, ...goal }) => ({
            done: false,
            value: 0,
            collected: false,
            ...goal,
            ...(next ? { selectedNextObjectiveId: next } : {}),
          })),
        },
      ],
      { rank: "GENIN", level: 5, errands, missionsD: 0 },
    ),
    [{ task: "any" }],
  );
  const tracker = result.trackers.find((entry) => entry.id === row.id);
  if (!tracker) throw new Error("Chapter 8 has no tracker");
  return { result, active: getActiveObjective(row, tracker)?.id };
};
const TOLD = [
  { id: "d0", done: true, next: "d1" },
  { id: "d1", done: true, next: "c1" },
];

describeWithDatabase("Chapter 8's errand", () => {
  beforeEach(async () => {
    await resetTables(quest);
    for (const statement of chapterInserts) await runRawSql(statement);
  });

  it("asks for one errand and changes nothing else", async () => {
    const before = await readQuests();
    await runRawSql(migration);
    const after = await readQuests();
    const chapter = await readChapter();
    expect(objectiveOf(chapter, "c1")).toMatchObject({
      task: "errands_total",
      value: 1,
      description:
        "At your village's Mission Hall, take an errand from the Errand tile. It marks the spots on your map to go to; when they are done, claim it.",
    });
    expect(objectiveOf(chapter, "d1").description).toEndWith(
      "Ledgers pass through errand-runners' hands, so run an <b>errand</b> at the Mission Hall and notice things.",
    );
    expect(objectiveOf(chapter, "d2").description).toStartWith(
      "Your errand slip came back countersigned, and one ledger page you carried",
    );

    const expected = structuredClone(before);
    const target = expected.find((entry) => entry.id === CHAPTER)!;
    for (const id of ["d1", "c1", "d2"])
      objectiveOf(target, id).description = objectiveOf(chapter, id).description;
    Object.assign(objectiveOf(target, "c1"), { value: 1 });
    // The version an attempt was started on stays, and the stored revision follows the content.
    target.revision = chapter.revision;
    expect(after).toEqual(expected);
    expect(chapter.updatedAt.getTime()).toBe(
      before.find((entry) => entry.id === CHAPTER)!.updatedAt.getTime(),
    );
    expect(chapter.revision).not.toBe(
      before.find((entry) => entry.id === CHAPTER)!.revision,
    );

    await runRawSql(migration);
    expect(await readQuests()).toEqual(after);
  });

  it("finds the objectives by id and keeps what staff have changed", async () => {
    const row = await readChapter();
    row.content.objectives.reverse();
    await saveContent(row);
    await runRawSql(migration);
    const reordered = await readChapter();
    expect(objectiveOf(reordered, "c1")).toMatchObject({ value: 1 });
    expect(reordered.content.objectives.map((entry) => entry.id)).toEqual(
      row.content.objectives.map((entry) => entry.id),
    );

    objectiveOf(reordered, "c1").description = "Run one errand.";
    objectiveOf(reordered, "d1").description = "Off to the Mission Hall.";
    objectiveOf(reordered, "d2").description = "Well done.";
    await saveContent(reordered);
    const edited = await readChapter();
    await runRawSql(migration);
    expect(await readChapter()).toEqual(edited);
  });

  it("keeps the plural dialogue when staff have set a two-errand target", async () => {
    const row = await readChapter();
    Object.assign(objectiveOf(row, "c1"), {
      value: 2,
      description: "Run two errands.",
    });
    await saveContent(row);
    const edited = await readChapter();
    await runRawSql(migration);
    expect(await readChapter()).toEqual(edited);
  });

  it("completes the task for attempts with one or two errands done, and keeps the rest", async () => {
    const before = await readChapter();
    await runRawSql(migration);
    const after = await readChapter();
    for (const errands of [1, 2]) {
      const goals = [...TOLD, { id: "c1", value: errands }];
      expect(visitWithErrands(before, errands, goals).active).toBe("c1");
      const { result, active } = visitWithErrands(after, errands, goals);
      expect(trackerGoal(result, CHAPTER, "c1")).toMatchObject({
        done: true,
        value: errands,
      });
      for (const id of ["d0", "d1"])
        expect(trackerGoal(result, CHAPTER, id)?.done).toBe(true);
      expect(active).toBe("d2");
    }
    // No errand yet: the task stays open.
    expect(visitWithErrands(after, 0, TOLD).active).toBe("c1");
    // Past the errands: the attempt stays where it was.
    const later = [
      ...TOLD,
      { id: "c1", done: true, value: 3, next: "d2" },
      { id: "d2", done: true, next: "c2" },
    ];
    expect(visitWithErrands(after, 3, later).active).toBe("c2");
  });
});
