import { expect } from "bun:test";
import { huntingHabitat, huntingSession, sectorMap } from "@/drizzle/schema";
import { huntingRouter } from "@/routers/hunting";
import {
  type HuntingBattleState,
  type HuntingHabitatContent,
  huntingContractSchema,
} from "@/validators/hunting";
import { callerForDatabase, getTestDatabase } from "./testDatabase";

/** Valid contract fixture with one guaranteed material and one optional bonus drop. */
export const huntingContract = () =>
  huntingContractSchema.parse({
    id: "contract",
    name: "Forest boar",
    aiId: "enemy",
    rank: "D RANK",
    difficulty: "Easy",
    enabled: true,
    sectors: [1],
    preparationSeconds: 10,
    hunts: 3,
    cooldownSeconds: 60,
    experience: 50,
    rewards: [
      { itemId: "hide", quantity: 2, chance: 100 },
      { itemId: "tusk", quantity: 1, chance: 50 },
    ],
  });
/** Enabled habitat whose contract and encounter location belong to the same sector. */
export const huntingHabitatContent = (): HuntingHabitatContent => ({
  name: "Forest",
  description: "Forest wildlife",
  enabled: true,
  sectors: [1],
  contracts: [huntingContract()],
});
/** Complete preloaded settlement data, including the session/progress CAS versions. */
export const huntingBattleState = (): HuntingBattleState => ({
  userId: "hunter",
  sessionId: "session",
  sessionVersion: 0,
  habitatId: "forest",
  contract: huntingContract(),
  used: 0,
  progressVersion: 0,
  huntingExperience: 123,
  materialNames: { hide: "Boar hide", tusk: "Boar tusk" },
  materialStacks: { hide: 1, tusk: 10 },
});

/** Minimal traversable published-map content with the spawn anchor used by admission. */
export const huntingMap =
  (): import("@/libs/sector-map/types").NormalizedSectorMap => ({
    formatVersion: 1,
    sector: 1,
    name: "Forest",
    width: 1,
    height: 1,
    tiles: [
      {
        x: 0,
        y: 0,
        terrain: "ground",
        walkCost: 1,
        blocked: false,
        zone: "wilderness",
        battleBiome: "ground",
      },
    ],
    objects: [],
    anchors: [{ key: "spawn.default", x: 0, y: 0 }],
    exits: [],
  });

/** The `forest` habitat and the published map of its sector. */
export const insertHuntingWorld = async (content = huntingHabitatContent()) => {
  const db = await getTestDatabase();
  await db
    .insert(huntingHabitat)
    .values({ id: "forest", content, updatedAt: new Date() });
  await db.insert(sectorMap).values({
    id: "map",
    sector: 1,
    name: "Forest",
    width: 1,
    height: 1,
    status: "PUBLISHED",
    normalizedJson: huntingMap(),
  });
};

/** `hunter` accepts `contract`, and its preparation time has already passed. */
export const acceptReadySession = async () => {
  const db = await getTestDatabase();
  const hunter = callerForDatabase(huntingRouter, "hunter", db);
  expect(
    (
      await hunter.accept({
        habitatId: "forest",
        contractId: "contract",
        version: null,
      })
    ).success,
  ).toBe(true);
  await db.update(huntingSession).set({ readyAt: new Date(0) });
  const session = (await db.query.huntingSession.findFirst())!;
  return { db, hunter, id: session.id, version: session.version };
};

/** One published home range for a physical hunt, with a clear path off the spawn. */
export const huntingRange = () => {
  const map = huntingMap();
  map.sector = 337;
  map.width = map.height = 16;
  map.tiles = Array.from({ length: map.width * map.height }, (_, i) => ({
    ...map.tiles[0]!,
    x: i % map.width,
    y: Math.floor(i / map.width),
  }));
  const contract = {
    ...huntingContract(),
    id: "EP6flvqlRxgu3kvLjAC8d",
    name: "Rust Ferret",
    aiId: "R9JRTtK3cZubEWUMbEkfL",
    sectors: [map.sector],
  };
  return { map, contract };
};
