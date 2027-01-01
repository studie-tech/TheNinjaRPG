import { describe, expect, it, vi } from "bun:test";
import { type SQL, sql } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import type { z } from "zod";
import { BLACKSTEEL_PROCTOR_AI_ID } from "@/drizzle/constants";
import { type UserData, village as villageTable } from "@/drizzle/schema";
import * as npcEquipment from "@/libs/characterSprites/npcEquipment";
import { sharedNpcPortraits } from "@/libs/characterSprites/sharedNpcPortraits";
import { getGlobeQuestGoals, getQuestNavigationPlacements } from "@/libs/mapLocations";
import { getNewTrackers } from "@/libs/quest";
import { resolveWorldActorAppearance } from "@/libs/rendering/world3d/actorAppearance";
import { travelRouter } from "@/server/api/routers/travel";
import { invalidateOverworldSectorPlacements } from "@/server/utils/caches/overworldSectorPlacements";
import * as sectorMaps from "@/server/utils/sectorMap";
import {
  MoveToObjective,
  ObjectiveTracker,
  QuestTracker,
} from "@/validators/objectives";
import { deferred } from "../../../../setup/deferred";
import { trackerQuest, trackerUser } from "../../../../setup/quest";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import { sectorMap } from "../../../../setup/sectorMap";

it("accepts an optional walking pace only on a valid movement arrival", () => {
  const input = travelRouter.moveInSector._def.inputs[0] as z.ZodType;
  const move = {
    curLongitude: 0,
    curLatitude: 0,
    longitude: 1,
    latitude: 0,
    sector: 1,
    level: 50,
    username: "hero",
    avatar: "https://example.com/avatar.png",
    avatarLight: "https://example.com/avatar.png",
  };
  expect(input.parse(move)).toEqual(move);
  for (const arrival of [
    { x: 1, z: 0 },
    { x: 1, z: 0, walking: true },
  ]) {
    expect(input.parse({ ...move, arrival })).toMatchObject({ arrival });
  }
  for (const arrival of [
    { x: 3, z: 0, walking: true },
    { x: 1, z: 0, walking: "true" },
  ])
    expect(input.safeParse({ ...move, arrival }).success).toBeFalse();
});

const SECTOR = 500;
const STALE_SECTOR = 10;
const dialect = new MySqlDialect();
const queryParams = (options: { where: SQL }) =>
  dialect.sqlToQuery(options.where).params;
/** `pool` lists each pool quest's hidden flag; staff build event quest givers hidden. */
const placement = (
  sector: number,
  isAi: boolean | null = true,
  pool: boolean[] = [],
) => ({
  id: `npc-${sector}`,
  questPool: pool.map((hidden, i) => ({ questId: `pool-${i}`, quest: { hidden } })),
  aiTemplateUserId: "npc",
  interactionType: "FRIENDLY",
  sectorType: "specific",
  locationType: "specific",
  sector,
  longitude: 4,
  latitude: 5,
  positionVersion: 1,
  aiTemplate:
    isAi === null
      ? null
      : {
          userId: "npc",
          username: "Keeper",
          isAi,
          avatar: "/npc.png",
          avatarLight: "/npc.png",
          curHealth: 100,
          maxHealth: 100,
          level: 10,
          rank: "JONIN",
        },
});

