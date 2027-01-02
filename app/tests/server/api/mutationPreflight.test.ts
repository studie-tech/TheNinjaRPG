import { afterEach, describe, expect, it, vi } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ISOLATED_PYRAMID_MESSAGE,
  isPyramidRestrictedProcedure,
  SELF_GUARDED_PYRAMID_PROCEDURES,
} from "@/libs/questRun";
import {
  MUTATION_RATE_LIMIT_MESSAGE,
  QUERY_RATE_LIMIT_MESSAGE,
} from "@/libs/rateLimitMessages";
import { combatRouter } from "@/server/api/routers/combat";
import { gatheringRouter } from "@/server/api/routers/gathering";
import { homeRouter } from "@/server/api/routers/home";
import { fetchUserItems } from "@/server/api/routers/item";
import { miscRouter } from "@/server/api/routers/misc";
import { fetchUpdatedUser } from "@/server/api/routers/profile";
import { questsRouter } from "@/server/api/routers/quests";
import { trainRouter } from "@/server/api/routers/train";
import { travelRouter } from "@/server/api/routers/travel";
import { createTRPCRouter } from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import { deferred } from "../../setup/deferred";
import { resetServerModuleStubs } from "../../setup/serverModules";
import { callerForDatabase } from "../../setup/testDatabase";

const source = (path: string) =>
  readFileSync(join(import.meta.dirname, "../../../src", path), "utf8");
/** Scope architecture assertions to one protected procedure's source. */
const procedureSource = (router: string, name: string) => {
  const file = source(`server/api/routers/${router}.ts`);
  const start = file.indexOf(`\n  ${name}: protectedProcedure`);
  expect(start).toBeGreaterThan(-1);
  const body = file.slice(start + 1);
  const end = body.search(/\n {2}\w+: protectedProcedure/);
  return end === -1 ? body : body.slice(0, end);
};
let identity = 0;
const caller = <Context, Caller>(
  router: { createCaller: (context: Context) => Caller },
  db: object,
) => callerForDatabase(router, `preflight-${++identity}`, db as DrizzleClient);

afterEach(() => {
  vi.restoreAllMocks();
  resetServerModuleStubs();
});

