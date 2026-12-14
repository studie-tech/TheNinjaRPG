import { beforeEach, expect, it } from "bun:test";
import {
  POLL_MAX_CUSTOM_OPTIONS,
  POLL_MAX_CUSTOM_OPTIONS_PER_USER,
} from "@/drizzle/constants";
import { actionLog, poll, pollOption, userData } from "@/drizzle/schema";
import { pollRouter } from "@/server/api/routers/poll";
import { insertUsers } from "../../../setup/factories";
import { beforeStatements } from "../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const POLL_ID = "poll";

describeWithDatabase("poll custom options", () => {
  beforeEach(async () => {
    await resetTables(actionLog, poll, pollOption, userData);
    await insertUsers([
      { userId: "staff", username: "Staff", rank: "JONIN", role: "CODING-ADMIN" },
      { userId: "player", username: "Player", rank: "GENIN" },
      { userId: "other", username: "Other", rank: "GENIN" },
      { userId: "banned", username: "Banned", rank: "GENIN", isBanned: true },
      { userId: "silenced", username: "Silenced", rank: "GENIN", isSilenced: true },
    ]);
    await (await getTestDatabase()).insert(poll).values({
      id: POLL_ID,
      title: "Next feature",
      description: "Suggest one",
      allowCustomOptions: true,
      createdByUserId: "staff",
    });
  });

  const addText = async (userId: string, text: string) =>
    (await callerFor(pollRouter, userId)).addOption({
      pollId: POLL_ID,
      type: "text",
      text,
    });

  const customOptions = async () =>
    (await getTestDatabase()).query.pollOption.findMany({
      where: (option, { eq }) => eq(option.pollId, POLL_ID),
    });

  it("refuses options from banned and silenced players", async () => {
    expect(await addText("banned", "Spam")).toEqual({
      success: false,
      message: "You are banned",
    });
    expect(await addText("silenced", "Spam")).toEqual({
      success: false,
      message: "You are silenced",
    });
    expect(await customOptions()).toHaveLength(0);
  });

  it("caps the options one player may suggest to a poll", async () => {
    for (let i = 0; i < POLL_MAX_CUSTOM_OPTIONS_PER_USER; i++) {
      expect((await addText("player", `Idea ${i}`)).success).toBe(true);
    }
    const refused = await addText("player", "One more");
    expect(refused.success).toBe(false);
    expect(await customOptions()).toHaveLength(POLL_MAX_CUSTOM_OPTIONS_PER_USER);
    expect((await addText("other", "Another idea")).success).toBe(true);
  });

  it("caps the options all players may suggest to a poll", async () => {
    const db = await getTestDatabase();
    await db.insert(pollOption).values(
      Array.from({ length: POLL_MAX_CUSTOM_OPTIONS }, (_, i) => ({
        id: `seed-${i}`,
        pollId: POLL_ID,
        text: `Seed ${i}`,
        createdByUserId: `seeder-${i}`,
        isCustomOption: true,
      })),
    );
    expect((await addText("player", "Late idea")).success).toBe(false);
    expect(await customOptions()).toHaveLength(POLL_MAX_CUSTOM_OPTIONS);
    // Staff options are not suggestions and stay outside the cap
    expect((await addText("staff", "Staff option")).success).toBe(true);
  });

  it("holds the player cap when requests from one player race", async () => {
    const db = await getTestDatabase();
    for (let i = 0; i < POLL_MAX_CUSTOM_OPTIONS_PER_USER - 1; i++) {
      expect((await addText("player", `Idea ${i}`)).success).toBe(true);
    }
    // A second request inserts after this one has read the counts but before it writes.
    const raced = beforeStatements(
      db,
      pollOption,
      [async () => expect((await addText("player", "Racer")).success).toBe(true)],
      { operations: ["insert"] },
    );
    const result = await callerForDatabase(pollRouter, "player", raced).addOption({
      pollId: POLL_ID,
      type: "text",
      text: "Loser",
    });
    expect(result).toEqual({
      success: false,
      message:
        "The poll changed or its suggestion limit was reached. Refresh and try again.",
    });
    expect(await customOptions()).toHaveLength(POLL_MAX_CUSTOM_OPTIONS_PER_USER);
  });

  it("names user options with the target's own username", async () => {
    const caller = await callerFor(pollRouter, "player");
    expect(
      await caller.addOption({
        pollId: POLL_ID,
        type: "user",
        userId: "missing",
        username: "Any text at all",
      }),
    ).toEqual({ success: false, message: "User not found" });
    expect(
      (
        await caller.addOption({
          pollId: POLL_ID,
          type: "user",
          userId: "other",
          username: "Any text at all",
        })
      ).success,
    ).toBe(true);
    const [option] = await customOptions();
    expect(option).toEqual(
      expect.objectContaining({
        text: "Other",
        optionType: "user",
        targetUserId: "other",
        isCustomOption: true,
      }),
    );
  });
});
