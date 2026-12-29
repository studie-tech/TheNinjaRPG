import { afterEach, describe, expect, it, vi } from "bun:test";
import { questsRouter } from "@/routers/quests";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import { resetServerModuleStubs, stubProfile } from "../../../../setup/serverModules";

const makeCaller = (role: string) => {
  const findMany = vi.fn().mockResolvedValue([
    { id: "history-1", userId: "target", quest: { id: "quest-1" } },
    { id: "history-2", userId: "target", quest: null },
  ]);
  stubProfile("fetchUser", (async () => ({ userId: "viewer", role })) as never);
  const caller = questsRouter.createCaller({
    drizzle: { query: { questHistory: { findMany } } },
    userId: "viewer",
  } as never);
  return { caller, findMany };
};

describe("quests.getUserQuests", () => {
  afterEach(resetServerModuleStubs);

  it("returns nothing, without reading history, for a caller who cannot edit quests", async () => {
    const { caller, findMany } = makeCaller("USER");

    await expect(caller.getUserQuests({ userId: "target" })).resolves.toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("returns the target's quest history to a quest editor", async () => {
    const { caller, findMany } = makeCaller("CONTENT-ADMIN");

    const quests = await caller.getUserQuests({ userId: "target" });

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(quests.map((q) => q.id)).toEqual(["history-1"]);
  });
});

describe("quests.get", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(["USER", "CONTENT", "CONTENT-ADMIN"])(
    "keeps snapped coordinates out of starter definitions only for authorized edits (%s)",
    async (role) => {
      stubRateLimitTransport({ unexpectedRequestMessage: "Unexpected request" });
      const id = "lesson";
      const post = { id: "instructor", sector: 1, longitude: 2, latitude: 3 };
      const caller = questsRouter.createCaller({
        userId: "viewer",
        drizzle: {
          query: {
            quest: {
              findFirst: async () => ({
                id,
                questType: "starter",
                hidden: false,
                content: { objectives: [{ id: post.id, task: "dialog" }] },
              }),
            },
            userData: {
              findFirst: async () => ({ role, questData: [{ id, goals: [post] }] }),
            },
          },
        },
      } as never);
      const played = await caller.get({ id });
      expect(played?.content.objectives[0]).toMatchObject(post);
      const edited = await caller.get({ id, forEditing: true });
      const objective = edited?.content.objectives[0];
      expect(objective).toMatchObject({ id: post.id, task: "dialog" });
      if (role === "CONTENT-ADMIN") {
        expect(objective?.sector).toBeUndefined();
        expect(objective?.longitude).toBeUndefined();
        expect(objective?.latitude).toBeUndefined();
      } else {
        expect(objective).toMatchObject(post);
      }
    },
  );
});
