import { beforeEach, expect, it } from "bun:test";
import { REPORT_CONTEXT_WINDOW } from "@/drizzle/constants";
import { conversation, conversationComment, userData } from "@/drizzle/schema";
import { getAdditionalContext } from "@/libs/moderator";
import { insertUsers } from "../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

describeWithDatabase("conversation moderation context", () => {
  const timestamp = new Date("2026-01-02T12:00:00Z");
  beforeEach(async () => {
    await resetTables(conversationComment, conversation, userData);
    const db = await getTestDatabase();
    await insertUsers([
      { userId: "player", username: "Player" },
      { userId: "backing-account", username: "SecretIdentity" },
    ]);
    await db.insert(conversation).values([
      { id: "tavern", title: "Global" },
      { id: "private", title: "Private", isPublic: false },
    ]);
    await db.insert(conversationComment).values([
      ...["tavern", "private"].flatMap((conversationId) => [
        {
          id: `${conversationId}-message`,
          conversationId,
          userId: "player",
          authorId: "player",
          content: "Player-written context",
          createdAt: new Date(timestamp.getTime() - 60_000),
        },
        ...Array.from({ length: REPORT_CONTEXT_WINDOW + 1 }, (_, index) => ({
          id: `${conversationId}-notice-${index}`,
          conversationId,
          userId: "backing-account",
          authorId: "backing-account",
          content: "Automatic match announcement",
          createdAt: new Date(timestamp.getTime() - index - 1),
          challengeMatch:
            index % 3 === 0
              ? ({
                  type: "BATTLE",
                  battleType: "COMBAT",
                  challengerName: "Mercenary",
                  opponentName: "Rival",
                  matchId: "battle",
                } as const)
              : ({
                  type: index % 3 === 1 ? "SPAR" : "KESSEN",
                  opponentName: "Rival",
                  matchId: "match",
                } as const),
        })),
      ]),
      {
        id: "excluded",
        conversationId: "tavern",
        userId: "player",
        authorId: "player",
        content: "Target message",
        createdAt: new Date(timestamp.getTime() - 1),
      },
      {
        id: "later",
        conversationId: "tavern",
        userId: "player",
        authorId: "player",
        content: "After the target",
        createdAt: timestamp,
      },
    ]);
  });

  it.each(["comment", "privateMessage", "conversation_comment"])(
    "fills %s context with player messages, excluding match notices before the window limit",
    async (system) => {
      const db = await getTestDatabase();
      for (const conversationId of ["tavern", "private"]) {
        const context = await getAdditionalContext(
          db,
          system,
          timestamp,
          conversationId,
          "excluded",
        );
        expect(context).toHaveLength(1);
        expect(context[0]).toMatchObject({
          userId: "player",
          authorId: "player",
          username: "Player",
          content: "Player-written context",
        });
        expect(JSON.stringify(context)).not.toContain("SecretIdentity");
      }
    },
  );
  it("includes subsequent clarifications only through the observation cutoff, excluding staff-only notes", async () => {
    const db = await getTestDatabase();
    const observedAt = new Date(+timestamp + 5000);
    await db.insert(conversationComment).values([
      {
        id: "clarification",
        conversationId: "private",
        userId: "player",
        authorId: "player",
        content: "Clarifying reply",
        createdAt: new Date(+timestamp + 1000),
      },
      {
        id: "future",
        conversationId: "private",
        userId: "player",
        authorId: "player",
        content: "Future reply",
        createdAt: new Date(+observedAt + 1),
      },
      {
        id: "staff-note",
        conversationId: "private",
        userId: "player",
        authorId: "player",
        content: "Private staff note",
        createdAt: new Date(+timestamp + 2000),
        isStaffOnly: true,
      },
    ]);
    const result = await getAdditionalContext(
      db,
      "conversation_comment",
      timestamp,
      "private",
      "excluded",
      observedAt,
    );
    expect(result.map((row) => row.content).sort()).toEqual([
      "Clarifying reply",
      "Player-written context",
    ]);
    expect(result.find((row) => row.content === "Clarifying reply")?.id).toBe(
      "clarification",
    );
  });
});