describe("self-guarded Pyramid mutations", () => {
  it("requires every middleware exemption to guard before side effects", () => {
    for (const path of SELF_GUARDED_PYRAMID_PROCEDURES) {
      expect(isPyramidRestrictedProcedure(path)).toBe(false);
      const [router, name] = path.split(".") as [string, string];
      const body = procedureSource(router, name);
      if (path === "travel.moveInSector") {
        const openingBatch = body.slice(
          body.indexOf("await Promise.all(["),
          body.indexOf("])", body.indexOf("await Promise.all([")),
        );
        expect(openingBatch).toContain("fetchIsolatedPyramid(ctx.drizzle, userId)");
        expect(body).toContain(
          "if (isolated) return errorResponse(ISOLATED_PYRAMID_MESSAGE)",
        );
        expect(body.indexOf("if (isolated)")).toBeLessThan(
          body.indexOf("hasEnergyQueue("),
        );
      } else if (path === "travel.shareFooting") {
        expect(body).toContain("findFootingOwner(ctx.drizzle, ctx.userId, input)");
        expect(body).toContain("user.hasIsolatedPyramid");
        expect(body).toContain("errorResponse(ISOLATED_PYRAMID_MESSAGE)");
        expect(body.indexOf("errorResponse(ISOLATED_PYRAMID_MESSAGE)")).toBeLessThan(
          body.indexOf("after("),
        );
      } else {
        expect(body).toContain("rejectIsolatedPyramid: true");
        expect(body).toContain("if (isPyramidIsolated)");
        expect(body).toContain("errorResponse(ISOLATED_PYRAMID_MESSAGE)");
      }
    }
    const profile = source("server/api/routers/profile.ts");
    expect(
      profile.indexOf(
        "progressionRead?.hasIsolatedPyramid || getIsolatedPyramid(fetchedUser)",
      ),
    ).toBeLessThan(profile.indexOf("await settleDueTimedQueues("));
    const combat = procedureSource("combat", "performAction");
    expect(combat).toContain(".use(deferredRatelimitMiddleware)");
    expect(combat).toContain("ctx.waitForRateLimit()");
    expect(combat.indexOf("ctx.waitForRateLimit()")).toBeLessThan(
      combat.indexOf("advanceEncounterWave("),
    );
    expect(procedureSource("quests", "checkLocationQuest")).toContain(
      "canRecoverStaleMergeClaims: async () =>",
    );
  });

  it("rejects travel before refreshing queued jobs or writing the position", async () => {
    const write = vi.fn(() => {
      throw new Error("Unexpected write");
    });
    const db = {
      query: {
        questHistory: { findFirst: async () => ({ id: "hidden-run" }) },
        userData: { findFirst: async () => ({ queue: [{ kind: "TRAINING" }] }) },
        sector: { findMany: async () => [] },
      },
      update: write,
    };
    const api = caller(travelRouter, db);
    const response = await api.moveInSector({
      curLongitude: 0,
      curLatitude: 0,
      longitude: 1,
      latitude: 0,
      sector: 0,
      level: 50,
      avatar: "https://example.com/avatar.png",
      avatarLight: "https://example.com/avatar.png",
      username: "hero",
    });
    expect(response).toEqual({ success: false, message: ISOLATED_PYRAMID_MESSAGE });
    expect(write).not.toHaveBeenCalled();
  });

  it.each(["toggleSleep", "checkLocationQuest", "interactAtPost", "work"] as const)(
    "rejects %s from the loaded history before profile settlement",
    async (procedure) => {
      const write = vi.fn(() => {
        throw new Error("Unexpected profile write");
      });
      // All catalogue/settings/war queries are reads; the profile snapshot contains an
      // isolated run with a hidden definition and no client tracker to reveal it.
      const emptyRows = () => {
        const rows = Promise.resolve([]);
        return Object.assign(rows, {
          from: () => rows,
          where: () => rows,
          leftJoin: () => rows,
          orderBy: () => rows,
          innerJoin: () => rows,
          limit: () => rows,
        });
      };
      const snapshot = {
        userQuests: [
          { isolated: true, completed: 0, endAt: null, quest: { hidden: true } },
        ],
        queue: [{ kind: "TRAINING", position: 0 }],
        questData: [],
        votes: null,
      };
      const history = vi.fn(async () => undefined);
      const db = {
        select: emptyRows,
        query: {
          questHistory: { findFirst: history },
          sectorMap: { findMany: async () => [] },
          userData: { findFirst: async () => snapshot },
          bloodline: { findMany: async () => [] },
          bloodlineRolls: { findMany: async () => [] },
          war: { findMany: async () => [] },
          mpvpBattleQueue: { findMany: async () => [] },
          quest: { findMany: async () => [] },
          userItem: {
            findMany: async () => [
              { quantity: -1, updatedAt: new Date(0), item: null, imbuements: [] },
            ],
          },
        },
        insert: write,
        update: write,
        delete: write,
      };
      const api = caller(
        createTRPCRouter({
          home: homeRouter,
          quests: questsRouter,
          gathering: gatheringRouter,
        }),
        db,
      );
      const actions = {
        toggleSleep: () => api.home.toggleSleep(),
        checkLocationQuest: () => api.quests.checkLocationQuest(),
        interactAtPost: () =>
          api.quests.interactAtPost({
            questId: "quest",
            objectiveId: "post",
            action: "start",
          }),
        work: () =>
          api.gathering.work({
            questId: "quest",
            sector: 724,
            x: 4,
            y: 3,
            generation: 0,
            revision: 1,
            mapId: "mine",
            action: "start",
          }),
      };
      const result = await actions[procedure]();
      expect(result).toMatchObject({
        success: false,
        message: ISOLATED_PYRAMID_MESSAGE,
      });
      // Gathering reads its own quest attempt. No separate isolation lookup is needed.
      expect(history).toHaveBeenCalledTimes(procedure === "work" ? 1 : 0);
      if (procedure === "checkLocationQuest")
        expect(result).toMatchObject({ itemsChanged: false });
      expect(write).not.toHaveBeenCalled();
      const refreshed = await fetchUpdatedUser({
        client: db as unknown as DrizzleClient,
        userId: "isolated",
        rejectIsolatedPyramid: true,
      });
      expect(refreshed.isPyramidIsolated).toBe(true);
      expect(refreshed.user).toBeUndefined();
      expect(refreshed.craftingItemsChanged).toBe(false);
    },
  );

  it("rejects training from persisted history that the snapshot does not show", async () => {
    const write = vi.fn(() => {
      throw new Error("Unexpected profile write");
    });
    const emptyRows = () => {
      const rows = Promise.resolve([]);
      return Object.assign(rows, {
        from: () => rows,
        where: () => rows,
        leftJoin: () => rows,
        innerJoin: () => rows,
        limit: () => rows,
      });
    };
    // The run's history row exists, but no loaded entry reveals it.
    const snapshot = {
      hasIsolatedPyramid: true,
      userQuests: [],
      queue: [{ kind: "TRAINING", position: 0 }],
      questData: [],
      votes: null,
    };
    const db = {
      select: emptyRows,
      query: {
        userData: { findFirst: async () => snapshot },
        bloodline: { findMany: async () => [] },
        bloodlineRolls: { findMany: async () => [] },
        war: { findMany: async () => [] },
        mpvpBattleQueue: { findMany: async () => [] },
        quest: { findMany: async () => [] },
      },
      insert: write,
      update: write,
      delete: write,
    };
    const result = await caller(trainRouter, db).startTraining({
      stat: "offence",
      energy: 10,
    });
    expect(result).toMatchObject({ success: false, message: ISOLATED_PYRAMID_MESSAGE });
    expect(write).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "repairs stale inventory only after authorization (allowed: %s)",
    async (allowed) => {
      const authorization = deferred<boolean>();
      const inventoryStarted = deferred<void>();
      const staleItem = {
        quantity: -1,
        updatedAt: new Date(0),
        item: { id: "stale-item", revision: "stale-revision" },
        imbuements: [],
      };
      // The inventory read selects item revisions; definitions come from one item read.
      const definitions = Promise.resolve([
        { definition: { id: "stale-item", hidden: false }, revision: "stale-revision" },
      ]);
      const read = vi.fn(async (): Promise<(typeof staleItem)[]> => {
        inventoryStarted.resolve();
        return [
          read.mock.calls.length === 1 ? staleItem : { ...staleItem, quantity: 1 },
        ];
      });
      const write = vi.fn(async () => ({ rowsAffected: 1 }));
      const recovered = vi.fn(() => {
        expect(read).toHaveBeenCalledTimes(2);
      });
      const db = {
        query: { userItem: { findMany: read } },
        select: () => ({ from: () => ({ where: () => definitions }) }),
        update: () => ({ set: () => ({ where: write }) }),
        delete: () => ({ where: write }),
      };
      const result = fetchUserItems(db as unknown as DrizzleClient, "stale-owner", {
        canRecoverStaleMergeClaims: () => authorization.promise,
        onStaleMergeClaimRecovery: recovered,
      });
      await inventoryStarted.promise;
      expect(write).not.toHaveBeenCalled();
      expect(recovered).not.toHaveBeenCalled();
      authorization.resolve(allowed);
      expect(await result).toHaveLength(allowed ? 1 : 0);
      expect(write).toHaveBeenCalledTimes(allowed ? 2 : 0);
      expect(read).toHaveBeenCalledTimes(allowed ? 2 : 1);
      expect(recovered).toHaveBeenCalledTimes(allowed ? 1 : 0);
    },
  );
});

describe("mutation and query rate limits", () => {
  const unexpectedDatabaseAccess = () =>
    vi.fn(() => {
      throw new Error("Unexpected rate-limit database access");
    });
  const mockLimiter = (answer: () => Promise<number[] | { error: string }>) => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      if (typeof init?.body === "string" && init.body.includes("combat-completion:"))
        return Response.json({ error: "ERR receipt unavailable in rate-limit tests" });
      if (typeof init?.body !== "string" || !init.body.includes("trpc-ratelimit"))
        throw new Error("Unexpected HTTP request");
      const commands = JSON.parse(init.body) as unknown[][];
      const response = async (command: unknown[]) => {
        if (String(command[0]).toLowerCase() === "set")
          throw new Error("Unexpected rate-limit fine claim");
        if (command[0] !== "evalsha" && command[0] !== "eval") return { result: 1 };
        const result = await answer();
        return Array.isArray(result) ? { result } : result;
      };
      return Response.json(
        Array.isArray(commands[0])
          ? await Promise.all(commands.map(response))
          : await response(commands),
      );
    });
  };

  // The isolation middleware matches the fully qualified procedure path.
  const router = createTRPCRouter({ travel: travelRouter });
  const footing = { sector: 612, col: 5, row: 6, x: 0, z: 0 };
  it("rejects rate-limited footing before reading the player or their history", async () => {
    mockLimiter(async () => [-1, 60]);
    const unexpected = unexpectedDatabaseAccess();
    const api = caller(router, {
      query: {
        questHistory: { findFirst: unexpected },
        userData: { findFirst: unexpected },
      },
    });
    await expect(api.travel.shareFooting(footing)).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
    expect(unexpected).not.toHaveBeenCalled();
  });

  it("checks footing isolation in the owner's read before publishing", async () => {
    mockLimiter(async () => [59, 60]);
    const read = vi.fn(async () => ({ hasIsolatedPyramid: "1", ownsCell: 1 }));
    const history = unexpectedDatabaseAccess();
    const api = caller(router, {
      query: { userData: { findFirst: read }, questHistory: { findFirst: history } },
    });
    expect(await api.travel.shareFooting(footing)).toEqual({
      success: false,
      message: ISOLATED_PYRAMID_MESSAGE,
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(history).not.toHaveBeenCalled();
  });

  it("starts the first battle read while Redis is pending and awaits both", async () => {
    const limiter = deferred<number[]>();
    const limiterStarted = deferred<void>();
    const battleStarted = deferred<void>();
    mockLimiter(() => {
      limiterStarted.resolve();
      return limiter.promise;
    });
    const read = vi.fn(async () => {
      battleStarted.resolve();
      return undefined;
    });
    let finished = false;
    const result = caller(combatRouter, { query: { battle: { findFirst: read } } })
      .performAction({ battleId: "missing" })
      .then((value) => {
        finished = true;
        return value;
      });
    await Promise.all([limiterStarted.promise, battleStarted.promise]);
    expect(finished).toBe(false);
    limiter.resolve([59, 60]);
    expect(await result).toEqual({ updateClient: true });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("rejects a battle action without reading balances, writing infractions or charging fines", async () => {
    mockLimiter(async () => [-1, 60]);
    const unexpected = unexpectedDatabaseAccess();
    const read = vi.fn(async () => ({}));
    // Any processing of this sentinel would throw; rate limiting must finish first.
    const api = caller(combatRouter, {
      query: { battle: { findFirst: read }, userData: { findFirst: unexpected } },
      update: unexpected,
      insert: unexpected,
      transaction: unexpected,
    });
    await expect(api.performAction({ battleId: "battle" })).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
      message: MUTATION_RATE_LIMIT_MESSAGE,
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(unexpected).not.toHaveBeenCalled();
  });

  it("observes a limiter failure even if the first battle read rejects", async () => {
    mockLimiter(async () => ({ error: "ERR limiter unavailable" }));
    const api = caller(combatRouter, {
      query: {
        battle: {
          findFirst: async () => {
            throw new Error("battle read failed");
          },
        },
      },
    });
    await expect(api.performAction({ battleId: "battle" })).rejects.toThrow(
      "limiter unavailable",
    );
  });

  it("keeps limiter rejection ahead of input validation without a battle read", async () => {
    mockLimiter(async () => [-1, 60]);
    const read = vi.fn(async () => undefined);
    const unexpected = unexpectedDatabaseAccess();
    const api = caller(combatRouter, {
      query: { battle: { findFirst: read }, userData: { findFirst: unexpected } },
      update: unexpected,
      insert: unexpected,
      transaction: unexpected,
    });
    await expect(api.performAction({ battleId: 42 } as never)).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
    expect(read).not.toHaveBeenCalled();
    expect(unexpected).not.toHaveBeenCalled();
  });

  it("limits a query without a money penalty", async () => {
    mockLimiter(async () => [-1, 60]);
    const unexpected = unexpectedDatabaseAccess();
    const api = caller(miscRouter, {
      query: { userData: { findFirst: unexpected } },
      update: unexpected,
      insert: unexpected,
      transaction: unexpected,
    });
    await expect(api.getCaptcha()).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
      message: QUERY_RATE_LIMIT_MESSAGE,
    });
    expect(unexpected).not.toHaveBeenCalled();
  });

  it("rejects repeated mutations without database access or penalties", async () => {
    mockLimiter(async () => [-1, 60]);
    const unexpected = unexpectedDatabaseAccess();
    const api = caller(miscRouter, {
      query: { userData: { findFirst: unexpected } },
      update: unexpected,
      insert: unexpected,
      transaction: unexpected,
    });
    for (let attempt = 0; attempt < 3; attempt++) {
      await expect(api.refreshCaptcha()).rejects.toMatchObject({
        code: "TOO_MANY_REQUESTS",
        message: MUTATION_RATE_LIMIT_MESSAGE,
      });
    }
    expect(unexpected).not.toHaveBeenCalled();
  });
});
