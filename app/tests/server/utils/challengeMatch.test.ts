import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import * as Sentry from "@sentry/nextjs";
import * as nextServer from "next/server";
import type { BattleType } from "@/drizzle/constants";
import { conversationChannel } from "@/libs/conversationEvents";
import { Pusher } from "@/libs/pusher";
import * as comments from "@/queries/comments";
import type { DrizzleClient } from "@/server/db";
import {
  announceChallengeMatch,
  announcePvpBattle,
} from "@/server/utils/challengeMatch";
import { afterTasks } from "../../setup/after";
import { makeBattleUser } from "../../setup/combat";

const mocks = {
  insert: vi.fn<typeof comments.insertConversationComment>(),
  destinations: vi.fn<typeof comments.listBattleAnnouncementConversations>(),
};
const client = {} as DrizzleClient;
const tasks: (() => unknown)[] = [];
const hero = () => makeBattleUser("hero", { username: "Hero", direction: "left" });
const rival = () => makeBattleUser("rival", { username: "Rival", direction: "right" });
const announce = (overrides: Partial<Parameters<typeof announcePvpBattle>[1]> = {}) =>
  afterTasks.run(tasks, () =>
    announcePvpBattle(client, {
      battleId: "live-battle",
      battleType: "COMBAT",
      users: [hero(), rival()],
      playerIds: ["hero", "rival"],
      ...overrides,
    }),
  );
const flush = async () => {
  for (const task of tasks.splice(0)) await task();
};

beforeEach(() => {
  tasks.length = 0;
  mocks.destinations
    .mockReset()
    .mockReturnValue(Promise.resolve([{ id: "global", title: "Global" }]) as never);
  mocks.insert
    .mockReset()
    .mockReturnValue(Promise.resolve({ rowsAffected: 1 }) as never);
  vi.spyOn(comments, "listBattleAnnouncementConversations").mockImplementation(
    mocks.destinations,
  );
  vi.spyOn(comments, "insertConversationComment").mockImplementation(mocks.insert);
  vi.spyOn(comments, "updateConversationForCreateConversationComment").mockReturnValue(
    Promise.resolve({ rowsAffected: 1 }) as never,
  );
  vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
  vi.spyOn(Sentry, "captureException").mockReturnValue("event");
});
afterEach(() => vi.restoreAllMocks());

it.each([
  "COMBAT",
  "RANKED_PVP",
  "CLAN_BATTLE",
  "TOURNAMENT",
  "KAGE_PVP",
  "TERRITORY_WAR",
  "CARAVAN",
] as BattleType[])(
  "announces an admitted %s to everyone after the response",
  async (battleType) => {
    announce({ battleType });
    expect(comments.listBattleAnnouncementConversations).not.toHaveBeenCalled();
    expect(comments.insertConversationComment).not.toHaveBeenCalled();
    await flush();
    expect(comments.insertConversationComment).toHaveBeenCalledTimes(1);
    expect(mocks.insert.mock.calls[0]?.slice(3)).toEqual([
      "hero",
      "hero",
      "global",
      {
        type: "BATTLE",
        matchId: "live-battle",
        battleType,
        challengerName: "Hero",
        opponentName: "Rival",
      },
    ]);
    expect(Pusher.prototype.trigger).toHaveBeenCalledWith(
      conversationChannel("global"),
      "event",
      {
        message: "new",
        commentId: expect.any(String),
      },
    );
  },
);

it("excludes PvE, summons and NPC-only opposition before any chat work", async () => {
  for (const users of [
    [hero(), makeBattleUser("npc", { isAi: true, direction: "right" })],
    [
      hero(),
      makeBattleUser("pet", {
        isSummon: true,
        controllerId: "hero",
        direction: "right",
      }),
    ],
    [
      hero(),
      makeBattleUser("ally", { direction: "left" }),
      makeBattleUser("npc", { isAi: true, direction: "right" }),
    ],
  ])
    announce({ users, playerIds: ["hero", "ally"] });
  await flush();
  expect(comments.listBattleAnnouncementConversations).not.toHaveBeenCalled();
  expect(comments.insertConversationComment).not.toHaveBeenCalled();
});

