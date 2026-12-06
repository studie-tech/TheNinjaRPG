import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { eq } from "drizzle-orm";
import type { RouterOutputs } from "@/app/_trpc/client";
import type { UserPatch, UserUpdateOptions } from "@/deltas/profile";
import {
  battle,
  clan,
  dungeon,
  dungeonMember,
  dungeonRun,
  gameSetting,
  mpvpBattleQueue,
  mpvpBattleUser,
  quest,
  questHistory,
  userData,
  userRewards,
  userVote,
  village,
} from "@/drizzle/schema";
import { activeDungeonNotification } from "@/libs/dungeon";
import { Pusher } from "@/libs/pusher";
import { dungeonRouter } from "@/server/api/routers/dungeon";
import * as profileQueries from "@/server/api/routers/profile";
import { profileRouter } from "@/server/api/routers/profile";
import { shrineRouter } from "@/server/api/routers/shrine";
import { settleDungeonBattle } from "@/server/utils/dungeon";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import { SimpleObjective } from "@/validators/objectives";
import { ObjectiveReward } from "@/validators/rewards";
import {
  type UserDeltaResponse,
  userDeltaResponseSchema,
} from "@/validators/userCache";
import { makeCompleteBattle, makeUser } from "../../../setup/combat";
import { deferred } from "../../../setup/deferred";
import { dungeonBattleState, dungeonContent } from "../../../setup/dungeon";
import {
  insertClans,
  insertQuests,
  insertUsers,
  insertUserVotes,
} from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import { overrideQuery } from "../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../../setup/testDatabase";

type Profile = RouterOutputs["profile"]["getUser"];
type DungeonState = RouterOutputs["coop"]["dungeon"]["getState"];
const userId = "dungeon-cache-player";
/** Select the goal compared between cached and canonical dungeon progress. */
const goal = (profile: Profile, id: string) =>
  profile.userData?.questData?.find((entry) => entry.id === id)?.goals[0];
const clients: QueryClient[] = [];
const subscriptions: (() => void)[] = [];

type MutationSnapshot = { userRevision: number | undefined; availability: undefined };
type ClaimCallbacks = {
  onMutate: () => MutationSnapshot;
  onSuccess: (
    response: UserDeltaResponse,
    input: unknown,
    snapshot: MutationSnapshot,
  ) => Promise<void>;
};

const page = readFileSync(
  join(import.meta.dirname, "../../../../src/screens/dungeon/DungeonScreen.tsx"),
  "utf8",
);
const prepareSource = page.slice(
  page.indexOf("  const prepareUpdate ="),
  page.indexOf("  const state ="),
);
const refreshSource = page.slice(
  page.indexOf("  const refresh ="),
  page.indexOf("  const create ="),
);
const claimSource = page.slice(
  page.indexOf("  const claim ="),
  page.indexOf("  const runs ="),
);
// Exercise the page's shared refresh and actual claim callback with the production cache merger.
const transpiler = new (require("bun").Transpiler)({ loader: "tsx" }) as {
  transformSync(source: string): string;
};
const claimFactory = transpiler.transformSync(
  `function createCallbacks() { ${prepareSource} ${refreshSource} ${claimSource} return { ...claim, refresh }; }`,
);

/** Use the production merge against a warmed profile and count any fallback profile read. */
const cachedProfile = (
  initial: Profile,
  read: () => Promise<Profile>,
  priorState?: DungeonState,
) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const key = ["dungeon-cache-profile"];
  const refetch = vi.fn(read);
  client.setQueryDefaults(key, { queryFn: refetch });
  client.setQueryData(key, initial);
  const observer = new QueryObserver(client, {
    queryKey: key,
    queryFn: refetch,
    staleTime: Infinity,
  });
  subscriptions.push(observer.subscribe(() => {}));
  const actor = async () =>
    callerForDatabase(dungeonRouter, userId, await getTestDatabase());
  const refetchState = vi.fn(async () => {
    try {
      return { data: await (await actor()).getState(), isError: false };
    } catch (error) {
      return { data: priorState, isError: true, error };
    }
  });
  const refetchAvailable = vi.fn(async () => ({
    data: await (await actor()).getAvailable({ sector: initial.userData?.sector ?? 1 }),
  }));
  const showMutationToast = vi.fn();
  const setMessage = vi.fn();
  const setAbandonId = vi.fn();
  const callbacks = new Function(
    "prepareUserUpdate",
    "updateUser",
    "api",
    "state",
    "available",
    "setMessage",
    "setAbandonId",
    "showMutationToast",
    "setIsHistoryOpen",
    "activeDungeonNotification",
    "user",
    "actionFeedback",
    `${claimFactory}\nreturn createCallbacks();`,
  )(
    () => prepareUserUpdate(client, key),
    (patch: UserPatch | undefined, options: UserUpdateOptions) =>
      updateUserCache(client, key, patch, options),
    {
      coop: {
        dungeon: { claim: { useMutation: (options: ClaimCallbacks) => options } },
      },
    },
    { data: priorState, refetch: refetchState },
    {
      prepareAvailabilityUpdate: () => undefined,
      refreshAvailability: refetchAvailable,
    },
    setMessage,
    setAbandonId,
    showMutationToast,
    vi.fn(),
    activeDungeonNotification,
    initial.userData,
    { report: showMutationToast },
  ) as ClaimCallbacks & {
    refresh: (response: UserDeltaResponse, snapshot: MutationSnapshot) => Promise<void>;
  };
  return {
    client,
    key,
    refetch,
    refetchState,
    refetchAvailable,
    showMutationToast,
    setMessage,
    setAbandonId,
    callbacks,
    current: () => client.getQueryData<Profile>(key)!,
  };
};

