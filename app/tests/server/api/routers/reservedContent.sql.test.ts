import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  BLACKSTEEL_CHAPTERS,
  BLACKSTEEL_DEBRIEF_QUEST_ID,
  IMG_AVATAR_DEFAULT,
  TUTORIAL_ITEM_ID,
  TUTORIAL_JUTSU_ID,
} from "@/drizzle/constants";
import {
  actionLog,
  bloodline,
  gameAsset,
  item,
  jutsu,
  quest,
  questHistory,
  userData,
  userItem,
  userJutsu,
} from "@/drizzle/schema";
import { sharedNpcPortraits } from "@/libs/characterSprites/sharedNpcPortraits";
import { Pusher } from "@/libs/pusher";
import { RESERVED_CONTENT_IDS } from "@/libs/reservedContent";
import * as socials from "@/libs/socials";
import { deleteGameAssetForRollback } from "@/queries/contentReview";
import { gameAssetRouter } from "@/server/api/routers/asset";
import { bloodlineRouter } from "@/server/api/routers/bloodline";
import { itemRouter } from "@/server/api/routers/item";
import { jutsuRouter } from "@/server/api/routers/jutsu";
import { profileRouter } from "@/server/api/routers/profile";
import { questsRouter } from "@/server/api/routers/quests";
import type { DrizzleClient } from "@/server/db";
import { chunkArray } from "@/utils/array";
import { QuestValidator, SimpleObjective } from "@/validators/objectives";
import {
  insertItems,
  insertJutsus,
  insertQuests,
  insertUserItems,
  insertUsers,
} from "../../../setup/factories";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const staffId = "reserved-content-staff";

/** Real reads stay available, while any cleanup, logging or transaction fails the test. */
const forbidWrites = (database: DrizzleClient): DrizzleClient =>
  new Proxy(database, {
    get(target, property, receiver) {
      if (
        ["insert", "update", "delete", "transaction", "execute"].includes(
          String(property),
        )
      )
        throw new Error(`Reserved deletion attempted a write: ${String(property)}`);
      return Reflect.get(target, property, receiver);
    },
  });