const makeCaller = (
  options: {
    status?: UserData["status"];
    placements?: ReturnType<typeof placement>[];
    waitForUser?: boolean;
    activeHistory?: unknown[];
    questData?: UserData["questData"];
    role?: UserData["role"];
    questPartyId?: string;
  } = {},
) => {
  const user = {
    userId: "viewer",
    status: options.status ?? "AWAKE",
    sector: SECTOR,
    villageId: null,
    rank: "JONIN",
    questData: options.questData ?? [],
    role: options.role ?? "USER",
    questPartyId: options.questPartyId ?? null,
  };
  const userGate = deferred<typeof user>();
  const findUser = vi.fn(() =>
    options.waitForUser ? userGate.promise : Promise.resolve(user),
  );
  const allSectorReadsStarted = deferred<void>();
  let readCount = 0;
  const read = <T>(result: (options: { where: SQL }) => T) =>
    vi.fn((query: { where: SQL }) => {
      if (++readCount === 7) allSectorReadsStarted.resolve();
      return Promise.resolve(result(query));
    });
  const users = read((query) => [
    {
      userId: `player-${queryParams(query)[0]}`,
      sector: queryParams(query)[0],
      status: "AWAKE",
      stealthActive: false,
      anbuSquad: null,
    },
  ]);
  const patrols = read(() => []);
  const village = read((query) => ({
    id: `village-${queryParams(query)[0]}`,
    sector: queryParams(query)[0],
    structures: [],
  }));
  const sector = read((query) => ({ sector: queryParams(query)[0], villageId: null }));
  const placements = read(() => options.placements ?? []);
  const wars = read(() => []);
  const battles = read(() => []);
  const history = vi.fn((query: { with?: { quest?: boolean } }) =>
    Promise.resolve(query.with?.quest ? (options.activeHistory ?? []) : []),
  );
  const caller = travelRouter.createCaller({
    userId: user.userId,
    drizzle: {
      query: {
        userData: {
          findFirst: findUser,
          findMany: (query: {
            where: SQL;
            columns?: { villageDutyStartedAt?: boolean };
          }) => (query.columns?.villageDutyStartedAt ? patrols(query) : users(query)),
        },
        village: { findFirst: village },
        sector: { findFirst: sector },
        war: { findMany: wars },
        overworldAiPlacement: { findMany: placements },
        questHistory: { findMany: history },
      },
      select: () => ({
        from: (table: unknown) => ({
          where: table === villageTable ? () => sql`(select 'home')` : battles,
        }),
      }),
    },
  } as never);
  return {
    caller,
    history,
    findUser,
    reads: { users, patrols, village, sector, placements, wars, battles },
    allSectorReadsStarted: allSectorReadsStarted.promise,
    releaseUser: () => userGate.resolve(user),
  };
};

const avatarLight =
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-thumbnail-b6b3f4d1f36b.png";
const proctor = {
  isAi: true,
  avatar: "",
  avatarLight,
  cosmeticSlots: [
    {
      slot: "HEAD",
      item: {
        slot: "HEAD",
        characterProfile: "headband",
        characterColor: "black" as const,
        characterMaterialColors: { secondary: "silver", cloth: "black" } as const,
      },
    },
  ],
};

it("publishes only the story cast's portrait and distinct outfit", async () => {
  const findMany = vi.fn(async () => [
    { userId: "default", ...proctor },
    { userId: "courier", avatar: "/courier.png", avatarLight: "/light.png" },
    {
      userId: BLACKSTEEL_PROCTOR_AI_ID,
      avatar: null,
      avatarLight,
      spriteWardrobe: null,
      items: [],
      cosmeticSlots: [
        {
          slot: "CHEST",
          item: {
            id: "private",
            slot: "CHEST",
            characterProfile: "tunic-aad010a02b",
            characterColor: "black",
          },
          variant: { characterColor: "red" },
        },
      ],
    },
  ]);
  const caller = travelRouter.createCaller({
    userId: "viewer",
    drizzle: { query: { userData: { findMany } } },
  } as never);
  const limiter = stubRateLimitTransport();
  const cast = await caller.getStoryCast().finally(() => limiter.mockRestore());
  expect(cast).toEqual({
    default: { avatar: avatarLight },
    courier: { avatar: "/courier.png" },
    [BLACKSTEEL_PROCTOR_AI_ID]: {
      avatar: avatarLight,
      spriteAppearance: expect.objectContaining({
        layers: expect.arrayContaining([
          expect.objectContaining({ slot: "CHEST", color: "red" }),
        ]),
      }),
    },
  });
  expect(JSON.stringify(cast)).not.toContain("private");
  expect(findMany).toHaveBeenCalledWith({
    where: expect.anything(),
    columns: { userId: true, avatar: true, avatarLight: true, spriteWardrobe: true },
    with: { cosmeticSlots: expect.anything(), items: expect.anything() },
  });
});

