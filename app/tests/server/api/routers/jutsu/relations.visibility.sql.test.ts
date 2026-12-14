import { beforeEach, expect, it } from "bun:test";
import {
  bloodline,
  bloodrightOption,
  item,
  jutsu,
  jutsuReskin,
  quest,
  skillTree,
  skillTreeFolder,
  userData,
  userJutsu,
} from "@/drizzle/schema";
import { jutsuRouter } from "@/server/api/routers/jutsu";
import { InjectJutsusTag } from "@/validators/combat";
import { insertJutsus, insertUsers } from "../../../../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
  resolverOf,
} from "../../../../setup/testDatabase";

const targetId = "relations-target";
const publicIds = ["folderless", "public"];
const allIds = ["folder-hidden", "folderless", "hidden", "public"];

describeWithDatabase("skill visibility in jutsu relations", () => {
  beforeEach(async () => {
    // Every relation source is reset so another suite's content cannot enter the result.
    await resetTables(
      skillTree,
      skillTreeFolder,
      bloodrightOption,
      jutsuReskin,
      userJutsu,
      jutsu,
      bloodline,
      item,
      quest,
      userData,
    );
    await insertUsers([
      { userId: "player", username: "RelationPlayer", role: "USER" },
      { userId: "moderator", username: "RelationModerator", role: "MODERATOR" },
      { userId: "editor", username: "RelationEditor", role: "CONTENT" },
      { userId: "coder", username: "RelationCoder", role: "CODER" },
      { userId: "event", username: "RelationEvent", role: "EVENT" },
      {
        userId: "playing-editor",
        username: "RelationPlayingEditor",
        role: "CONTENT",
        playsAsPlayer: true,
      },
    ]);
    await insertJutsus([{ id: targetId, name: "Relation target" }]);
    const database = await getTestDatabase();
    await database.insert(skillTreeFolder).values([
      { id: "visible-folder", name: "Visible" },
      { id: "hidden-folder", name: "Hidden", hidden: true },
    ]);
    await database.insert(skillTree).values(
      [
        { id: "public", hidden: false, folderId: "visible-folder" },
        { id: "hidden", hidden: true, folderId: "visible-folder" },
        { id: "folder-hidden", hidden: false, folderId: "hidden-folder" },
        { id: "folderless", hidden: false, folderId: null },
      ].map((skill) => ({
        ...skill,
        name: skill.id,
        description: "Injects the related jutsu",
        image: "/skill.png",
        effects: [InjectJutsusTag.parse({ jutsuIds: [targetId] })],
      })),
    );
  });

  it.each([
    { userId: null, ids: publicIds },
    { userId: "player", ids: publicIds },
    { userId: "moderator", ids: publicIds },
    { userId: "playing-editor", ids: publicIds },
    { userId: "editor", ids: allIds },
    { userId: "coder", ids: allIds },
    { userId: "event", ids: allIds },
  ])("applies skill and folder visibility for $userId", async ({ userId, ids }) => {
    const result = await resolverOf(jutsuRouter.getJutsuRelations)({
      ctx: { drizzle: await getTestDatabase(), userId },
      input: { jutsuId: targetId },
    });
    expect(result.skillInjectors.map((skill) => skill.id).sort()).toEqual(ids);
    expect(result.skillInjectors.every((skill) => !("folder" in skill))).toBe(true);
  });
});