it.each(["SPARRING", "RANKED_SPARRING"] as BattleType[])(
  "keeps private %s private, including its source tavern",
  async (battleType) => {
    announce({
      battleType,
      spar: { spectatable: false, conversationId: "village", challengerId: "rival" },
    });
    await flush();
    expect(comments.listBattleAnnouncementConversations).not.toHaveBeenCalled();
    expect(comments.insertConversationComment).not.toHaveBeenCalled();
  },
);

it("posts a public spar once in Global and once where it was challenged", async () => {
  mocks.destinations.mockReturnValue(
    Promise.resolve([
      { id: "global", title: "Global" },
      { id: "village", title: "Akikaze" },
    ]) as never,
  );
  announce({
    battleType: "SPARRING",
    spar: { spectatable: true, conversationId: "village", challengerId: "rival" },
  });
  await flush();
  expect(mocks.insert.mock.calls.map((call) => call[5])).toEqual(["global", "village"]);
  expect(mocks.insert.mock.calls[0]?.[6]).toMatchObject({
    challengerName: "Rival",
    opponentName: "Hero",
  });
});

it("deduplicates Global when the challenge came from Global", async () => {
  announce({
    battleType: "RANKED_SPARRING",
    spar: { spectatable: true, conversationId: "global", challengerId: "hero" },
  });
  await flush();
  expect(comments.insertConversationComment).toHaveBeenCalledTimes(1);
});

it("announces public tournament spars and human-owned AI fights with battlefield names", async () => {
  announce({
    battleType: "SPARRING",
    tournament: true,
    users: [hero(), { ...rival(), username: "ANBU Member", isAi: true }],
  });
  await flush();
  expect(mocks.insert.mock.calls[0]?.[6]).toMatchObject({
    opponentName: "ANBU Member",
  });
});

it("keeps every visible team member and omits hidden reinforcements", async () => {
  announce({
    users: [
      hero(),
      rival(),
      makeBattleUser("ally", { username: "Ally", direction: "left" }),
      makeBattleUser("hidden", {
        username: "Secret",
        direction: "right",
        hidden: true,
      }),
    ],
    playerIds: ["hero", "rival", "ally", "hidden"],
  });
  await flush();
  expect(mocks.insert.mock.calls[0]?.[6]).toMatchObject({
    challengerName: "Hero, Ally",
    opponentName: "Rival",
  });
});

it("does not post when no enabled public destination exists", async () => {
  mocks.destinations.mockReturnValue(Promise.resolve([]) as never);
  announce();
  await flush();
  expect(comments.insertConversationComment).not.toHaveBeenCalled();
});

it("reports an announcement failure without rejecting the battle", async () => {
  const error = new Error("Chat unavailable");
  mocks.destinations.mockReturnValue(Promise.reject(error) as never);
  announce();
  await flush();
  expect(Sentry.captureException).toHaveBeenCalledWith(error, {
    tags: { source: "pvpBattleAnnouncement" },
  });
});

it("retains challenge-only announcements for Kessen", async () => {
  afterTasks.run(tasks, () =>
    announceChallengeMatch(client, {
      conversationId: "village",
      challengerId: "hero",
      match: { type: "KESSEN", matchId: "duel", opponentName: "Rival" },
    }),
  );
  await flush();
  expect(comments.listBattleAnnouncementConversations).not.toHaveBeenCalled();
  expect(mocks.insert.mock.calls[0]?.slice(3)).toEqual([
    "hero",
    "hero",
    "village",
    { type: "KESSEN", matchId: "duel", opponentName: "Rival" },
  ]);
});

it("keeps a committed battle successful when deferred work cannot be scheduled", () => {
  const error = new Error("Response work unavailable");
  vi.spyOn(nextServer, "after").mockImplementation(() => {
    throw error;
  });
  expect(() => announce()).not.toThrow();
  expect(Sentry.captureException).toHaveBeenCalledWith(error, {
    tags: { source: "pvpBattleAnnouncement" },
  });
  expect(comments.insertConversationComment).not.toHaveBeenCalled();
});