describe("travel.getSectorData query scheduling", () => {
  it.each([true, false])(
    "resolves outfits once per visible placement (published map=%s)",
    async (published) => {
      const group = {
        habitats: [],
        sectorList: [],
        spawnCount: 2,
        groupMin: 2,
        groupMax: 2,
      };
      const test = makeCaller({
        placements: [
          { ...placement(SECTOR), ...group },
          { ...placement(STALE_SECTOR), ...group },
          ...(published
            ? []
            : [{ ...placement(SECTOR), id: "sample", sectorType: "biome" }]),
        ],
      });
      const fetchMap = vi.spyOn(sectorMaps, "fetchPublishedSectorMap");
      const resolve = vi.spyOn(npcEquipment, "resolveNpcEquipment");
      try {
        if (published) fetchMap.mockResolvedValue(sectorMap(10, 10));
        else fetchMap.mockRejectedValue(new Error("Missing map"));
        const { overworldAis } = await test.caller.getSectorData({ sector: SECTOR });
        expect(overworldAis).toHaveLength(published ? 4 : 1);
        expect(resolve).toHaveBeenCalledTimes(1);
      } finally {
        fetchMap.mockRestore();
        resolve.mockRestore();
      }
    },
  );

  it("omits reproducible outfits from sector NPCs and preserves shared portrait overrides", async () => {
    const npc = placement(SECTOR);
    const shared = sharedNpcPortraits[0];
    const keeper = {
      ...npc.aiTemplate!,
      userId: shared.userId,
      avatar: shared.avatar,
      avatarLight: shared.avatarLight,
      cosmeticSlots: [
        {
          slot: "CHEST",
          item: { id: shared.itemId, slot: "CHEST", characterProfile: shared.profile },
        },
      ],
    };
    const test = makeCaller({
      placements: [
        { ...npc, aiTemplate: { ...npc.aiTemplate!, ...proctor } },
        { ...npc, id: "shared", aiTemplate: keeper },
      ],
    });
    const { overworldAis } = await test.caller.getSectorData({ sector: SECTOR });
    const [mapped, identified] = overworldAis;
    expect(mapped).not.toHaveProperty("spriteAppearance");
    const appearance = npcEquipment.resolveNpcEquipment(proctor);
    expect(appearance).toBeDefined();
    expect(resolveWorldActorAppearance(mapped!)).toEqual(appearance);
    expect(identified?.spriteAppearance).toEqual(
      npcEquipment.resolveNpcEquipment(keeper),
    );
    expect(identified?.spriteAppearance).toBeDefined();
  });

  it.each(["snapshot", "arrivals"] as const)(
    "projects cosmetic appearance without publishing its source rows for %s",
    async (view) => {
      const test = makeCaller();
      const participant = {
        userId: "cosmetic-player",
        username: "Cosmetic player",
        sector: SECTOR,
        status: "AWAKE",
        stealthActive: false,
        anbuSquad: null,
        items: [
          {
            id: "equipped-helmet",
            equipped: "HEAD",
            quantity: 1,
            item: { slot: "HEAD", characterProfile: "helmet" },
          },
        ],
        cosmeticSlots: [
          { slot: "HEAD", item: { slot: "HEAD", characterProfile: "mask" } },
        ],
      };
      test.reads.users.mockResolvedValue([participant]);
      const users =
        view === "snapshot"
          ? (await test.caller.getSectorData({ sector: SECTOR })).users
          : await test.caller.getSectorUsers({
              sector: SECTOR,
              userIds: [participant.userId],
            });
      const published = users.find((entry) => entry.userId === participant.userId);
      expect(published?.spriteAppearance?.layers).toContainEqual({
        slot: "HEAD",
        profile: "mask",
        color: "gray",
      });
      expect(published).not.toHaveProperty("items");
      expect(published).not.toHaveProperty("cosmeticSlots");
    },
  );

  it("starts all sector, global and quest-history reads before the authoritative user lookup finishes", async () => {
    const test = makeCaller({ waitForUser: true });
    const pending = test.caller.getSectorData({ sector: SECTOR });
    try {
      await test.allSectorReadsStarted;
      expect(test.findUser).toHaveBeenCalledTimes(1);
      expect(test.history).toHaveBeenCalledTimes(2);
      Object.values(test.reads).forEach((read) =>
        expect(read).toHaveBeenCalledTimes(1),
      );
    } finally {
      test.releaseUser();
    }
    await pending;
  });

  it.each(["AWAKE", "TRAVEL", "QUEUED"] as const)(
    "scouts while %s in an NPC-free window without quest placements",
    async (status) => {
      const test = makeCaller({ status });
      const result = await test.caller.getSectorData({ sector: SECTOR });
      expect(result.users.map((u) => u.userId)).toEqual([
        `player-${SECTOR}`,
        ...(status === "AWAKE" ? ["viewer"] : []),
      ]);
      expect(result.questPlacements).toEqual([]);
      expect(result.overworldAis).toEqual([]);
      expect(test.history).toHaveBeenCalledTimes(2);
      Object.values(test.reads).forEach((read) =>
        expect(read).toHaveBeenCalledTimes(1),
      );
    },
  );

  it.each([false, null])(
    "binds no quest placement when the placement's template is %s",
    async (isAi) => {
      const test = makeCaller({ placements: [placement(SECTOR, isAi)] });
      const result = await test.caller.getSectorData({ sector: SECTOR });
      expect(result.overworldAis).toEqual([]);
      expect(result.questPlacements).toEqual([]);
    },
  );

  it("loads both histories when an AI template can supply quest coordinates", async () => {
    const test = makeCaller({ placements: [placement(SECTOR)] });
    const result = await test.caller.getSectorData({ sector: SECTOR });
    expect(test.history).toHaveBeenCalledTimes(2);
    expect(test.history.mock.calls.filter(([query]) => query.with?.quest)).toHaveLength(
      1,
    );
    expect(result.overworldAis?.map((p) => p.npcPlacementId)).toEqual([
      `npc-${SECTOR}`,
    ]);
  });

  it.each([
    ["a player", "USER", [true, true], false],
    ["event staff", "EVENT", [true, true], true],
    ["a player once one quest is published", "USER", [true, false], true],
  ] as const)(
    "shows a quest giver with only hidden pool quests to %s: %s",
    async (_who, role, pool, shown) => {
      const test = makeCaller({
        role,
        placements: [placement(SECTOR, true, [...pool])],
      });
      const result = await test.caller.getSectorData({ sector: SECTOR });
      expect(result.overworldAis?.map((p) => p.npcPlacementId)).toEqual(
        shown ? [`npc-${SECTOR}`] : [],
      );
    },
  );

  it("hides an unbound unpublished quest giver when the viewer has a stale quest-team ID", async () => {
    const test = makeCaller({
      questPartyId: "party",
      placements: [placement(SECTOR, true, [true])],
    });
    const result = await test.caller.getSectorData({ sector: SECTOR });
    expect(result.overworldAis).toEqual([]);
  });

  it("keeps an unpublished quest giver for a player whose active quest points at it", async () => {
    const npc = placement(SECTOR, true, [true]);
    const objective = MoveToObjective.parse({
      id: "STARTING",
      task: "move_to_location",
      overworldPlacementId: npc.id,
      structureAssetId: "shrine",
    });
    const test = makeCaller({
      placements: [npc],
      questData: [
        QuestTracker.parse({
          id: "bound-quest",
          goals: [ObjectiveTracker.parse({ id: "STARTING" })],
        }),
      ],
      activeHistory: [
        {
          id: "history",
          questId: "bound-quest",
          questType: "mission",
          completed: 0,
          endAt: null,
          quest: {
            id: "bound-quest",
            questType: "mission",
            hidden: false,
            retryDelay: "none",
            consecutiveObjectives: true,
            content: { objectives: [objective], reward: {} },
          },
        },
      ],
    });
    const result = await test.caller.getSectorData({ sector: SECTOR });
    expect(result.overworldAis?.map((p) => p.npcPlacementId)).toEqual([npc.id]);
  });

  it("locates a walking dialogue without a landmark at the visible local NPC", async () => {
    const npc = placement(SECTOR);
    const guard = {
      id: "guard",
      task: "dialog",
      overworldPlacementId: npc.id,
      nextObjectiveId: [{ text: "Ask about the gate" }],
      journey: {
        label: "Find the guard",
        via: { sector: 2, longitude: 2, latitude: 2, label: "Meet the scouts" },
      },
    };
    const quest = trackerQuest("gate", [guard], "story", {
      consecutiveObjectives: true,
    });
    const user = trackerUser([quest], [], {
      sector: SECTOR,
      userId: "viewer",
      tutorialOn: false,
    });
    user.questData = getNewTrackers(user, [{ task: "any" }]).trackers;
    const { caller } = makeCaller({
      placements: [npc],
      questData: user.questData,
      activeHistory: user.userQuests,
    });
    const { questPlacements, overworldAis } = await caller.getSectorData({
      sector: SECTOR,
    });
    expect(questPlacements).toEqual([]);
    const stops = getQuestNavigationPlacements(SECTOR, questPlacements, overworldAis);
    expect(getGlobeQuestGoals(user, null, stops)).toMatchObject([
      { sector: SECTOR, tile: { col: npc.longitude, row: npc.latitude } },
    ]);
  });

  it("loads history for an AI in the neighboring window while withholding remote NPC actions", async () => {
    const neighbor = sectorMaps
      .buildSectorWindowLayout(SECTOR)
      .find((p) => p.sector !== SECTOR)!.sector;
    const test = makeCaller({ placements: [placement(neighbor)] });
    const result = await test.caller.getSectorData({ sector: SECTOR });
    expect(test.history).toHaveBeenCalledTimes(2);
    expect(result.overworldAis).toEqual([]);
  });

  it.each([false, true])(
    "preserves quest eligibility for a neighboring NPC (hidden=%s)",
    async (hidden) => {
      const neighbor = sectorMaps
        .buildSectorWindowLayout(SECTOR)
        .find((p) => p.sector !== SECTOR)!.sector;
      const npc = placement(neighbor);
      const objective = MoveToObjective.parse({
        id: "STARTING",
        task: "move_to_location",
        overworldPlacementId: npc.id,
        structureAssetId: "shrine",
      });
      const test = makeCaller({
        placements: [npc],
        questData: [
          QuestTracker.parse({
            id: "bound-quest",
            goals: [ObjectiveTracker.parse({ id: "STARTING" })],
          }),
        ],
        activeHistory: [
          {
            id: "history",
            questId: "bound-quest",
            questType: "mission",
            completed: 0,
            endAt: null,
            quest: {
              id: "bound-quest",
              questType: "mission",
              hidden,
              retryDelay: "none",
              consecutiveObjectives: true,
              content: { objectives: [objective], reward: {} },
            },
          },
        ],
      });
      const result = await test.caller.getSectorData({ sector: SECTOR });
      expect(result.questPlacements).toEqual(
        hidden
          ? []
          : [{ npcPlacementId: npc.id, sector: neighbor, longitude: 4, latitude: 5 }],
      );
      expect(result.overworldAis).toEqual([]);
    },
  );

  it("re-reads every sector-bound dataset after a crossing, keeping global and user reads once", async () => {
    const test = makeCaller({ placements: [placement(STALE_SECTOR)] });
    const result = await test.caller.getSectorData({ sector: STALE_SECTOR });
    expect(result.users.map((u) => u.userId)).toEqual([`player-${SECTOR}`, "viewer"]);
    expect(result.villageRevision).toEqual(expect.any(String));
    expect(result.sectorData?.sector).toBe(SECTOR);
    expect(result.overworldAis).toEqual([]);
    expect(test.history).toHaveBeenCalledTimes(2);
    for (const read of [
      test.reads.users,
      test.reads.patrols,
      test.reads.village,
      test.reads.sector,
    ]) {
      expect(read).toHaveBeenCalledTimes(2);
    }
    // Both windows filter the one cached placement listing.
    for (const read of [test.reads.wars, test.reads.battles, test.reads.placements])
      expect(read).toHaveBeenCalledTimes(1);
    expect(
      test.reads.sector.mock.calls.map(([query]) => queryParams(query)[0]),
    ).toEqual([STALE_SECTOR, SECTOR]);
  });

  it("resolves quest-bound NPCs from authoritative placements after a crossing", async () => {
    const test = makeCaller({ placements: [placement(SECTOR)] });
    const result = await test.caller.getSectorData({ sector: STALE_SECTOR });
    expect(test.history).toHaveBeenCalledTimes(2);
    expect(result.overworldAis?.map((p) => p.npcPlacementId)).toEqual([
      `npc-${SECTOR}`,
    ]);
  });

  it.each(["ASLEEP", "HOSPITALIZED", "BATTLE"] as const)(
    "discards speculative data while %s without retrying a stale sector",
    async (status) => {
      const test = makeCaller({
        status,
        placements: [placement(SECTOR), placement(STALE_SECTOR)],
      });
      expect(await test.caller.getSectorData({ sector: STALE_SECTOR })).toEqual({
        users: [],
        villageRevision: null,
        sectorData: null,
        warData: null,
        overworldAis: [],
        questPlacements: [],
      });
      expect(test.history).toHaveBeenCalledTimes(2);
      expect(test.reads.sector).toHaveBeenCalledTimes(1);
    },
  );
  it("serves later polls from the cached placements until a placement write invalidates them", async () => {
    const test = makeCaller({ placements: [placement(SECTOR)] });
    await test.caller.getSectorData({ sector: SECTOR });
    await test.caller.getSectorData({ sector: SECTOR });
    expect(test.reads.placements).toHaveBeenCalledTimes(1);
    expect(test.reads.placements.mock.calls[0]?.[0]).not.toHaveProperty(
      "with.aiTemplate.with.spriteAnimationBindings",
    );
    await invalidateOverworldSectorPlacements();
    const result = await test.caller.getSectorData({ sector: SECTOR });
    expect(test.reads.placements).toHaveBeenCalledTimes(2);
    expect(result.overworldAis?.map((p) => p.npcPlacementId)).toEqual([
      `npc-${SECTOR}`,
    ]);
  });

  it("keeps quest coordinates of specific placements outside the sector window private", async () => {
    const window = new Set(
      sectorMaps.buildSectorWindowLayout(SECTOR).map((p) => p.sector),
    );
    const remote = [...Array(2000).keys()].find((sector) => !window.has(sector))!;
    const npc = placement(remote);
    const objective = MoveToObjective.parse({
      id: "STARTING",
      task: "move_to_location",
      overworldPlacementId: npc.id,
      structureAssetId: "shrine",
    });
    const test = makeCaller({
      placements: [npc],
      questData: [
        QuestTracker.parse({
          id: "bound-quest",
          goals: [ObjectiveTracker.parse({ id: "STARTING" })],
        }),
      ],
      activeHistory: [
        {
          id: "history",
          questId: "bound-quest",
          questType: "mission",
          completed: 0,
          endAt: null,
          quest: {
            id: "bound-quest",
            questType: "mission",
            hidden: false,
            retryDelay: "none",
            consecutiveObjectives: true,
            content: { objectives: [objective], reward: {} },
          },
        },
      ],
    });
    const result = await test.caller.getSectorData({ sector: SECTOR });
    expect(result.questPlacements).toEqual([]);
    expect(result.overworldAis).toEqual([]);
  });
});
