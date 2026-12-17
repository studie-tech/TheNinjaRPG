import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import type { SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import {
  aiProfile,
  battle,
  dungeon,
  dungeonMember,
  dungeonRun,
  jutsu,
  userData,
  userJutsu,
} from "@/drizzle/schema";
import { prepareEncounterWaves } from "@/libs/combat/encounters";
import { maskUsersState } from "@/libs/combat/masking";
import type { CombatQueryUser } from "@/libs/combat/types";
import { Pusher } from "@/libs/pusher";
import { resolveWorldActorAppearance } from "@/libs/rendering/world3d/actorAppearance";
import { SAGE_MODE_ACTIVATION_JUTSU } from "@/libs/sageMode";
import { initiateBattle, processUsersForBattle } from "@/server/api/routers/combat";
import type { DrizzleClient } from "@/server/db";
import { makeTag, makeUser, tableDefaults } from "../../../../setup/combat";
import { deferred } from "../../../../setup/deferred";
import { insertFightingDungeonRun } from "../../../../setup/dungeon";
import {
  insertDefaultAiProfile,
  insertJutsus,
  insertUsers,
} from "../../../../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const participant = (userId: string, summons: string[] = []): CombatQueryUser =>
  ({
    ...tableDefaults(userData),
    ...makeUser({
      userId,
      username: userId,
      isAi: true,
      rank: "JONIN",
      experience: 3339000,
      status: "AWAKE",
    }),
    items: [],
    jutsus: [],
    aiProfile: null,
    bloodline: null,
    village: null,
    userSkills: summons.map((aiId) => ({
      skillId: `summon-${aiId}`,
      skill: { target: "ENEMIES", effects: [makeTag("summon", { aiId })] },
    })),
  }) as unknown as CombatQueryUser;

type TemplateCache = NonNullable<
  Parameters<typeof processUsersForBattle>[1]["summonTemplateCache"]
>;
const prepare = (
  client: DrizzleClient,
  ids: string[],
  cache?: TemplateCache,
  caster = participant("caster", ids),
) =>
  processUsersForBattle(client, {
    users: [caster],
    settings: [],
    relations: [],
    wars: [],
    villages: [],
    defaultProfile: {
      id: "Default",
      userId: "default",
      jutsuLoadoutId: null,
      rules: [],
      includeDefaultRules: false,
    },
    battleType: "QUEST",
    hide: false,
    leftSideUserCount: 0,
    isSummon: false,
    width: 13,
    height: 9,
    summonTemplateCache: cache,
  });

const database = (rows: CombatQueryUser[]) => {
  const reads: string[][] = [];
  const findMany = vi.fn(async ({ where }: { where: SQL }) => {
    const ids = new MySqlDialect().sqlToQuery(where).params as string[];
    reads.push(ids);
    return structuredClone(rows.filter((row) => ids.includes(row.userId)));
  });
  return {
    client: { query: { userData: { findMany } } } as unknown as DrizzleClient,
    reads,
  };
};

it("keeps a light-only NPC portrait visible to opponents without a second lookup", async () => {
  const { client, reads } = database([]);
  const npc = participant("portrait");
  npc.avatar = null;
  npc.avatarLight = "https://ui0arpl8sm.ufs.sh/f/thumbnail-kGjeBY9I9c1Ucgj-Dr87M.png";
  const { usersState } = await prepare(client, [], undefined, npc);
  const [opponent] = maskUsersState(usersState, "viewer");
  expect(opponent?.avatar).toBe(npc.avatarLight);
  expect(opponent).not.toHaveProperty("avatarLight");
  expect(
    resolveWorldActorAppearance(opponent ?? {})?.layers.some(
      (layer) => layer.profile === "leather-work-apron",
    ),
  ).toBe(true);
  expect(reads).toEqual([]);
});

it("captures an NPC costume at initiation without adding equipment or another read", async () => {
  const { client, reads } = database([]);
  const npc = participant("warden");
  npc.avatar = "https://ui0arpl8sm.ufs.sh/f/lzAi8J-6y6bxAPPyL3POX.webp";
  npc.cosmeticSlots = [
    {
      slot: "CHEST",
      item: {
        slot: "CHEST",
        characterProfile: "leather-work-apron",
        characterColor: "red",
      },
    },
  ];
  const { usersState } = await prepare(client, [], undefined, npc);
  expect(reads).toEqual([]);
  expect(usersState[0]?.items).toHaveLength(0);
  expect(
    usersState[0]?.spriteAppearance?.layers.find((layer) => layer.slot === "CHEST"),
  ).toMatchObject({ profile: "leather-work-apron", color: "red" });
});

it("keeps a summoned humanoid in its own dyed outfit using the template read", async () => {
  const npc = participant("deckhand");
  npc.avatar =
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-texZaFi42S3EvJZBwQ8cd-main-eded2d557ed1.webp";
  npc.cosmeticSlots = [
    {
      slot: "HEAD",
      item: { slot: "HEAD", characterProfile: "rounded-hood", characterColor: "red" },
    },
  ];
  const { client, reads } = database([npc]);
  const { usersState } = await prepare(client, ["deckhand"]);
  const summon = usersState.find((u) => u.isSummonTemplate);
  expect(reads).toEqual([["deckhand"]]);
  expect(summon).toMatchObject({ isAi: true, isSummon: true, isOriginal: true });
  expect(
    resolveWorldActorAppearance(summon ?? {})?.layers.find(
      (layer) => layer.slot === "HEAD",
    ),
  ).toMatchObject({ profile: "rounded-hood", color: "red" });
});

describe("summon template preparation scope", () => {
  it("reads a shared source once across concurrently prepared waves with independent states and effects", async () => {
    const source = participant("shared");
    source.effects = [
      makeTag("increasemaxpools", {
        power: 75,
        powerPerLevel: 0,
        calculation: "static",
        poolsAffected: ["Chakra"],
      }),
    ];
    source.jutsus = [
      {
        id: "source-owned",
        userId: "shared",
        jutsuId: "source-action",
        level: 1,
        experience: 0,
        equipped: true,
        jutsu: {
          ...SAGE_MODE_ACTIVATION_JUTSU,
          id: "source-action",
          effects: [],
          jutsuType: "NORMAL",
          requiredRank: "STUDENT",
        },
      },
    ] as unknown as CombatQueryUser["jutsus"];
    const { client, reads } = database([source]);
    const cache: TemplateCache = new Map();
    const opening = await prepare(client, ["shared"], cache);
    const waves = Array.from({ length: 5 }, (_, index) => ({
      aiIds: [`caster-${index}`],
      delayRounds: index,
    }));
    const seen: string[] = [];
    const preparing = prepareEncounterWaves(waves, opening, (wave) => {
      seen.push(wave.aiIds[0]!);
      return prepare(client, ["shared"], cache);
    });
    expect(seen).toEqual(["caster-1", "caster-2", "caster-3", "caster-4"]);
    const encounter = await preparing;
    expect(reads).toEqual([["shared"]]);
    expect(encounter.pendingWaves.map((wave) => wave.delayRounds)).toEqual([
      1, 2, 3, 4,
    ]);
    const states = [
      opening.usersState,
      ...encounter.pendingWaves.map((wave) => wave.users),
    ];
    const effects = [
      opening.userEffects,
      ...encounter.pendingWaves.map((wave) => wave.effects),
    ].flat();
    const summons = states.map(
      (state) => state.find((user) => user.controllerId === "shared")!,
    );
    expect(summons.every((user) => user.isSummonTemplate && user.curHealth === 0)).toBe(
      true,
    );
    expect(new Set(summons.map((user) => user.userId)).size).toBe(5);
    expect(new Set(effects.map((effect) => effect.id)).size).toBe(effects.length);
    expect(
      effects.filter((effect) =>
        summons.some((user) => user.userId === effect.targetId),
      ),
    ).toHaveLength(5);
    summons[0]!.actionPoints = 0;
    summons[0]!.jutsus[0]!.lastUsedRound = 100;
    expect(summons.slice(1).every((user) => user.actionPoints === 100)).toBe(true);
    expect(
      summons.slice(1).every((user) => user.jutsus[0]!.lastUsedRound !== 100),
    ).toBe(true);
    opening.extraState.enemySkills!["summon-shared"]![0]!.power = 999;
    const later = await prepare(client, ["shared"], cache);
    expect(later.extraState.enemySkills!["summon-shared"]![0]!.power).not.toBe(999);
    expect(await cache.get("shared")).toEqual([source]);
  });

  it("shares pending reads without re-executing a Drizzle-style thenable", async () => {
    let executions = 0;
    const { promise: ready, resolve: release } = deferred<void>();
    const { promise: queried, resolve: started } = deferred<void>();
    const client = {
      query: {
        userData: {
          findMany: () => ({
            then: (resolve: (rows: CombatQueryUser[]) => unknown) => {
              executions++;
              started();
              return ready.then(() => resolve([participant("shared")]));
            },
          }),
        },
      },
    } as unknown as DrizzleClient;
    const cache: TemplateCache = new Map();
    const results = Promise.all([
      prepare(client, ["shared"], cache),
      prepare(client, ["shared"], cache),
    ]);
    await queried;
    expect(executions).toBe(1);
    release();
    const [first, second] = await results;
    expect(executions).toBe(1);
    expect(first.usersState[1]!.userId).not.toBe(second.usersState[1]!.userId);
  });

  it("batches new IDs, remembers absent templates, and isolates later preparations", async () => {
    const { client, reads } = database([
      participant("a"),
      participant("b"),
      participant("c"),
    ]);
    const cache: TemplateCache = new Map();
    await prepare(client, ["a", "a", "absent"], cache);
    const next = await prepare(client, ["a", "absent", "b", "c"], cache);
    expect(reads).toEqual([
      ["a", "absent"],
      ["b", "c"],
    ]);
    expect(next.usersState.map((user) => user.controllerId)).toEqual([
      "caster",
      "a",
      "b",
      "c",
    ]);
    await prepare(client, ["a"]);
    await prepare(client, ["a"]);
    expect(reads.slice(2)).toEqual([["a"], ["a"]]);
  });

  it("passes the cache into recursive summon preparation", async () => {
    const { client, reads } = database([
      participant("parent", ["child"]),
      participant("child"),
    ]);
    const cache: TemplateCache = new Map();
    await prepare(client, ["parent"], cache);
    await prepare(client, ["parent"], cache);
    expect(reads).toEqual([["parent"], ["child"]]);
  });

  it("retains cached database order while selecting only the current wave's templates", async () => {
    const { client, reads } = database([participant("b"), participant("a")]);
    const cache: TemplateCache = new Map();
    const first = await prepare(client, ["a", "b", "absent"], cache);
    const repeated = await prepare(client, ["a", "b"], cache);
    const subset = await prepare(client, ["a"], cache);
    const absent = await prepare(client, ["absent"], cache);
    expect(reads).toEqual([["a", "b", "absent"]]);
    expect(first.usersState.map((user) => user.controllerId)).toEqual([
      "caster",
      "b",
      "a",
    ]);
    expect(repeated.usersState.map((user) => user.controllerId)).toEqual([
      "caster",
      "b",
      "a",
    ]);
    expect(subset.usersState.map((user) => user.controllerId)).toEqual(["caster", "a"]);
    expect(absent.usersState.map((user) => user.controllerId)).toEqual(["caster"]);
  });
});

describeWithDatabase("initiated wave summon preloads", () => {
  beforeEach(async () => {
    await resetTables(
      dungeonMember,
      battle,
      aiProfile,
      dungeon,
      dungeonRun,
      userData,
      jutsu,
      userJutsu,
    );
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("loads the shared summon once during dungeon initiation", async () => {
    const client = await getTestDatabase();
    const members = ["preload-a", "preload-b", "preload-c"];
    await insertUsers([
      ...members.map((userId) => ({
        userId,
        username: userId,
        status: "QUEUED" as const,
        level: 50,
        rank: "JONIN" as const,
      })),
      {
        userId: "caster",
        username: "Caster",
        isAi: true,
        level: 50,
        rank: "JONIN" as const,
      },
      {
        userId: "shared",
        username: "Shared",
        isAi: true,
        level: 50,
        rank: "JONIN" as const,
      },
    ]);
    await insertJutsus([
      {
        id: "preload-summon",
        name: "Summon",
        effects: [makeTag("summon", { aiId: "shared" })],
        target: "EMPTY_GROUND",
        range: 3,
      },
    ]);
    await client.insert(userJutsu).values({
      id: "preload-owned",
      userId: "caster",
      jutsuId: "preload-summon",
      equipped: true,
    });
    await insertDefaultAiProfile({ userId: "caster" });
    const reads = vi.spyOn(client.query.userData, "findMany");
    const waves = Array.from({ length: 5 }, (_, index) => ({
      aiIds: index === 2 ? ["caster", "shared"] : ["caster"],
      delayRounds: index ? 1 : 0,
    }));
    const { meta, coop } = await insertFightingDungeonRun({
      dungeonId: "preload-definition",
      battleId: "preload-battle",
      members,
      waves,
    });
    await client
      .insert(dungeonMember)
      .values(
        members.map((userId) => ({ runId: meta.runId, userId, activeUserId: userId })),
      );
    const result = await initiateBattle(
      {
        client,
        userIds: members,
        targetIds: waves.flatMap((wave) => wave.aiIds),
        coop,
      },
      "QUEST",
    );
    expect(result).toMatchObject({ success: true });
    // One participant query and one summon query, rather than a summon query per wave.
    expect(reads).toHaveBeenCalledTimes(2);
    const saved = (await client.query.battle.findFirst())!;
    const pending = saved.extraState.encounter!.pendingWaves;
    expect(pending).toHaveLength(4);
    const states = [saved.usersState, ...pending.map((wave) => wave.users)];
    for (const [index, users] of states.entries()) {
      expect(
        users.filter((user) => user.controllerId === "shared" && user.isSummonTemplate),
      ).toHaveLength(1);
      expect(
        users
          .filter((user) => user.isAi && !user.isSummon)
          .map((user) => user.controllerId),
      ).toEqual(waves[index]!.aiIds);
    }
  });
});