describeWithDatabase("confirmed dungeon reward progression", () => {
  beforeEach(async () => {
    stubRateLimitTransport({
      unexpectedRequestMessage: "Unexpected HTTP request in dungeon cache tests",
    });
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    await resetTables(
      battle,
      dungeonMember,
      dungeonRun,
      dungeon,
      mpvpBattleUser,
      mpvpBattleQueue,
      questHistory,
      quest,
      userRewards,
      userVote,
      userData,
      gameSetting,
      clan,
      village,
    );
    await insertUsers([
      {
        userId,
        username: "DungeonCache",
        role: "USER",
        rank: "JONIN",
        level: 50,
        primaryElement: "Fire",
        secondaryElement: "Water",
        status: "AWAKE",
        isOutlaw: true,
        money: 0,
        earnedExperience: 0,
        reputationPoints: 0,
        reputationPointsTotal: 0,
        medicalExperience: 0,
        huntingExperience: 0,
        craftingExperience: 0,
        gatheringExperience: 0,
        regeneration: 0,
        updatedAt: new Date(),
        regenAt: new Date(),
      },
    ]);
    await insertUserVotes([{ userId }]);
    await insertQuests([
      {
        id: "dungeon-completion",
        questType: "achievement",
        content: {
          objectives: [
            SimpleObjective.parse({
              id: "completion",
              task: "dungeons_completed",
              value: 1,
            }),
          ],
          reward: ObjectiveReward.parse({}),
          sceneBackground: "",
          sceneCharacters: [],
        },
      },
    ]);
  });
  afterEach(() => {
    subscriptions.splice(0).forEach((stop) => stop());
    clients.splice(0).forEach((client) => client.clear());
    vi.restoreAllMocks();
  });

  const completedRun = async (
    rewards: Record<string, unknown> = {},
    experience = 10,
  ) => {
    const db = await getTestDatabase();
    const content = dungeonContent();
    content.rewards.experience = experience;
    content.rewards.tokens = 0;
    content.rewards.prestige = 0;
    content.rewards.drops = Object.keys(rewards).length
      ? [
          {
            type: "package",
            id: "progress",
            chance: 100,
            quantity: 1,
            package: {
              name: "Progress",
              description: "",
              rewards: ObjectiveReward.parse(rewards),
            },
          },
        ]
      : [];
    await db.insert(dungeonRun).values({
      id: "completed-run",
      dungeonId: "definition",
      leaderId: userId,
      content,
      status: "COMPLETED",
      createdAt: new Date(),
      state: {
        ...dungeonBattleState().runState,
        memberIds: [userId],
        floor: 5,
        clearedFloors: [0, 1, 2, 3, 4],
      },
    });
    await db.insert(dungeonMember).values({ runId: "completed-run", userId });
    return callerForDatabase(dungeonRouter, userId, db);
  };

  it.each(["create", "accept"] as const)(
    "confirms a guarded dungeon %s with queue status and canonical navigation",
    async (action) => {
      const db = await getTestDatabase();
      await db.update(userData).set({ sector: 1 }).where(eq(userData.userId, userId));
      await db
        .insert(dungeon)
        .values({ id: "definition", content: dungeonContent(), updatedAt: new Date() });
      let invitedRun = "";
      if (action === "accept") {
        await insertUsers([
          { userId: "squad-host", username: "SquadHost", sector: 1, status: "AWAKE" },
        ]);
        const host = callerForDatabase(dungeonRouter, "squad-host", db);
        const created = await host.create({ id: "definition" });
        if (!created.success || !("id" in created)) throw Error("Missing host squad");
        invitedRun = created.id;
        expect(
          (await host.act({ id: invitedRun, action: "invite", userId })).success,
        ).toBe(true);
      }
      const profile = callerForDatabase(profileRouter, userId, db);
      const initial = await profile.getUser();
      initial.notifications.push({
        href: "/profile",
        name: "Consumed feedback",
        color: "toast",
      });
      const cache = cachedProfile(initial, () => profile.getUser());
      const revision = cache.callbacks.onMutate();
      const actor = callerForDatabase(dungeonRouter, userId, db);
      const response = userDeltaResponseSchema.parse(
        await (action === "create"
          ? actor.create({ id: "definition" })
          : actor.act({ id: invitedRun, action: "accept" })),
      );
      expect(response).toMatchObject({
        success: true,
        userPatch: { status: "QUEUED" },
      });
      await cache.callbacks.refresh(response, revision);
      expect(cache.refetch).not.toHaveBeenCalled();
      expect(cache.current().userData?.status).toBe("QUEUED");
      expect(
        cache.current().notifications.filter((entry) => entry.href === "/dungeon"),
      ).toEqual([activeDungeonNotification]);
      expect(
        cache.current().notifications.some((entry) => entry.color === "toast"),
      ).toBe(false);
      const canonical = await profile.getUser();
      expect(canonical.userData?.status).toBe(cache.current().userData?.status);
      expect(
        canonical.notifications.filter((entry) => entry.href === "/dungeon"),
      ).toEqual([activeDungeonNotification]);
    },
  );

  it.each(["missing", "hidden", "expired", "cleanup", "reservation"] as const)(
    "reconciles an unavailable dungeon without losing mandatory state recovery: %s",
    async (scenario) => {
      const db = await getTestDatabase();
      if (scenario === "hidden" || scenario === "expired") {
        const content = dungeonContent();
        if (scenario === "hidden") content.hidden = true;
        else content.expiresAt = new Date(0);
        await db
          .insert(dungeon)
          .values({ id: "unavailable", content, updatedAt: new Date() });
      }
      const profile = callerForDatabase(profileRouter, userId, db);
      const initial = await profile.getUser();
      const cache = cachedProfile(initial, () => profile.getUser());
      const revision = cache.callbacks.onMutate();
      const measured = await recordQueries(() =>
        callerForDatabase(dungeonRouter, userId, db).create({ id: "unavailable" }),
      );
      const response = userDeltaResponseSchema.parse(measured.result);
      expect(response).toMatchObject({
        success: false,
        message: "This dungeon is unavailable.",
        userDelta: {},
      });
      // Recovery sources share the initial read phase; a rejected create performs no account write or confirmation read.
      // Game settings come from the Runtime Cache the profile read filled.
      expect(measured.statements).toHaveLength(7);
      expect(
        measured.statements.every((statement) => /^select /i.test(statement)),
      ).toBe(true);
      if (scenario === "cleanup" || scenario === "reservation") {
        // Another tab reserves a party after the rejected create, before its mandatory state read.
        await db.insert(dungeonRun).values({
          id: "concurrent-run",
          dungeonId: "definition",
          leaderId: userId,
          content: dungeonContent(),
          status: "LOBBY",
          createdAt: new Date(),
          expiresAt: new Date(scenario === "cleanup" ? 0 : Date.now() + 3600000),
          state: { ...dungeonBattleState().runState, memberIds: [userId] },
        });
        await db
          .insert(dungeonMember)
          .values({ runId: "concurrent-run", userId, activeUserId: userId });
        await db
          .update(userData)
          .set({ status: "QUEUED" })
          .where(eq(userData.userId, userId));
      }
      await cache.callbacks.refresh(response, revision);
      const refreshed = await (cache.refetchState.mock.results[0]?.value as ReturnType<
        typeof cache.refetchState
      >);
      if (scenario === "cleanup") {
        expect(refreshed?.data?.userPatch).toBeUndefined();
        expect(
          await db.query.dungeonRun.findFirst({
            where: eq(dungeonRun.id, "concurrent-run"),
          }),
        ).toMatchObject({ status: "ENDED" });
        expect(cache.current().userData).toMatchObject({
          status: "AWAKE",
          activeDungeonRunId: null,
        });
      } else if (scenario === "reservation") {
        expect(refreshed?.data).toMatchObject({
          userPatch: {},
          userExpected: { status: "QUEUED", activeDungeonRunId: "concurrent-run" },
        });
        expect(cache.current().userData).toMatchObject({
          status: "QUEUED",
          activeDungeonRunId: "concurrent-run",
        });
      } else {
        expect(refreshed?.data).toMatchObject({
          userPatch: {},
          userExpected: { activeDungeonRunId: null },
        });
        expect(cache.current().userData).toEqual(initial.userData);
      }
      expect(cache.refetch).toHaveBeenCalledTimes(
        Number(scenario === "cleanup" || scenario === "reservation"),
      );
      expect(cache.refetchState).toHaveBeenCalledTimes(1);
      expect(cache.refetchAvailable).toHaveBeenCalledTimes(1);
      expect(cache.showMutationToast).toHaveBeenCalledWith(response);
      expect(cache.setMessage).toHaveBeenCalledWith(response.message);
      expect(cache.setAbandonId).not.toHaveBeenCalled();
    },
  );

  it.each([
    "accept",
    "queued",
    "busy",
    "read-error",
    "other-queue",
    "other-poll",
    "vanished",
    "live",
  ] as const)(
    "reconciles the mandatory state refresh after %s",
    async (scenario) => {
      const db = await getTestDatabase();
      await db.update(userData).set({ sector: 1 }).where(eq(userData.userId, userId));
      await db
        .insert(dungeon)
        .values({ id: "definition", content: dungeonContent(), updatedAt: new Date() });
      await insertUsers([
        { userId: "squad-host", username: "SquadHost", sector: 1, status: "AWAKE" },
      ]);
      const host = callerForDatabase(dungeonRouter, "squad-host", db);
      const actor = callerForDatabase(dungeonRouter, userId, db);
      const accepts = scenario === "accept" || scenario === "other-queue";
      const created = await (accepts ? host : actor).create({ id: "definition" });
      if (!created.success || !("id" in created)) throw Error("Missing host squad");
      if (accepts)
        expect(
          (await host.act({ id: created.id, action: "invite", userId })).success,
        ).toBe(true);
      if (scenario === "busy")
        await db
          .update(userData)
          .set({ status: "ASLEEP" })
          .where(eq(userData.userId, userId));
      if (scenario === "other-queue") {
        await db.insert(village).values({
          id: "shrine-village",
          name: "Shrine village",
          sector: 1,
          kageId: "host",
        });
        await db
          .update(userData)
          .set({ villageId: "shrine-village", isOutlaw: false })
          .where(eq(userData.userId, userId));
        await db.insert(mpvpBattleQueue).values({
          id: "shrine-queue",
          battleType: "SHRINE_BATTLE",
          attackerEntityId: "shrine-village",
          defenderEntityId: "enemy",
          sector: 1,
          createdAt: new Date(),
        });
      }
      const profile = callerForDatabase(profileRouter, userId, db);
      const initial = await profile.getUser();
      const priorState = await actor.getState();
      const cache = cachedProfile(initial, () => profile.getUser(), priorState);
      const revision = cache.callbacks.onMutate();
      const deadline = new Date(Date.now() + 60_000);
      await db
        .update(dungeonRun)
        .set({ expiresAt: deadline })
        .where(eq(dungeonRun.id, created.id));
      // The mutation commits while live; only its required state read crosses the deadline.
      const response = userDeltaResponseSchema.parse(
        await actor.act({
          id: created.id,
          action: accepts ? "accept" : "invite",
          ...(accepts ? {} : { userId: "squad-host" }),
        }),
      );
      if (accepts)
        expect(response).toMatchObject({
          success: true,
          userPatch: { status: "QUEUED" },
        });
      else expect(response).toMatchObject({ success: true, userPatch: {} });
      expect(deadline.getTime()).toBeGreaterThan(Date.now());
      if (scenario !== "live") {
        // The expiry CAS uses MySQL NOW(3); both clocks must see an expired deadline.
        await db
          .update(dungeonRun)
          .set({ expiresAt: new Date(Date.now() - 1000) })
          .where(eq(dungeonRun.id, created.id));
      }
      if (scenario === "other-poll" || scenario === "vanished") await actor.getState();
      if (scenario === "vanished")
        await db.delete(dungeonMember).where(eq(dungeonMember.userId, userId));
      if (scenario === "read-error")
        vi.spyOn(db.query.userData, "findMany").mockImplementationOnce(() => {
          throw Error("Roster read failed after expiry");
        });
      if (scenario === "other-queue") {
        const readUsers = db.query.userData.findMany.bind(db.query.userData);
        vi.spyOn(db.query.userData, "findMany").mockImplementationOnce(((
          input: Parameters<typeof readUsers>[0],
        ) =>
          (async () => {
            // Another tab can join a shrine after expiry releases the dungeon, before roster reads.
            expect(
              await callerForDatabase(shrineRouter, userId, db).joinShrineBattle({
                shrineBattleId: "shrine-queue",
                side: "ATTACKER",
              }),
            ).toMatchObject({ success: true });
            return readUsers(input);
          })()) as never);
      }
      await cache.callbacks.refresh(response, revision);
      await expect(cache.refetchState.mock.results[0]?.value).resolves.toMatchObject({
        isError: scenario === "read-error",
      });
      expect(
        await db.query.dungeonRun.findFirst({ where: eq(dungeonRun.id, created.id) }),
      ).toMatchObject({ status: scenario === "live" ? "LOBBY" : "ENDED" });
      const membership = await db.query.dungeonMember.findFirst({
        where: eq(dungeonMember.userId, userId),
      });
      if (scenario === "vanished") expect(membership).toBeUndefined();
      else
        expect(membership).toMatchObject({
          activeUserId: scenario === "live" ? userId : null,
        });
      expect(cache.current().userData?.status).toBe(
        scenario === "live" || scenario === "other-queue"
          ? "QUEUED"
          : scenario === "busy"
            ? "ASLEEP"
            : "AWAKE",
      );
      expect(
        cache
          .current()
          .notifications.some((entry) => entry.name === activeDungeonNotification.name),
      ).toBe(scenario === "live");
      expect(cache.refetch).toHaveBeenCalledTimes(Number(scenario !== "live"));
      expect(cache.refetchState).toHaveBeenCalledTimes(1);
      expect(cache.refetchAvailable).toHaveBeenCalledTimes(1);
      expect(cache.showMutationToast).toHaveBeenCalledTimes(1);
      expect(cache.setMessage).toHaveBeenCalledWith(
        response.success ? "" : response.message,
      );
      expect(cache.setAbandonId).toHaveBeenCalledTimes(Number(response.success));
    },
    15000,
  );

  it.each([
    ["reputation_points", "reward_reputation", "reputationPointsTotal"],
    ["medical_experience", "reward_medical_experience", "medicalExperience"],
    ["hunting_experience", "reward_hunting_experience", "huntingExperience"],
    ["crafting_experience", "reward_crafting_experience", "craftingExperience"],
    ["gathering_experience", "reward_gathering_experience", "gatheringExperience"],
  ] as const)(
    "reconciles the %s payout and completion on claim and receipt replay",
    async (task, field, counter) => {
      const db = await getTestDatabase();
      await insertQuests([
        {
          id: "reward-progress",
          questType: "achievement",
          content: {
            objectives: [SimpleObjective.parse({ id: "reward", task, value: 1 })],
            reward: ObjectiveReward.parse({}),
            sceneBackground: "",
            sceneCharacters: [],
          },
        },
      ]);
      const profile = callerForDatabase(profileRouter, userId, db);
      expect(goal(await profile.getUser(), "dungeon-completion")).toMatchObject({
        done: false,
        value: 0,
      });
      const api = await completedRun({ [field]: 1 });
      // Battle-ended profile refresh sees completion before the receipt is claimed.
      const initial = await profile.getUser();
      expect(goal(initial, "dungeon-completion")).toMatchObject({
        done: true,
        value: 1,
      });
      expect(goal(initial, "reward-progress")).toMatchObject({ done: false, value: 0 });
      const cache = cachedProfile(initial, () => profile.getUser());
      const hydration = vi.spyOn(profileQueries, "fetchUpdatedUser");
      for (const money of [100, 109]) {
        const priorHydrations = hydration.mock.calls.length;
        if (money === 109)
          await db.update(userData).set({ money }).where(eq(userData.userId, userId));
        const revision = cache.callbacks.onMutate();
        const response = userDeltaResponseSchema.parse(
          await api.claim({ id: "completed-run" }),
        );
        expect(response.success).toBe(true);
        expect(response.userPatch).toBeUndefined();
        expect(hydration).toHaveBeenCalledTimes(priorHydrations);
        await cache.callbacks.onSuccess(response, undefined, revision);
        expect(cache.refetch).toHaveBeenCalledTimes(money === 100 ? 1 : 2);
        expect(cache.current().userData).toMatchObject({
          money,
          [counter]: 1,
          dungeonsCompleted: 1,
        });
        expect(goal(cache.current(), "reward-progress")).toMatchObject({
          done: true,
          value: 1,
        });
        expect(
          cache
            .current()
            .achievementProgress?.find((entry) => entry.questId === "reward-progress"),
        ).toBeDefined();
        const saved = await db.query.userData.findFirst({
          where: eq(userData.userId, userId),
        });
        expect(saved).toMatchObject({ money, [counter]: 1 });
        expect(
          saved?.questData?.find((entry) => entry.id === "dungeon-completion")
            ?.goals[0],
        ).toMatchObject({ done: true, value: 1 });
      }
      expect(goal(cache.current(), "reward-progress")).toEqual(
        goal(await profile.getUser(), "reward-progress"),
      );
    },
  );

  it.each(["inactive", "active", "newer"] as const)(
    "reconciles scalar claims and receipt replays with squad reservation: %s",
    async (reservation) => {
      const db = await getTestDatabase();
      const profile = callerForDatabase(profileRouter, userId, db);
      await profile.getUser();
      const api = await completedRun({}, 0);
      if (reservation === "active")
        await db
          .update(dungeonMember)
          .set({ activeUserId: userId })
          .where(eq(dungeonMember.runId, "completed-run"));
      if (reservation === "newer") {
        await db.insert(dungeonRun).values({
          id: "newer-run",
          dungeonId: "definition",
          leaderId: userId,
          content: dungeonContent(),
          status: "LOBBY",
          createdAt: new Date(),
          expiresAt: new Date(Date.now() + 3600000),
          state: { ...dungeonBattleState().runState, memberIds: [userId] },
        });
        await db
          .insert(dungeonMember)
          .values({ runId: "newer-run", userId, activeUserId: userId });
        await db
          .update(userData)
          .set({ status: "QUEUED" })
          .where(eq(userData.userId, userId));
      }
      const initial = await profile.getUser();
      expect(goal(initial, "dungeon-completion")).toMatchObject({
        done: true,
        value: 1,
      });
      expect(
        initial.notifications.some(
          (entry) => entry.href === "/dungeon" && entry.name === "Active Dungeon Squad",
        ),
      ).toBe(reservation !== "inactive");
      const cache = cachedProfile(initial, () => profile.getUser());
      const hydration = vi.spyOn(profileQueries, "fetchUpdatedUser");
      for (let claim = 0; claim < 2; claim++) {
        const priorHydrations = hydration.mock.calls.length;
        const revision = cache.callbacks.onMutate();
        const { result, statements } = await recordQueries(() =>
          api.claim({ id: "completed-run" }),
        );
        const response = userDeltaResponseSchema.parse(result);
        if (claim === 0) {
          if (reservation === "active") {
            expect(response.userPatch).toBeUndefined();
            expect(response.userDelta).toBeUndefined();
          } else {
            expect(response.userPatch).toEqual({ dungeonsCompleted: 1 });
            expect(response.userDelta?.money).toBe(100);
          }
          const lastWrite = statements.reduce(
            (last, statement, index) =>
              /^\s*(update|insert|delete)/i.test(statement) ? index : last,
            -1,
          );
          expect(
            statements
              .slice(lastWrite + 1)
              .some((statement) => /^\s*select/i.test(statement)),
          ).toBe(false);
        } else {
          expect(response.userPatch).toBeUndefined();
          expect(response.userDelta).toBeUndefined();
          // Pyramid admission guard and the three opening claim selections; replay performs no writes.
          expect(statements).toHaveLength(4);
          expect(statements.every((statement) => /^\s*select/i.test(statement))).toBe(
            true,
          );
        }
        expect(response.achievementProgress).toBeUndefined();
        expect(hydration).toHaveBeenCalledTimes(priorHydrations);
        await cache.callbacks.onSuccess(response, undefined, revision);
        expect(cache.refetch).toHaveBeenCalledTimes(
          claim + Number(reservation === "active"),
        );
        expect(
          cache
            .current()
            .notifications.some(
              (entry) =>
                entry.href === "/dungeon" && entry.name === "Active Dungeon Squad",
            ),
        ).toBe(reservation === "newer");
      }
      expect(hydration).toHaveBeenCalledTimes(reservation === "active" ? 2 : 1);
      expect(cache.current().userData).toMatchObject({
        money: 100,
        earnedExperience: 0,
        dungeonsCompleted: 1,
      });
      expect(goal(cache.current(), "dungeon-completion")).toEqual(
        goal(initial, "dungeon-completion"),
      );
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, userId) }),
      ).toMatchObject({ money: 100, earnedExperience: 0 });
    },
  );

  it.each(["expiry", "read-error"] as const)(
    "reads the canonical profile once after receipt replay and mandatory state %s",
    async (scenario) => {
      const db = await getTestDatabase();
      const profile = callerForDatabase(profileRouter, userId, db);
      await profile.getUser();
      const actor = await completedRun({}, 0);
      expect(await actor.claim({ id: "completed-run" })).toMatchObject({
        success: true,
        message: "Completion rewards delivered.",
      });
      await db.insert(dungeonRun).values({
        id: "newer-run",
        dungeonId: "definition",
        leaderId: userId,
        content: dungeonContent(),
        status: "LOBBY",
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 3600000),
        state: { ...dungeonBattleState().runState, memberIds: [userId] },
      });
      await db
        .insert(dungeonMember)
        .values({ runId: "newer-run", userId, activeUserId: userId });
      await db
        .update(userData)
        .set({ status: "QUEUED" })
        .where(eq(userData.userId, userId));
      const initial = await profile.getUser();
      expect(initial.userData).toMatchObject({
        status: "QUEUED",
        activeDungeonRunId: "newer-run",
        money: 100,
      });
      const cache = cachedProfile(
        initial,
        () => profile.getUser(),
        await actor.getState(),
      );
      const revision = cache.callbacks.onMutate();
      const response = userDeltaResponseSchema.parse(
        await actor.claim({ id: "completed-run" }),
      );
      expect(response).toMatchObject({
        success: true,
        message: "Rewards already delivered.",
      });
      expect(response.userPatch).toBeUndefined();
      expect(response.userDelta).toBeUndefined();
      const readState = cache.refetchState.getMockImplementation()!;
      cache.refetchState.mockImplementationOnce(async () => {
        // The run stays live until the callback's mandatory state read.
        await db
          .update(dungeonRun)
          .set({ expiresAt: new Date(0) })
          .where(eq(dungeonRun.id, "newer-run"));
        if (scenario === "read-error")
          vi.spyOn(db.query.userData, "findMany").mockImplementationOnce(() => {
            throw Error("Roster read failed after expiry");
          });
        return readState();
      });
      await cache.callbacks.onSuccess(response, undefined, revision);
      await expect(cache.refetchState.mock.results[0]?.value).resolves.toMatchObject({
        isError: scenario === "read-error",
      });
      expect(
        await db.query.dungeonRun.findFirst({ where: eq(dungeonRun.id, "newer-run") }),
      ).toMatchObject({ status: "ENDED" });
      expect(
        await db.query.dungeonMember.findFirst({
          where: eq(dungeonMember.runId, "newer-run"),
        }),
      ).toMatchObject({ activeUserId: null });
      expect(cache.current().userData).toMatchObject({
        status: "AWAKE",
        activeDungeonRunId: null,
        money: 100,
        dungeonsCompleted: 1,
      });
      expect(
        cache
          .current()
          .notifications.some((entry) => entry.name === activeDungeonNotification.name),
      ).toBe(false);
      expect(cache.refetch).toHaveBeenCalledTimes(1);
      expect(cache.refetchState).toHaveBeenCalledTimes(1);
      expect(cache.refetchAvailable).toHaveBeenCalledTimes(1);
      expect(cache.showMutationToast).toHaveBeenCalledTimes(1);
      expect(cache.setMessage).toHaveBeenCalledWith("");
      expect(cache.setAbandonId).toHaveBeenCalledTimes(1);
      const canonical = await profile.getUser();
      expect(cache.current().userData).toMatchObject({
        status: canonical.userData?.status,
        activeDungeonRunId: canonical.userData?.activeDungeonRunId,
      });
    },
  );

  for (const snapshot of [
    "current",
    "completion-mismatch",
    "invalidated-revision",
  ] as const) {
    it.each(["expiry", "read-error"] as const)(
      `reads the canonical profile once after a present scalar claim with ${snapshot} and mandatory state %s`,
      async (scenario) => {
        const db = await getTestDatabase();
        const profile = callerForDatabase(profileRouter, userId, db);
        await profile.getUser();
        await db.insert(dungeonRun).values({
          id: "newer-run",
          dungeonId: "definition",
          leaderId: userId,
          content: dungeonContent(),
          status: "LOBBY",
          createdAt: new Date(),
          expiresAt: new Date(Date.now() + 3600000),
          state: { ...dungeonBattleState().runState, memberIds: [userId] },
        });
        await db
          .insert(dungeonMember)
          .values({ runId: "newer-run", userId, activeUserId: userId });
        await db
          .update(userData)
          .set({ status: "QUEUED" })
          .where(eq(userData.userId, userId));
        const beforeCompletion =
          snapshot === "completion-mismatch" ? await profile.getUser() : undefined;
        const actor = await completedRun({}, 0);
        const initial = beforeCompletion ?? (await profile.getUser());
        expect(initial.userData?.dungeonsCompleted).toBe(
          snapshot === "completion-mismatch" ? 0 : 1,
        );
        const cache = cachedProfile(
          initial,
          () => profile.getUser(),
          await actor.getState(),
        );
        if (snapshot === "invalidated-revision")
          await cache.client.invalidateQueries({
            queryKey: cache.key,
            exact: true,
            refetchType: "none",
          });
        const revision = cache.callbacks.onMutate();
        expect(revision.userRevision === undefined).toBe(
          snapshot === "invalidated-revision",
        );
        const response = userDeltaResponseSchema.parse(
          await actor.claim({ id: "completed-run" }),
        );
        expect(response).toMatchObject({
          success: true,
          userPatch: { dungeonsCompleted: 1 },
          userExpected: { dungeonsCompleted: 1 },
          userDelta: { money: 100 },
        });
        const readState = cache.refetchState.getMockImplementation()!;
        cache.refetchState.mockImplementationOnce(async () => {
          // Keep cleanup in the callback's mandatory read, after the mutation response.
          await db
            .update(dungeonRun)
            .set({ expiresAt: new Date(0) })
            .where(eq(dungeonRun.id, "newer-run"));
          if (scenario === "read-error")
            vi.spyOn(db.query.userData, "findMany").mockImplementationOnce(() => {
              throw Error("Roster read failed after expiry");
            });
          return readState();
        });
        await cache.callbacks.onSuccess(response, undefined, revision);
        await expect(cache.refetchState.mock.results[0]?.value).resolves.toMatchObject({
          isError: scenario === "read-error",
        });
        expect(
          await db.query.dungeonRun.findFirst({
            where: eq(dungeonRun.id, "newer-run"),
          }),
        ).toMatchObject({ status: "ENDED" });
        expect(
          await db.query.dungeonMember.findFirst({
            where: eq(dungeonMember.runId, "newer-run"),
          }),
        ).toMatchObject({ activeUserId: null });
        expect(cache.current().userData).toMatchObject({
          status: "AWAKE",
          activeDungeonRunId: null,
          money: 100,
          dungeonsCompleted: 1,
        });
        expect(goal(cache.current(), "dungeon-completion")).toMatchObject({
          done: true,
          value: 1,
        });
        expect(
          cache
            .current()
            .notifications.some(
              (entry) => entry.name === activeDungeonNotification.name,
            ),
        ).toBe(false);
        expect(cache.refetch).toHaveBeenCalledTimes(1);
        expect(cache.refetchState).toHaveBeenCalledTimes(1);
        expect(cache.refetchAvailable).toHaveBeenCalledTimes(1);
        expect(cache.showMutationToast).toHaveBeenCalledTimes(1);
        expect(cache.setMessage).toHaveBeenCalledWith("");
        expect(cache.setAbandonId).toHaveBeenCalledTimes(1);
      },
    );
  }

  it("reconciles a receipt committed after the replay caller read its opening balance", async () => {
    const db = await getTestDatabase();
    const api = await completedRun({}, 0);
    const profile = callerForDatabase(profileRouter, userId, db);
    const initial = await profile.getUser();
    expect(initial.userData).toMatchObject({ money: 0, dungeonsCompleted: 1 });
    const cache = cachedProfile(initial, () => profile.getUser());
    const { promise: memberGate, resolve: releaseMember } = deferred<void>();
    const { promise: openingMoney, resolve: actorRead } = deferred<
      number | undefined
    >();
    const delayed = overrideQuery(
      overrideQuery(db, "userData", {
        findFirst: async (read, ...args) => {
          const actor = await read(...args);
          actorRead(actor?.money);
          return actor;
        },
      }),
      "dungeonMember",
      {
        findFirst: async (read, ...args) => {
          await memberGate;
          return read(...args);
        },
      },
    );
    const revision = cache.callbacks.onMutate();
    const pending = callerForDatabase(dungeonRouter, userId, delayed).claim({
      id: "completed-run",
    });
    try {
      expect(
        await Promise.race([
          openingMoney,
          pending.then(() => {
            throw Error("Claim did not wait for its member read");
          }),
        ]),
      ).toBe(0);
      // Separate pooled reads can straddle another caller's committed receipt and payout.
      const delivered = await api.claim({ id: "completed-run" });
      expect(delivered).toMatchObject({
        success: true,
        message: "Completion rewards delivered.",
        reward: { money: 100 },
      });
      releaseMember();
      const replay = userDeltaResponseSchema.parse(await pending);
      expect(replay).toMatchObject({
        success: true,
        message: "Rewards already delivered.",
      });
      await cache.callbacks.onSuccess(replay, undefined, revision);
      const stored = await db.query.userData.findFirst({
        where: eq(userData.userId, userId),
      });
      expect(stored).toMatchObject({ money: 100, earnedExperience: 0 });
      expect(cache.current().userData?.money).toBe(stored?.money);
      expect(cache.refetch).toHaveBeenCalledTimes(1);
      expect(replay.userPatch).toBeUndefined();
      expect(replay.userDelta).toBeUndefined();
      expect(cache.current().userData?.dungeonsCompleted).toBe(1);
    } finally {
      releaseMember();
      await pending;
    }
  });

  it.each([null, "other-village"])(
    "keeps a fresh scalar claim narrow and reconciles membership on replay after the village changes to %s",
    async (villageId) => {
      const db = await getTestDatabase();
      await db.insert(village).values([
        { id: "cached-village", name: "Cached village", sector: 1, kageId: "" },
        { id: "other-village", name: "Other village", sector: 2, kageId: "" },
      ]);
      await insertClans([
        {
          id: "cached-clan",
          name: "Cached clan",
          villageId: "cached-village",
          leaderId: userId,
        },
      ]);
      await db
        .update(userData)
        .set({ isOutlaw: false, villageId: "cached-village", clanId: "cached-clan" })
        .where(eq(userData.userId, userId));
      const profile = callerForDatabase(profileRouter, userId, db);
      await profile.getUser();
      const api = await completedRun({}, 0);
      const initial = await profile.getUser();
      expect(goal(initial, "dungeon-completion")?.done).toBe(true);
      expect(initial.userData?.village?.name).toBe("Cached village");
      expect(initial.userData?.clan?.name).toBe("Cached clan");
      const cache = cachedProfile(initial, () => profile.getUser());
      const hydration = vi.spyOn(profileQueries, "fetchUpdatedUser");
      // A fresh scalar delivery leaves unrelated membership snapshots intact.
      await db
        .update(userData)
        .set({ villageId, clanId: null })
        .where(eq(userData.userId, userId));
      for (const money of [100, 109]) {
        if (money === 109)
          await db.update(userData).set({ money }).where(eq(userData.userId, userId));
        const revision = cache.callbacks.onMutate();
        const response = userDeltaResponseSchema.parse(
          await api.claim({ id: "completed-run" }),
        );
        expect(response.success).toBe(true);
        await cache.callbacks.onSuccess(response, undefined, revision);
        if (money === 100) {
          expect(cache.current().userData?.villageId).toBe("cached-village");
          expect(cache.current().userData?.village).toEqual(initial.userData?.village);
          expect(cache.current().userData?.clanId).toBe("cached-clan");
          expect(cache.current().userData?.clan).toEqual(initial.userData?.clan);
          expect(hydration).not.toHaveBeenCalled();
          expect(cache.refetch).not.toHaveBeenCalled();
        } else {
          expect(cache.current().userData?.villageId).toBe(villageId);
          expect(cache.current().userData?.village?.id ?? null).toBe(villageId);
          expect(cache.current().userData?.clanId).toBeNull();
          expect(cache.current().userData?.clan).toBeNull();
        }
        expect(cache.current().userData?.money).toBe(money);
        expect(cache.current().userData?.earnedExperience).toBe(0);
        expect(cache.current().userData?.dungeonsCompleted).toBe(1);
        expect(goal(cache.current(), "dungeon-completion")).toEqual(
          goal(initial, "dungeon-completion"),
        );
      }
      expect(hydration).toHaveBeenCalledTimes(1);
      expect(cache.refetch).toHaveBeenCalledTimes(1);
      const saved = await db.query.userData.findFirst({
        where: eq(userData.userId, userId),
      });
      expect(saved?.villageId).toBe(villageId);
      expect(saved?.clanId).toBeNull();
      expect(saved?.money).toBe(109);
      expect(saved?.earnedExperience).toBe(0);
    },
  );

  it.each([false, true])(
    "reconciles a polled completion through the claim callback (delayed profile refresh: %s)",
    async (delayedRefresh) => {
      const db = await getTestDatabase();
      const profile = callerForDatabase(profileRouter, userId, db);
      const initial = await profile.getUser();
      expect(goal(initial, "dungeon-completion")).toMatchObject({
        done: false,
        value: 0,
      });
      const cache = cachedProfile(initial, () => profile.getUser());
      const meta = dungeonBattleState({
        runState: {
          memberIds: [userId],
          invitedIds: [],
          readyIds: [],
          floor: 4,
          clearedFloors: [0, 1, 2, 3],
          message: "",
        },
      });
      const content = dungeonContent();
      content.rewards.tokens = 0;
      content.rewards.prestige = 0;
      await db.insert(dungeonRun).values({
        id: "run",
        dungeonId: "definition",
        leaderId: userId,
        content,
        state: meta.runState,
        status: "FIGHTING",
        version: 1,
        battleId: "fight",
        expiresAt: new Date(meta.expiresAt),
        createdAt: new Date(),
      });
      await db.insert(dungeonMember).values({ runId: "run", userId });
      await db
        .update(userData)
        .set({ status: "BATTLE", battleId: "fight" })
        .where(eq(userData.userId, userId));
      const fight = makeCompleteBattle({
        id: "fight",
        battleType: "QUEST",
        version: 0,
        round: 0,
        width: 12,
        height: 10,
        rewardScaling: 0,
        forceKeepPools: true,
        activeUserId: userId,
        createdAt: new Date(),
        updatedAt: new Date(),
        roundStartAt: new Date(),
        background: "default",
        usersState: [
          makeUser({ userId, direction: "left" }),
          makeUser({ userId: "enemy", direction: "right", isAi: true, curHealth: 0 }),
        ],
        extraState: {
          dungeon: meta,
          energyRegeneration: { [userId]: 0 },
          energyCapacity: { [userId]: 100 },
        },
      });
      await db.insert(battle).values(fight);
      expect(await settleDungeonBattle(db, fight, 0)).toBe(true);
      const api = callerForDatabase(dungeonRouter, userId, db);
      const state = await api.getState();
      expect(state.runs[0]).toMatchObject({ status: "COMPLETED" });
      expect(state.members[0]?.reward).toBeNull();
      const savedBeforeClaim = await db.query.userData.findFirst({
        where: eq(userData.userId, userId),
      });
      expect(
        savedBeforeClaim?.questData?.find((entry) => entry.id === "dungeon-completion")
          ?.goals[0]?.done,
      ).not.toBe(true);
      // The callback was created from the older render. Its functional patch must inspect the live cache.
      if (delayedRefresh) cache.client.setQueryData(cache.key, await profile.getUser());
      for (let claim = 0; claim < 2; claim++) {
        const revision = cache.callbacks.onMutate();
        const response = userDeltaResponseSchema.parse(await api.claim({ id: "run" }));
        expect(response.success).toBe(true);
        if (response.userPatch)
          expect(response.userPatch).not.toHaveProperty("questData");
        await cache.callbacks.onSuccess(response, undefined, revision);
        expect(cache.current().userData).toMatchObject({
          money: 100,
          earnedExperience: 10,
          dungeonsCompleted: 1,
        });
        expect(goal(cache.current(), "dungeon-completion")).toMatchObject({
          done: true,
          value: 1,
        });
        expect(
          cache
            .current()
            .achievementProgress?.find(
              (entry) => entry.questId === "dungeon-completion",
            ),
        ).toBeDefined();
        expect(cache.refetch).toHaveBeenCalledTimes(claim + 1);
      }
      expect(cache.refetchState).toHaveBeenCalledTimes(2);
      expect(goal(cache.current(), "dungeon-completion")).toEqual(
        goal(await profile.getUser(), "dungeon-completion"),
      );
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, userId) }),
      ).toMatchObject({ money: 100, earnedExperience: 10 });
    },
  );

  it("keeps a conditional companion XP grant canonical without postreceipt cache SELECTs", async () => {
    const db = await getTestDatabase();
    const profile = callerForDatabase(profileRouter, userId, db);
    const api = await completedRun();
    const cache = cachedProfile(await profile.getUser(), () => profile.getUser());
    const revision = cache.callbacks.onMutate();
    const { result: raw, statements } = await recordQueries(() =>
      api.claim({ id: "completed-run" }),
    );
    const result = userDeltaResponseSchema.parse(raw);
    expect(result.success).toBe(true);
    expect(result.userPatch).toBeUndefined();
    expect(result.userDelta).toBeUndefined();
    const lastWrite = statements.reduce(
      (last, statement, index) =>
        /^\s*(update|insert|delete)/i.test(statement) ? index : last,
      -1,
    );
    expect(
      statements
        .slice(lastWrite + 1)
        .some((statement) => /^\s*select/i.test(statement)),
    ).toBe(false);
    await cache.callbacks.onSuccess(result, undefined, revision);
    expect(cache.refetch).toHaveBeenCalledTimes(1);
    expect(cache.current().userData).toMatchObject({
      money: 100,
      earnedExperience: 10,
      dungeonsCompleted: 1,
    });
    expect((await api.claim({ id: "completed-run" })).success).toBe(true);
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, userId) }),
    ).toMatchObject({ money: 100, earnedExperience: 10 });
  });
  it("delivers a relation-changing receipt without hydrating the profile inside the mutation", async () => {
    const db = await getTestDatabase();
    const profile = callerForDatabase(profileRouter, userId, db);
    const cache = cachedProfile(await profile.getUser(), () => profile.getUser());
    const api = await completedRun({ reward_rank: "JONIN" });
    const hydration = vi.spyOn(profileQueries, "fetchUpdatedUser");
    const revision = cache.callbacks.onMutate();
    const response = userDeltaResponseSchema.parse(
      await api.claim({ id: "completed-run" }),
    );
    expect(response.success).toBe(true);
    expect(response.userPatch).toBeUndefined();
    expect(hydration).not.toHaveBeenCalled();
    expect(await db.query.dungeonMember.findFirst()).toMatchObject({
      reward: { money: 100 },
    });
    await cache.callbacks.onSuccess(response, undefined, revision);
    expect(cache.refetch).toHaveBeenCalledTimes(1);
    expect(cache.current().userData).toMatchObject({
      rank: "JONIN",
      money: 100,
      dungeonsCompleted: 1,
    });
  });

  it("reconciles mastery and village membership from the committed receipt without granting twice", async () => {
    const db = await getTestDatabase();
    await db.insert(village).values([
      { id: "former-village", name: "Former", sector: 1, kageId: "" },
      { id: "reward-village", name: "AKIKAZE", sector: 2, kageId: "" },
    ]);
    await db
      .update(userData)
      .set({ isOutlaw: false, villageId: "former-village" })
      .where(eq(userData.userId, userId));
    const profile = callerForDatabase(profileRouter, userId, db);
    const cache = cachedProfile(await profile.getUser(), () => profile.getUser());
    const api = await completedRun({
      reward_ninjutsu_experience: 5,
      reward_village_membership: "AKIKAZE",
    });
    for (let claim = 0; claim < 2; claim++) {
      const revision = cache.callbacks.onMutate();
      const response = userDeltaResponseSchema.parse(
        await api.claim({ id: "completed-run" }),
      );
      expect(response.success).toBe(true);
      expect(response.userPatch).toBeUndefined();
      await cache.callbacks.onSuccess(response, undefined, revision);
      expect(cache.refetch).toHaveBeenCalledTimes(claim + 1);
      expect(cache.current().userData).toMatchObject({
        money: 100,
        ninjutsuMastery: 15,
        effectiveMasteries: { ninjutsuMastery: 15 },
        isOutlaw: false,
        villageId: "reward-village",
        village: { id: "reward-village" },
        dungeonsCompleted: 1,
      });
      expect(goal(cache.current(), "dungeon-completion")).toMatchObject({
        done: true,
        value: 1,
      });
    }
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, userId) }),
    ).toMatchObject({ money: 100, ninjutsuMastery: 15 });
  });

  it("reconciles progression for a legacy receipt without its complete reward payload", async () => {
    const db = await getTestDatabase();
    await insertQuests([
      {
        id: "legacy-progress",
        questType: "achievement",
        content: {
          objectives: [
            SimpleObjective.parse({
              id: "medical",
              task: "medical_experience",
              value: 1,
            }),
          ],
          reward: ObjectiveReward.parse({}),
          sceneBackground: "",
          sceneCharacters: [],
        },
      },
    ]);
    const profile = callerForDatabase(profileRouter, userId, db);
    const api = await completedRun();
    await api.claim({ id: "completed-run" });
    const cache = cachedProfile(await profile.getUser(), () => profile.getUser());
    const member = await db.query.dungeonMember.findFirst();
    if (!member?.reward) throw new Error("Missing completion receipt");
    const { rewards: _rewards, ...legacyReceipt } = member.reward;
    await db.update(dungeonMember).set({ reward: legacyReceipt });
    await db
      .update(userData)
      .set({ medicalExperience: 1 })
      .where(eq(userData.userId, userId));
    const revision = prepareUserUpdate(cache.client, cache.key);
    const response = userDeltaResponseSchema.parse(
      await api.claim({ id: "completed-run" }),
    );
    await updateUserCache(cache.client, cache.key, response.userPatch, {
      revision,
      achievementProgress: response.achievementProgress,
    });
    expect(cache.refetch).toHaveBeenCalledTimes(1);
    expect(cache.current().userData).toMatchObject({
      money: 100,
      medicalExperience: 1,
    });
    expect(goal(cache.current(), "legacy-progress")).toMatchObject({
      done: true,
      value: 1,
    });
    expect(goal(cache.current(), "legacy-progress")).toEqual(
      goal(await profile.getUser(), "legacy-progress"),
    );
  });
});