describeWithDatabase("reserved content deletion guards", () => {
  beforeEach(async () => {
    await resetTables(
      actionLog,
      userItem,
      userJutsu,
      item,
      jutsu,
      quest,
      bloodline,
      gameAsset,
      userData,
    );
    await insertUsers([
      { userId: staffId, role: "CONTENT-ADMIN", username: "ReservedStaff" },
      ...RESERVED_CONTENT_IDS.ai.map((userId, index) => ({
        userId,
        username: `ReservedAi${index}`,
        isAi: true,
      })),
    ]);
    await insertItems(RESERVED_CONTENT_IDS.item.map((id) => ({ id })));
    await insertJutsus(RESERVED_CONTENT_IDS.jutsu.map((id) => ({ id })));
    await insertQuests(RESERVED_CONTENT_IDS.quest.map((id) => ({ id })));
    await insertUserItems([{ userId: staffId, itemId: TUTORIAL_ITEM_ID }]);
    const database = await getTestDatabase();
    await database.insert(userJutsu).values({
      id: "reserved-owned-jutsu",
      userId: staffId,
      jutsuId: TUTORIAL_JUTSU_ID,
    });
    await database.insert(bloodline).values(
      RESERVED_CONTENT_IDS.bloodline.map((id, index) => ({
        id,
        name: `Reserved Bloodline ${index}`,
        rank: "D" as const,
        image: IMG_AVATAR_DEFAULT,
        description: "Reserved",
        effects: [],
      })),
    );
    await database.insert(gameAsset).values(
      [...new Set(RESERVED_CONTENT_IDS.asset)].map((id, index) => ({
        id,
        name: `Reserved Asset ${index}`,
        image: IMG_AVATAR_DEFAULT,
        url: IMG_AVATAR_DEFAULT,
        type: "SFX" as const,
        folder: "",
      })),
    );
  });

  it("rejects every reserved definition before logging or removing dependent data", async () => {
    const database = forbidWrites(await getTestDatabase());
    const callers = {
      asset: callerForDatabase(gameAssetRouter, staffId, database),
      bloodline: callerForDatabase(bloodlineRouter, staffId, database),
      item: callerForDatabase(itemRouter, staffId, database),
      jutsu: callerForDatabase(jutsuRouter, staffId, database),
      quest: callerForDatabase(questsRouter, staffId, database),
      ai: callerForDatabase(profileRouter, staffId, database),
    };
    for (const type of [
      "asset",
      "bloodline",
      "item",
      "jutsu",
      "quest",
      "ai",
    ] as const) {
      // Each guard is read-only. Bound concurrent lookups across the character catalog.
      for (const ids of chunkArray([...new Set(RESERVED_CONTENT_IDS[type])], 8)) {
        const responses = await Promise.all(
          ids.map((id) => callers[type].delete({ id })),
        );
        for (const response of responses)
          expect(response).toEqual({
            success: false,
            message: expect.stringContaining("reserved content"),
          });
      }
    }
  });

  it("rejects database aliases of reserved IDs", async () => {
    const database = forbidWrites(await getTestDatabase());
    const caller = callerForDatabase(gameAssetRouter, staffId, database);
    for (const id of ["BODY", "bódy"]) {
      expect(await caller.delete({ id })).toMatchObject({ success: false });
    }
    expect(
      await callerForDatabase(itemRouter, staffId, database).delete({
        id: `${TUTORIAL_ITEM_ID.toUpperCase()} `,
      }),
    ).toMatchObject({ success: false, message: expect.stringContaining("reserved") });
  });

  it("keeps a shared NPC's model and identifying item even without an equipment link", async () => {
    const database = await getTestDatabase();
    const [{ profile, itemId }] = sharedNpcPortraits;
    await database
      .update(gameAsset)
      .set({ type: "CHARACTER" })
      .where(eq(gameAsset.id, profile));
    const copy = `${profile}-copy`;
    await database.insert(gameAsset).values({
      id: copy,
      name: "Unused model copy",
      image: IMG_AVATAR_DEFAULT,
      url: IMG_AVATAR_DEFAULT,
      type: "CHARACTER",
    });

    const guarded = forbidWrites(database);
    const reserved = {
      success: false,
      message: expect.stringContaining("reserved content"),
    };
    expect(
      await callerForDatabase(gameAssetRouter, staffId, guarded).delete({
        id: profile,
      }),
    ).toEqual(reserved);
    expect(
      await callerForDatabase(itemRouter, staffId, guarded).delete({
        id: itemId,
        force: true,
      }),
    ).toEqual(reserved);
    expect(
      await callerForDatabase(gameAssetRouter, staffId, database).delete({ id: copy }),
    ).toMatchObject({ success: true });
  });

  it("allows ordinary staff-created definitions to be deleted", async () => {
    const database = await getTestDatabase();
    await database.insert(gameAsset).values({
      id: "ordinary-sound",
      name: "Ordinary sound",
      image: IMG_AVATAR_DEFAULT,
      url: IMG_AVATAR_DEFAULT,
      folder: "",
      type: "SFX",
    });
    expect(
      await (await callerFor(gameAssetRouter, staffId)).delete({
        id: "ordinary-sound",
      }),
    ).toMatchObject({ success: true });
    expect(
      await database.query.gameAsset.findFirst({
        where: (table, { eq }) => eq(table.id, "ordinary-sound"),
      }),
    ).toBeUndefined();
  });

  it("retains reserved assets when a content-review rollback removes an import batch", async () => {
    const database = await getTestDatabase();
    const ordinary = {
      id: "rollback-import",
      name: "Rollback import",
      image: IMG_AVATAR_DEFAULT,
      url: IMG_AVATAR_DEFAULT,
      type: "SFX" as const,
    };
    await database.insert(gameAsset).values(ordinary);
    const assets = await database.select().from(gameAsset);
    await deleteGameAssetForRollback(database, assets);
    const remaining = await database.select({ id: gameAsset.id }).from(gameAsset);
    expect(remaining.map(({ id }) => id).sort()).toEqual(
      [...new Set(RESERVED_CONTENT_IDS.asset)].sort(),
    );
  });
});

describeWithDatabase("reserved quest placement guards", () => {
  const editorId = "reserved-quest-editor";
  const prerequisiteId = BLACKSTEEL_CHAPTERS.find(
    (entry) => entry.chapter === 16,
  )!.questId;
  const baseQuestData = () =>
    QuestValidator.parse({
      name: "Chapter 16 Debrief",
      description: "Report back after Deployment",
      successDescription: "Debrief complete",
      questType: "story",
      hidden: false,
      prerequisiteQuestId: prerequisiteId,
      consecutiveObjectives: false,
      tierLevel: null,
      startsAt: null,
      endsAt: null,
      content: {
        objectives: [
          SimpleObjective.parse({ id: "report", task: "stats_trained", value: 1 }),
        ],
        reward: {},
        sceneCharacters: ["character"],
      },
    });

  beforeEach(async () => {
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    vi.spyOn(socials, "callDiscordContent").mockResolvedValue(undefined);
    await resetTables(actionLog, questHistory, quest, userData);
    await insertUsers([
      { userId: editorId, role: "CONTENT", username: "ReservedEditor" },
      { userId: staffId, role: "CONTENT-ADMIN", username: "ReservedStaff" },
    ]);
    await insertQuests([{ id: BLACKSTEEL_DEBRIEF_QUEST_ID, ...baseQuestData() }]);
  });

  afterEach(() => vi.restoreAllMocks());

  it("rejects placement changes by content editors before writing to the database", async () => {
    const database = forbidWrites(await getTestDatabase());
    const editorCaller = callerForDatabase(questsRouter, editorId, database);
    const data = baseQuestData();

    for (const change of [
      { questType: "mission" as const },
      { hidden: true },
      { prerequisiteQuestId: "other-quest" },
      { prerequisiteQuestId: null },
      { prerequisiteQuestId: "" },
    ]) {
      expect(
        await editorCaller.update({
          id: BLACKSTEEL_DEBRIEF_QUEST_ID,
          data: { ...data, ...change },
        }),
        JSON.stringify(change),
      ).toEqual({
        success: false,
        message: expect.stringContaining("reserved quest"),
      });
    }
  });

  it("allows content editors to edit non-placement fields with unchanged or omitted prerequisite", async () => {
    const database = await getTestDatabase();
    const editorCaller = callerForDatabase(questsRouter, editorId, database);
    const data = baseQuestData();

    expect(
      await editorCaller.update({
        id: BLACKSTEEL_DEBRIEF_QUEST_ID,
        data: { ...data, description: "Updated debrief copy" },
      }),
    ).toMatchObject({ success: true });

    const { prerequisiteQuestId: _, ...withoutPrerequisite } = data;
    expect(
      await editorCaller.update({
        id: BLACKSTEEL_DEBRIEF_QUEST_ID,
        data: {
          ...withoutPrerequisite,
          description: "Debrief copy without prerequisite",
        },
      }),
    ).toMatchObject({ success: true });

    const saved = await database.query.quest.findFirst({
      where: eq(quest.id, BLACKSTEEL_DEBRIEF_QUEST_ID),
    });
    expect(saved).toMatchObject({
      description: "Debrief copy without prerequisite",
      questType: "story",
      hidden: false,
      prerequisiteQuestId: prerequisiteId,
    });
  });

  it("allows content admins to override reserved quest placement", async () => {
    const database = await getTestDatabase();
    const adminCaller = callerForDatabase(questsRouter, staffId, database);

    expect(
      await adminCaller.update({
        id: BLACKSTEEL_DEBRIEF_QUEST_ID,
        data: {
          ...baseQuestData(),
          questType: "mission",
          hidden: true,
          prerequisiteQuestId: null,
        },
      }),
    ).toMatchObject({ success: true });

    const saved = await database.query.quest.findFirst({
      where: eq(quest.id, BLACKSTEEL_DEBRIEF_QUEST_ID),
    });
    expect(saved).toMatchObject({
      questType: "mission",
      hidden: true,
      prerequisiteQuestId: null,
    });
  });
});
