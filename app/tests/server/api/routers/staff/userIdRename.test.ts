import { beforeEach, expect, it } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  OPENAI_REPORT_EMBEDDING_MODEL,
  REPORT_EMBEDDING_DIMENSIONS,
  STARTING_REPUTATION_POINTS,
} from "@/drizzle/constants";
import {
  adClick,
  auctionOffer,
  bloodline,
  dataBattleTurnOrder,
  economyDaily,
  farmPlot,
  gameAsset,
  huntingProgress,
  huntingReceipt,
  huntingSession,
  kessenDeck,
  kessenMatch,
  kessenNpcProgress,
  kessenProgress,
  notification,
  paypalSubscription,
  petSpecies,
  rankedUserRewards,
  recruitReferral,
  storeEntitlementRevocation,
  storeEntitlementState,
  storePurchase,
  storePurchaseTransfer,
  storeUserIdAlias,
  title,
  userCraftingRecipe,
  userData,
  userDevice,
  userHome,
  userLiveActivity,
  userPet,
  userPushPreference,
  userReport,
  userReportEmbedding,
  userSkill,
  userTitle,
  village,
  warehouseLog,
  warKill,
} from "@/drizzle/schema";
import { huntingVictoryReceipt } from "@/libs/hunting/contracts";
import { selectPlayerTurnOrder } from "@/queries/balance";
import { petsRouter } from "@/server/api/routers/pets";
import { pushRouter } from "@/server/api/routers/push";
import { registerRouter } from "@/server/api/routers/register";
import { staffRouter } from "@/server/api/routers/staff";
import { deleteUser } from "@/server/utils/accountDeletion/deleteUserData";
import { invalidateCharacterSceneCatalog } from "@/server/utils/caches/characterSceneCatalog";
import { reconcileFederalStatuses } from "@/server/utils/purchases/federalStatus";
import {
  extendStoreSubscription,
  grantStorePurchase,
  revokeFederalStatus,
  transferStorePurchases,
} from "@/server/utils/purchases/grant";
import { canonicalStoreUserId } from "@/server/utils/purchases/storeIdentity";
import { initialPetSpecies } from "../../../../libs/pets/helpers/species";
import {
  insertPetSpecies,
  insertUserPets,
  insertUsers,
} from "../../../../setup/factories";
import { huntingBattleState } from "../../../../setup/hunting";
import {
  characterInput,
  insertRegistrationContent,
} from "../../../../setup/registration";
import { beforeStatements, failStatements } from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

/**
 * Apple ledger row owned by its buyer. Receipt dates stay with each test: a receipt without
 * `grantedAt` is still pending.
 */
const storeReceipt = (
  receipt: Omit<
    typeof storePurchase.$inferInsert,
    "id" | "originalUserId" | "store" | "rawData"
  > &
    Partial<Pick<typeof storePurchase.$inferInsert, "originalUserId">>,
) => ({
  id: nanoid(),
  originalUserId: receipt.userId,
  store: "APPLE" as const,
  rawData: {},
  ...receipt,
});

const STAFF = "rename-staff";
const OLD_USER_ID = "rename-old-user";
const NEW_USER_ID = "rename-new-user";
const registerAgain = async (userId: string, tag: string, username: string) => {
  await insertRegistrationContent(tag, STAFF);
  const caller = await callerFor(registerRouter, userId);
  return caller.createCharacter(
    characterInput({
      username,
      recruiter_userid: null,
      bloodlineId: `${tag}-bloodline`,
    }),
  );
};

describeWithDatabase("staff user-id rename", () => {
  beforeEach(async () => {
    await resetTables(
      gameAsset,
      economyDaily,
      userCraftingRecipe,
      userSkill,
      farmPlot,
      rankedUserRewards,
      warKill,
      recruitReferral,
      petSpecies,
      huntingSession,
      huntingProgress,
      huntingReceipt,
      adClick,
      kessenDeck,
      kessenMatch,
      kessenProgress,
      kessenNpcProgress,
      auctionOffer,
      bloodline,
      dataBattleTurnOrder,
      notification,
      userReportEmbedding,
      userReport,
      userLiveActivity,
      userPushPreference,
      userDevice,
      userHome,
      userPet,
      userTitle,
      title,
      storeEntitlementRevocation,
      storeEntitlementState,
      storePurchaseTransfer,
      storeUserIdAlias,
      storePurchase,
      paypalSubscription,
      userData,
      village,
      warehouseLog,
    );
    await invalidateCharacterSceneCatalog();
    await insertPetSpecies(initialPetSpecies);
    await insertUsers([
      { userId: STAFF, username: "Terriator", role: "OWNER" },
      { userId: OLD_USER_ID, username: "rename-target", role: "USER" },
    ]);
  });

  it.each(["rename", "delete"] as const)(
    "preserves battle history while unlinking the old participant ID on %s",
    async (operation) => {
      const database = await getTestDatabase();
      await database.insert(dataBattleTurnOrder).values([
        {
          battleId: "started-first",
          periodStart: 0,
          battleType: "COMBAT",
          firstUserId: OLD_USER_ID,
          secondUserId: "opponent",
          winner: 1,
        },
        {
          battleId: "started-second",
          periodStart: 0,
          battleType: "COMBAT",
          firstUserId: "opponent",
          secondUserId: OLD_USER_ID,
          winner: 2,
        },
      ]);
      if (operation === "rename") {
        const caller = await callerFor(staffRouter, STAFF);
        expect(
          (await caller.updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }))
            .success,
        ).toBe(true);
      } else await deleteUser(database, OLD_USER_ID);
      expect(await selectPlayerTurnOrder(database, OLD_USER_ID)).toEqual([]);
      expect(await selectPlayerTurnOrder(database, NEW_USER_ID)).toHaveLength(
        operation === "rename" ? 2 : 0,
      );
      expect(await selectPlayerTurnOrder(database, "opponent")).toHaveLength(2);
      expect(await database.query.dataBattleTurnOrder.findMany()).toHaveLength(2);
    },
  );

  it.each(["rename", "delete"] as const)(
    "keeps village Warehouse history while unlinking the old ID on %s",
    async (operation) => {
      const database = await getTestDatabase();
      await database.insert(warehouseLog).values(
        [OLD_USER_ID, "neighbour"].map((userId) => ({
          id: `log-${userId}`,
          villageId: "leaf",
          userId,
          itemId: "ore",
          type: "DEPOSIT" as const,
          quantity: 5,
          createdAt: new Date(),
        })),
      );
      if (operation === "rename") {
        const caller = await callerFor(staffRouter, STAFF);
        expect(
          (await caller.updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }))
            .success,
        ).toBe(true);
      } else await deleteUser(database, OLD_USER_ID);
      const owners = Object.fromEntries(
        (await database.select().from(warehouseLog)).map((row) => [row.id, row.userId]),
      );
      expect(owners).toEqual({
        [`log-${OLD_USER_ID}`]: operation === "rename" ? NEW_USER_ID : null,
        "log-neighbour": "neighbour",
      });
    },
  );

  it.each(["rename", "delete"] as const)(
    "keeps hunting state and ad clicks aligned with character %s",
    async (operation) => {
      const database = await getTestDatabase();
      await database.insert(huntingSession).values({
        userId: OLD_USER_ID,
        id: "hunt-session",
        habitatId: "forest",
        contractId: "boar",
        sector: 1,
        startedAt: new Date(),
      });
      await database
        .insert(huntingProgress)
        .values({ userId: OLD_USER_ID, contractId: "boar", used: 1 });
      await database.insert(huntingReceipt).values({
        userId: OLD_USER_ID,
        battleId: "hunt",
        contractId: "boar",
        createdAt: new Date(),
        result: huntingVictoryReceipt(huntingBattleState(), "hunt", "Won"),
      });
      await database.insert(adClick).values({
        id: "ad-click",
        clickId: "gclid-rename",
        clickIdType: "gclid",
        ipHash: "ip-hash",
        userId: OLD_USER_ID,
        adUserDataConsent: "granted",
      });
      if (operation === "rename") {
        const caller = await callerFor(staffRouter, STAFF);
        expect(
          (await caller.updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }))
            .success,
        ).toBe(true);
      } else await deleteUser(database, OLD_USER_ID);
      for (const table of [huntingSession, huntingProgress, huntingReceipt, adClick]) {
        expect(
          await database.select().from(table).where(eq(table.userId, OLD_USER_ID)),
        ).toHaveLength(0);
        expect(
          await database.select().from(table).where(eq(table.userId, NEW_USER_ID)),
        ).toHaveLength(operation === "rename" ? 1 : 0);
      }
    },
  );

  it.each(["rename", "delete"] as const)(
    "keeps Kessen decks, matches and progress aligned with character %s",
    async (operation) => {
      const database = await getTestDatabase();
      await database.insert(kessenDeck).values({
        id: "kessen-deck",
        userId: OLD_USER_ID,
        name: "Deck",
        leaderItemId: "kessen-leader",
        cards: [{ itemId: "kessen-card", count: 2 }],
      });
      await database.insert(kessenMatch).values({
        id: "kessen-match",
        userId: OLD_USER_ID,
        npcKey: "lemu",
        tier: "GENIN",
        engineVersion: 1,
        seed: "seed",
        state: {},
      });
      await database.insert(kessenProgress).values({
        userId: OLD_USER_ID,
        academy: {},
        seenKeywords: [],
        npcWinsToday: {},
      });
      await database
        .insert(kessenNpcProgress)
        .values({ userId: OLD_USER_ID, npcKey: "lemu", wins: 1 });
      if (operation === "rename") {
        const caller = await callerFor(staffRouter, STAFF);
        expect(
          (await caller.updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }))
            .success,
        ).toBe(true);
      } else await deleteUser(database, OLD_USER_ID);
      for (const table of [
        kessenDeck,
        kessenMatch,
        kessenProgress,
        kessenNpcProgress,
      ]) {
        expect(
          await database.select().from(table).where(eq(table.userId, OLD_USER_ID)),
        ).toHaveLength(0);
        expect(
          await database.select().from(table).where(eq(table.userId, NEW_USER_ID)),
        ).toHaveLength(operation === "rename" ? 1 : 0);
      }
    },
  );

  it("refuses a player who takes the owner's username after the owner leaves it", async () => {
    const database = await getTestDatabase();
    await database
      .update(userData)
      .set({ username: "FormerOwner" })
      .where(eq(userData.userId, STAFF));
    await insertUsers([{ userId: "squatter", username: "Terriator", role: "USER" }]);
    const caller = await callerFor(staffRouter, "squatter");
    expect(
      await caller.updateUserId({ userId: OLD_USER_ID, newUserId: "squatter-alt" }),
    ).toMatchObject({ success: false });
    expect(
      await database.query.userData.findFirst({
        where: eq(userData.userId, OLD_USER_ID),
      }),
    ).toBeDefined();
    expect(await database.query.storeUserIdAlias.findFirst()).toBeUndefined();
  });

  it("rejects renaming a character that does not exist", async () => {
    const database = await getTestDatabase();
    const caller = await callerFor(staffRouter, STAFF);
    expect(
      await caller.updateUserId({
        userId: "missing-character",
        newUserId: NEW_USER_ID,
      }),
    ).toEqual({ success: false, message: "User not found" });
    expect(await database.query.storeUserIdAlias.findFirst()).toBeUndefined();
  });

  it("rejects a character ID change during hunting combat", async () => {
    const database = await getTestDatabase();
    await database
      .update(userData)
      .set({ status: "BATTLE", battleId: "hunt" })
      .where(eq(userData.userId, OLD_USER_ID));
    await database.insert(huntingSession).values({
      userId: OLD_USER_ID,
      id: "hunt-session",
      habitatId: "forest",
      contractId: "boar",
      sector: 1,
      battleId: "hunt",
      startedAt: new Date(),
    });
    const caller = await callerFor(staffRouter, STAFF);
    expect(
      (await caller.updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }))
        .success,
    ).toBe(false);
    expect((await database.query.huntingSession.findFirst())?.userId).toBe(OLD_USER_ID);
    expect(await database.query.storeUserIdAlias.findFirst()).toBeUndefined();
  });

  it("moves fixed-term offer ownership and acceptance when an account ID changes", async () => {
    const database = await getTestDatabase();
    await database.insert(auctionOffer).values({
      id: "rename-offer",
      ownerId: OLD_USER_ID,
      accepterId: OLD_USER_ID,
      offerType: "REQUEST",
      requestedItemId: "ore",
      requestedQuantity: 10,
      ryo: 300,
    });
    const caller = await callerFor(staffRouter, STAFF);
    expect(
      (await caller.updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }))
        .success,
    ).toBe(true);
    expect((await database.select().from(auctionOffer))[0]).toMatchObject({
      ownerId: NEW_USER_ID,
      accepterId: NEW_USER_ID,
    });
  });

  it("moves home styles and visibility when an account ID changes", async () => {
    const database = await getTestDatabase();
    const roomStyles = [{ room: "main", paint: "sage", floor: "slate" }] as const;
    await database
      .insert(userHome)
      .values({ userId: OLD_USER_ID, isPublic: true, roomStyles: [...roomStyles] });
    const caller = await callerFor(staffRouter, STAFF);
    expect(
      (await caller.updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }))
        .success,
    ).toBe(true);
    expect(
      await database.query.userHome.findFirst({
        where: eq(userHome.userId, NEW_USER_ID),
      }),
    ).toMatchObject({ isPublic: true, roomStyles: [...roomStyles] });
    expect(
      await database.query.userHome.findFirst({
        where: eq(userHome.userId, OLD_USER_ID),
      }),
    ).toBeUndefined();
  });

  it("moves skills, farms, ranked rewards, war records, referrals and student links to the new id", async () => {
    const database = await getTestDatabase();
    await insertUsers([
      { userId: "student", senseiId: OLD_USER_ID, recruiterId: OLD_USER_ID },
      { userId: "recruiter" },
    ]);
    await database
      .insert(userSkill)
      .values({ id: "skill", userId: OLD_USER_ID, skillId: "tree" });
    await database
      .insert(farmPlot)
      .values({ id: "plot", userId: OLD_USER_ID, slotIndex: 0 });
    await database
      .insert(rankedUserRewards)
      .values({ id: "reward", userId: OLD_USER_ID, seasonId: "s", division: "Wood" });
    await database.insert(warKill).values([
      {
        id: "kill",
        warId: "w",
        killerId: OLD_USER_ID,
        victimId: "student",
        killerVillageId: "a",
        victimVillageId: "b",
      },
      {
        id: "death",
        warId: "w",
        killerId: "student",
        victimId: OLD_USER_ID,
        killerVillageId: "b",
        victimVillageId: "a",
      },
    ]);
    await database.insert(recruitReferral).values([
      {
        recruitUserId: OLD_USER_ID,
        recruiterId: "recruiter",
        isEligible: true,
        eligibilityReason: "IP_NOT_SHARED",
      },
      {
        recruitUserId: "student",
        recruiterId: OLD_USER_ID,
        isEligible: true,
        eligibilityReason: "IP_NOT_SHARED",
      },
    ]);
    const caller = await callerFor(staffRouter, STAFF);
    expect(
      (await caller.updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }))
        .success,
    ).toBe(true);
    for (const table of [userSkill, farmPlot, rankedUserRewards]) {
      expect(await database.select().from(table)).toEqual([
        expect.objectContaining({ userId: NEW_USER_ID }),
      ]);
    }
    expect(await database.select().from(warKill)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "kill", killerId: NEW_USER_ID }),
        expect.objectContaining({ id: "death", victimId: NEW_USER_ID }),
      ]),
    );
    expect(await database.select().from(recruitReferral)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          recruitUserId: NEW_USER_ID,
          recruiterId: "recruiter",
        }),
        expect.objectContaining({ recruitUserId: "student", recruiterId: NEW_USER_ID }),
      ]),
    );
    expect(
      await database.query.userData.findFirst({
        where: eq(userData.userId, "student"),
      }),
    ).toMatchObject({
      senseiId: NEW_USER_ID,
      recruiterId: NEW_USER_ID,
    });
  });

  it("preserves a ready companion and its owner's progression across relinking and retry", async () => {
    const database = await getTestDatabase();
    const pet = {
      id: "rename-companion",
      userId: OLD_USER_ID,
      name: "Companion",
      speciesId: "pet-species-1",
      paletteIndex: 2,
      characteristicIndex: 3,
      auraIndex: 4,
      rank: 2,
      artRank: 2,
      experience: 8000,
      offence: 120,
      defence: 130,
      strength: 140,
      speed: 150,
      intelligence: 160,
      willpower: 170,
      avatar: "https://example.com/rename-companion.webp",
      avatarFacing: "right",
      spawnPosition: "LEFT",
      aiRules: [{ conditions: [], action: { type: "end_turn", description: "Wait" } }],
      includeDefaultRules: false,
      generationStatus: "READY",
      revision: 7,
    } satisfies typeof userPet.$inferInsert;
    await Promise.all([
      insertUserPets([
        pet,
        { ...pet, id: "staff-companion", userId: STAFF },
        { ...pet, id: "parked-companion", storedExperience: 80 },
      ]),
      database
        .update(userData)
        .set({
          rank: "GENIN",
          petExperience: 125,
          petAcquisitions: 3,
          activePetId: pet.id,
          petSlots: 2,
        })
        .where(eq(userData.userId, OLD_USER_ID)),
    ]);
    const before = await (await callerFor(petsRouter, OLD_USER_ID)).getPet();
    if (!before.pet) throw new Error("Companion not found before rename");
    const staffPet = await database.query.userPet.findFirst({
      where: eq(userPet.userId, STAFF),
    });
    const caller = await callerFor(staffRouter, STAFF);
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(
        caller.updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }),
      ).resolves.toMatchObject({ success: true });
      const [after, oldPets, owner, unchangedStaffPet] = await Promise.all([
        (await callerFor(petsRouter, NEW_USER_ID)).getPet(),
        database.query.userPet.findMany({ where: eq(userPet.userId, OLD_USER_ID) }),
        database.query.userData.findFirst({
          columns: { petExperience: true, petAcquisitions: true },
          where: eq(userData.userId, NEW_USER_ID),
        }),
        database.query.userPet.findFirst({ where: eq(userPet.userId, STAFF) }),
      ]);
      expect(after.pet).toEqual({ ...before.pet, userId: NEW_USER_ID });
      expect(after.unusedExperience).toBe(125);
      expect(after.activePetId).toBe(pet.id);
      expect(after.slots).toBe(2);
      expect(after.pets).toHaveLength(2);
      expect(after.pets.find((entry) => entry.id === "parked-companion")).toMatchObject(
        { userId: NEW_USER_ID, storedExperience: 80 },
      );
      expect(owner).toEqual({ petExperience: 125, petAcquisitions: 3 });
      expect(oldPets).toEqual([]);
      expect(unchangedStaffPet).toEqual(staffPet);
    }
    await deleteUser(database, NEW_USER_ID);
    expect(
      await database.query.userPet.findFirst({ where: eq(userPet.id, pet.id) }),
    ).toBeUndefined();
    expect(
      await database.query.userPet.findFirst({ where: eq(userPet.userId, STAFF) }),
    ).toEqual(staffPet);
  });

  it("finishes companion and counter moves when a partial rename is retried", async () => {
    const database = await getTestDatabase();
    const flow = { day: "2026-03-01", source: "Votes", reps: 2, silver: 0, events: 1 };
    await database.insert(economyDaily).values({ ...flow, userId: OLD_USER_ID });
    await insertUserPets([
      { id: "retry-companion", userId: OLD_USER_ID, name: "Companion" },
    ]);
    await expect(
      callerForDatabase(
        staffRouter,
        STAFF,
        failStatements(database, userPet),
      ).updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }),
    ).rejects.toThrow("Statement failed on purpose");
    expect(
      await database.query.userData.findFirst({
        where: eq(userData.userId, NEW_USER_ID),
      }),
    ).toBeDefined();
    expect(
      (
        await database.query.userPet.findFirst({
          where: eq(userPet.id, "retry-companion"),
        })
      )?.userId,
    ).toBe(OLD_USER_ID);
    expect(await database.query.economyDaily.findMany()).toEqual([
      { ...flow, userId: OLD_USER_ID },
    ]);
    await expect(
      (await callerFor(staffRouter, STAFF)).updateUserId({
        userId: OLD_USER_ID,
        newUserId: NEW_USER_ID,
      }),
    ).resolves.toMatchObject({ success: true });
    expect(
      (
        await database.query.userPet.findFirst({
          where: eq(userPet.id, "retry-companion"),
        })
      )?.userId,
    ).toBe(NEW_USER_ID);
    expect(await database.query.economyDaily.findMany()).toEqual([
      { ...flow, userId: NEW_USER_ID },
    ]);
    expect(
      await database.query.userPet.findMany({ where: eq(userPet.userId, OLD_USER_ID) }),
    ).toEqual([]);
  });

  it("retains rename intent without moving ownership when the character claim fails, then retries", async () => {
    const database = await getTestDatabase();
    await insertUserPets([
      { id: "claim-companion", userId: OLD_USER_ID, name: "Companion" },
    ]);
    await database
      .insert(title)
      .values({ id: "claim-title", name: "Private title", legacyOwnerId: OLD_USER_ID });
    await database
      .insert(userTitle)
      .values({ userId: OLD_USER_ID, titleId: "claim-title" });
    await database.insert(huntingSession).values({
      userId: OLD_USER_ID,
      id: "hunt-session",
      habitatId: "forest",
      contractId: "boar",
      sector: 1,
      startedAt: new Date(),
    });
    await database
      .insert(huntingProgress)
      .values({ userId: OLD_USER_ID, contractId: "boar", used: 1 });
    await database.insert(huntingReceipt).values({
      userId: OLD_USER_ID,
      battleId: "hunt",
      contractId: "boar",
      createdAt: new Date(),
      result: huntingVictoryReceipt(huntingBattleState(), "hunt", "Won"),
    });
    await expect(
      callerForDatabase(
        staffRouter,
        STAFF,
        failStatements(database, userData),
      ).updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }),
    ).rejects.toThrow("Statement failed on purpose");
    expect(await database.query.storeUserIdAlias.findFirst()).toMatchObject({
      oldUserId: OLD_USER_ID,
      newUserId: NEW_USER_ID,
    });
    const ownership = [
      userData,
      userPet,
      userTitle,
      huntingSession,
      huntingProgress,
      huntingReceipt,
    ];
    for (const table of ownership) {
      expect(
        await database.select().from(table).where(eq(table.userId, OLD_USER_ID)),
      ).toHaveLength(1);
      expect(
        await database.select().from(table).where(eq(table.userId, NEW_USER_ID)),
      ).toHaveLength(0);
    }
    expect((await database.query.title.findFirst())?.legacyOwnerId).toBe(OLD_USER_ID);
    expect(
      (
        await (
          await callerFor(staffRouter, STAFF)
        ).updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID })
      ).success,
    ).toBe(true);
    for (const table of ownership) {
      expect(
        await database.select().from(table).where(eq(table.userId, OLD_USER_ID)),
      ).toHaveLength(0);
      expect(
        await database.select().from(table).where(eq(table.userId, NEW_USER_ID)),
      ).toHaveLength(1);
    }
    expect((await database.query.title.findFirst())?.legacyOwnerId).toBe(NEW_USER_ID);
  });

  it("closes permanent offers before deleting their owner's inventory", async () => {
    const database = await getTestDatabase();
    await database.insert(auctionOffer).values({
      id: "deleted-offer",
      ownerId: OLD_USER_ID,
      offerType: "REQUEST",
      requestedItemId: "ore",
      requestedQuantity: 10,
      ryo: 300,
    });
    await deleteUser(database, OLD_USER_ID);
    expect((await database.select().from(auctionOffer))[0]?.status).toBe("CANCELLED");
    expect(
      await database.select().from(userData).where(eq(userData.userId, OLD_USER_ID)),
    ).toHaveLength(0);
  });

  it("moves learned recipes on rename and removes only the deleted player's recipes", async () => {
    const database = await getTestDatabase();
    await database.insert(userCraftingRecipe).values([
      { userId: OLD_USER_ID, itemId: "bow" },
      { userId: STAFF, itemId: "bow" },
    ]);
    const owners = () =>
      database.select({ userId: userCraftingRecipe.userId }).from(userCraftingRecipe);
    const caller = await callerFor(staffRouter, STAFF);
    expect(
      (await caller.updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }))
        .success,
    ).toBe(true);
    expect(await owners()).toContainEqual({ userId: NEW_USER_ID });
    await deleteUser(database, NEW_USER_ID);
    expect(await owners()).toEqual([{ userId: STAFF }]);
  });

  it("moves collected titles and private labels on rename and removes only the deleted account's titles", async () => {
    const database = await getTestDatabase();
    const effects = [{ type: "increaseregeneration" as const, power: 7 }];
    await database.insert(title).values([
      { id: "rename-title", name: "Public Title", effects },
      { id: "rename-private-title", name: "Private Label", legacyOwnerId: OLD_USER_ID },
    ]);
    await database.insert(userTitle).values([
      { userId: OLD_USER_ID, titleId: "rename-title", effects },
      { userId: OLD_USER_ID, titleId: "rename-private-title" },
      { userId: STAFF, titleId: "rename-title", effects },
    ]);
    await database
      .update(userData)
      .set({ activeTitleId: "rename-private-title" })
      .where(eq(userData.userId, OLD_USER_ID));
    const caller = await callerFor(staffRouter, STAFF);
    expect(
      (await caller.updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }))
        .success,
    ).toBe(true);
    expect(
      await database.query.userTitle.findMany({
        where: eq(userTitle.userId, OLD_USER_ID),
      }),
    ).toHaveLength(0);
    const owned = await database.query.userTitle.findMany({
      where: eq(userTitle.userId, NEW_USER_ID),
    });
    expect(owned).toHaveLength(2);
    expect(owned.find((entry) => entry.titleId === "rename-title")?.effects).toEqual(
      effects,
    );
    expect(
      (
        await database.query.title.findFirst({
          where: eq(title.id, "rename-private-title"),
        })
      )?.legacyOwnerId,
    ).toBe(NEW_USER_ID);
    expect(
      (
        await database.query.userData.findFirst({
          where: eq(userData.userId, NEW_USER_ID),
        })
      )?.activeTitleId,
    ).toBe("rename-private-title");
    await deleteUser(database, NEW_USER_ID);
    expect(
      (await database.query.userTitle.findMany()).map((entry) => entry.userId),
    ).toEqual([STAFF]);
    expect((await database.query.title.findMany()).map((entry) => entry.id)).toEqual([
      "rename-title",
    ]);
  });

  it("removes stored moderation summaries for a deleted reporter or reported user", async () => {
    const database = await getTestDatabase();
    await database.insert(userReport).values(
      [
        { id: "reported", reportedUserId: OLD_USER_ID, reason: "Reported user" },
        { id: "reporter", reporterUserId: OLD_USER_ID, reason: "Reporter" },
        { id: "retained", reason: "Other users' report" },
      ].map((report) => ({
        ...report,
        system: "comment",
        infraction: {},
        aiInterpretation: "Moderation summary",
      })),
    );
    const embedding = sql`TO_VECTOR(${JSON.stringify(Array(REPORT_EMBEDDING_DIMENSIONS).fill(1))})`;
    await database.insert(userReportEmbedding).values(
      ["reported", "reporter", "retained"].map((reportId) => ({
        reportId,
        model: OPENAI_REPORT_EMBEDDING_MODEL,
        embedding,
      })),
    );
    await deleteUser(database, OLD_USER_ID);
    expect((await database.select().from(userReport)).map((row) => row.id)).toEqual([
      "retained",
    ]);
    expect(
      (await database.select().from(userReportEmbedding)).map((row) => row.reportId),
    ).toEqual(["retained"]);
  });

  it("reserves every retired alias against later reuse", async () => {
    const database = await getTestDatabase();
    await insertUsers([{ userId: "rename-other-user", username: "rename-other" }]);
    const caller = await callerFor(staffRouter, STAFF);
    await expect(
      caller.updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }),
    ).resolves.toMatchObject({ success: true });
    await database.insert(notification).values({
      userId: "rename-other-user",
      content: "must roll back",
    });
    await expect(
      caller.updateUserId({
        userId: "rename-other-user",
        newUserId: OLD_USER_ID,
      }),
    ).resolves.toEqual({
      success: false,
      message: "UserId was previously used and is reserved",
    });
    const [unchangedUser, unchangedNotification] = await Promise.all([
      database.query.userData.findFirst({
        where: eq(userData.userId, "rename-other-user"),
      }),
      database.query.notification.findFirst({
        where: eq(notification.userId, "rename-other-user"),
      }),
    ]);
    expect(unchangedUser).toBeDefined();
    expect(unchangedNotification?.userId).toBe("rename-other-user");
  });

  it("deletes push bearer state and tombstones the retained store ledger", async () => {
    const database = await getTestDatabase();
    await Promise.all([
      database.insert(userDevice).values({
        id: nanoid(),
        userId: OLD_USER_ID,
        platform: "ios",
        token: `push-${nanoid()}`,
        widgetToken: `widget-${nanoid()}`,
      }),
      database.insert(userPushPreference).values({
        id: nanoid(),
        userId: OLD_USER_ID,
        category: "system",
        enabled: true,
      }),
      database.insert(userLiveActivity).values({
        id: nanoid(),
        userId: OLD_USER_ID,
        activityId: nanoid(),
        kind: "training",
        pushToken: nanoid(),
        endsAt: new Date(Date.now() + 60_000),
      }),
      database.insert(storePurchase).values(
        storeReceipt({
          userId: OLD_USER_ID,
          transactionId: "deleted-user-ledger",
          productId: "tnr_reps_tier1",
          reputationPoints: 8,
          acceptedAt: new Date(),
          grantedAt: new Date(),
          purchasedAt: new Date(),
        }),
      ),
    ]);

    await deleteUser(database, OLD_USER_ID);
    const [devices, preferences, activities, ledger, alias] = await Promise.all([
      database.query.userDevice.findMany({
        where: eq(userDevice.userId, OLD_USER_ID),
      }),
      database.query.userPushPreference.findMany({
        where: eq(userPushPreference.userId, OLD_USER_ID),
      }),
      database.query.userLiveActivity.findMany({
        where: eq(userLiveActivity.userId, OLD_USER_ID),
      }),
      database.query.storePurchase.findFirst({
        where: eq(storePurchase.transactionId, "deleted-user-ledger"),
      }),
      database.query.storeUserIdAlias.findFirst({
        where: eq(storeUserIdAlias.oldUserId, OLD_USER_ID),
      }),
    ]);
    expect(devices).toEqual([]);
    expect(preferences).toEqual([]);
    expect(activities).toEqual([]);
    expect(ledger).toBeDefined();
    expect(alias?.newUserId).toMatch(/^__tnr_deleted_store_user__:/);
    await expect(
      grantStorePurchase(database, {
        userId: OLD_USER_ID,
        transactionId: "deleted-user-retry",
        productId: "tnr_reps_tier1",
        store: "APPLE",
        isSandbox: false,
        purchasedAt: new Date(),
        raw: {},
      }),
    ).resolves.toEqual({ status: "ignored", reason: "Deleted user" });
    // Recorded, not delivered: the ledger keeps what the identity paid for while it has
    // no character, and a returning one derives its tier from it.
    const retryReceipt = await database.query.storePurchase.findFirst({
      columns: { userId: true, acceptedAt: true, grantedAt: true },
      where: eq(storePurchase.transactionId, "deleted-user-retry"),
    });
    expect(retryReceipt).toMatchObject({ userId: OLD_USER_ID, grantedAt: null });
    expect(retryReceipt?.acceptedAt).not.toBeNull();
    await expect(
      extendStoreSubscription(database, {
        userId: OLD_USER_ID,
        store: "APPLE",
        productId: "tnr_federal_gold",
        expirationAt: new Date(Date.now() + 86_400_000),
        transactionId: "delayed-deleted-extension",
        isSandbox: false,
      }),
    ).resolves.toBeUndefined();
  });

  it("refuses device registration after the game account is deleted", async () => {
    const database = await getTestDatabase();
    await deleteUser(database, OLD_USER_ID);
    const caller = await callerFor(pushRouter, OLD_USER_ID);

    await expect(
      caller.registerDevice({ token: "a".repeat(64), platform: "ios" }),
    ).resolves.toEqual({
      success: false,
      message: "Character no longer exists",
      widgetToken: null,
    });
    expect(
      await database.query.userDevice.findMany({
        where: eq(userDevice.userId, OLD_USER_ID),
      }),
    ).toEqual([]);
  });

  it("refuses preference and Live Activity writes after account deletion", async () => {
    const database = await getTestDatabase();
    await deleteUser(database, OLD_USER_ID);
    const caller = await callerFor(pushRouter, OLD_USER_ID);

    await expect(
      caller.setPreference({ category: "system", enabled: false }),
    ).resolves.toEqual({ success: false, message: "Character no longer exists" });
    await expect(
      caller.registerActivity({
        activityId: "deleted-activity",
        kind: "training",
        pushToken: "c".repeat(64),
        endsAt: new Date(Date.now() + 60_000),
      }),
    ).resolves.toEqual({ success: false, message: "Character no longer exists" });
    await expect(
      caller.endActivity({ activityId: "deleted-activity" }),
    ).resolves.toEqual({ success: false, message: "Character no longer exists" });
    const [preferences, activities] = await Promise.all([
      database.query.userPushPreference.findMany({
        where: eq(userPushPreference.userId, OLD_USER_ID),
      }),
      database.query.userLiveActivity.findMany({
        where: eq(userLiveActivity.userId, OLD_USER_ID),
      }),
    ]);
    expect(preferences).toEqual([]);
    expect(activities).toEqual([]);
  });

  it("lets a deleted identity with no store history make another character", async () => {
    // The ordinary "delete my character and start over" flow. It leaves the player signed
    // into the same Clerk session, so a tombstone they can never clear would lock them out
    // of the game permanently, with no way back short of a new email address.
    const database = await getTestDatabase();
    await deleteUser(database, OLD_USER_ID);
    const created = await registerAgain(OLD_USER_ID, "reclaim", "Restarted");
    expect(created.success).toBe(true);
    const reborn = await database.query.userData.findFirst({
      columns: { userId: true, earnedExperience: true },
      where: eq(userData.userId, OLD_USER_ID),
    });
    expect(reborn?.userId).toBe(OLD_USER_ID);
    // New characters earn their experience through the Academy Trials.
    expect(reborn?.earnedExperience).toBe(0);
  });

  it("lets a deleted identity with store history make another character, and its subscription follows", async () => {
    // Deleting a character forfeits what it was granted, but the identity is still the
    // subscriber's: receipts are kept, each is idempotent by transactionId, and the tier an
    // active subscription pays for belongs on whichever character the identity has now.
    const database = await getTestDatabase();
    const purchasedAt = new Date();
    await database.insert(storePurchase).values([
      storeReceipt({
        userId: OLD_USER_ID,
        transactionId: "reps-spent-before-deletion",
        productId: "tnr_reps_tier1",
        reputationPoints: 8,
        acceptedAt: purchasedAt,
        grantedAt: purchasedAt,
        purchasedAt,
      }),
      storeReceipt({
        userId: OLD_USER_ID,
        transactionId: "gold-still-paid-for",
        productId: "tnr_federal_gold",
        federalStatus: "GOLD",
        acceptedAt: purchasedAt,
        grantedAt: purchasedAt,
        purchasedAt,
        expiresAt: new Date(purchasedAt.getTime() + 20 * 24 * 60 * 60 * 1000),
      }),
    ]);
    await deleteUser(database, OLD_USER_ID);
    const created = await registerAgain(OLD_USER_ID, "registration", "Reborn");
    expect(created.success).toBe(true);
    const [reborn, alias] = await Promise.all([
      database.query.userData.findFirst({
        columns: { federalStatus: true, reputationPoints: true },
        where: eq(userData.userId, OLD_USER_ID),
      }),
      database.query.storeUserIdAlias.findFirst({
        where: eq(storeUserIdAlias.oldUserId, OLD_USER_ID),
      }),
    ]);
    expect(alias).toBeUndefined();
    // Settled at registration, and the hourly reconcile agrees.
    expect(reborn?.federalStatus).toBe("GOLD");
    await reconcileFederalStatuses(database);
    const reconciled = await database.query.userData.findFirst({
      columns: { federalStatus: true },
      where: eq(userData.userId, OLD_USER_ID),
    });
    expect(reconciled?.federalStatus).toBe("GOLD");
    // The consumable went to the character that is gone; a new one starts from scratch.
    expect(reborn?.reputationPoints).toBe(STARTING_REPUTATION_POINTS);
  });

  const DAY = 86_400_000;

  it("records a renewal that lands while the character is gone, and the new character inherits it", async () => {
    // The old period ends and the store bills the next one between the deletion and the
    // new character. Dropping that renewal would leave the returning subscriber with
    // nothing live until the period after, while still being billed.
    const database = await getTestDatabase();
    const now = Date.now();
    await database.insert(storePurchase).values(
      storeReceipt({
        userId: OLD_USER_ID,
        transactionId: "period-before-deletion",
        productId: "tnr_federal_gold",
        federalStatus: "GOLD",
        acceptedAt: new Date(now - 20 * DAY),
        grantedAt: new Date(now - 20 * DAY),
        purchasedAt: new Date(now - 20 * DAY),
        expiresAt: new Date(now - 1),
      }),
    );
    await deleteUser(database, OLD_USER_ID);
    await expect(
      grantStorePurchase(database, {
        userId: OLD_USER_ID,
        transactionId: "renewal-in-window",
        productId: "tnr_federal_gold",
        store: "APPLE",
        isSandbox: false,
        purchasedAt: new Date(now),
        expiresAt: new Date(now + 30 * DAY),
        raw: {},
      }),
    ).resolves.toEqual({ status: "ignored", reason: "Deleted user" });
    // A billing extension for that period lands in the window as well, and so does a
    // consumable whose purchase the store completed late.
    await extendStoreSubscription(database, {
      userId: OLD_USER_ID,
      store: "APPLE",
      productId: "tnr_federal_gold",
      transactionId: "renewal-in-window",
      expirationAt: new Date(now + 46 * DAY),
      isSandbox: false,
    });
    await expect(
      grantStorePurchase(database, {
        userId: OLD_USER_ID,
        transactionId: "reps-in-window",
        productId: "tnr_reps_tier1",
        store: "APPLE",
        isSandbox: false,
        purchasedAt: new Date(now),
        raw: {},
      }),
    ).resolves.toEqual({ status: "ignored", reason: "Deleted user" });
    const created = await registerAgain(OLD_USER_ID, "renewal-window", "Renewed");
    expect(created.success).toBe(true);
    // Settled at registration: the tier is there before any reconcile runs, and the
    // consumable nobody received is delivered to the character that exists.
    const [reborn, renewal] = await Promise.all([
      database.query.userData.findFirst({
        columns: { federalStatus: true, reputationPoints: true },
        where: eq(userData.userId, OLD_USER_ID),
      }),
      database.query.storePurchase.findFirst({
        columns: { userId: true, grantedAt: true, expiresAt: true },
        where: eq(storePurchase.transactionId, "renewal-in-window"),
      }),
    ]);
    expect(reborn?.federalStatus).toBe("GOLD");
    expect(reborn?.reputationPoints).toBe(STARTING_REPUTATION_POINTS + 8);
    expect(renewal?.userId).toBe(OLD_USER_ID);
    expect(renewal?.grantedAt).not.toBeNull();
    expect(renewal?.expiresAt).toEqual(new Date(now + 46 * DAY));
  });

  it("keeps an expiry that lands while the character is gone from vouching for the new one", async () => {
    // The mirror image: a period the store ended in the window must stay ended, or the
    // returning character would be handed a tier that was cancelled or refunded.
    const database = await getTestDatabase();
    const now = Date.now();
    await database.insert(storePurchase).values(
      storeReceipt({
        userId: OLD_USER_ID,
        transactionId: "ended-in-window",
        productId: "tnr_federal_gold",
        federalStatus: "GOLD",
        acceptedAt: new Date(now - 20 * DAY),
        grantedAt: new Date(now - 20 * DAY),
        purchasedAt: new Date(now - 20 * DAY),
        expiresAt: new Date(now + 10 * DAY),
      }),
    );
    await deleteUser(database, OLD_USER_ID);
    // A revocation without a transaction id resolves to the deleted character's id, not the
    // tombstone.
    await revokeFederalStatus(database, OLD_USER_ID, {
      eventId: "expiry-window",
      occurredAt: new Date(now),
      productId: "tnr_federal_gold",
      store: "APPLE",
      isSandbox: false,
    });
    const created = await registerAgain(OLD_USER_ID, "expiry-window", "Lapsed");
    expect(created.success).toBe(true);
    const [reborn, ended] = await Promise.all([
      database.query.userData.findFirst({
        columns: { federalStatus: true },
        where: eq(userData.userId, OLD_USER_ID),
      }),
      database.query.storePurchase.findFirst({
        columns: { revokedAt: true },
        where: eq(storePurchase.transactionId, "ended-in-window"),
      }),
    ]);
    expect(reborn?.federalStatus).toBe("NONE");
    expect(ended?.revokedAt).not.toBeNull();
  });

  it("still retries a purchase for an identity that has not registered yet", async () => {
    // The store SDK is signed in before the character exists, so a missing recipient
    // without a tombstone is "not yet", and RevenueCat's retry is what delivers it.
    const database = await getTestDatabase();
    await expect(
      grantStorePurchase(database, {
        userId: "not-yet-registered",
        transactionId: nanoid(),
        productId: "tnr_reps_tier1",
        store: "APPLE",
        isSandbox: false,
        purchasedAt: new Date(),
        raw: {},
      }),
    ).rejects.toThrow(/No user not-yet-registered/);
  });

  it("moves a transfer to an identity that deleted its character, and the receipts wait for it", async () => {
    const database = await getTestDatabase();
    const now = Date.now();
    await insertUsers([{ userId: "transfer-source", username: "transfer-src" }]);
    await Promise.all([
      database.insert(storePurchase).values(
        storeReceipt({
          userId: "transfer-source",
          transactionId: "moves-to-deleted",
          productId: "tnr_federal_gold",
          federalStatus: "GOLD",
          acceptedAt: new Date(now - 5 * DAY),
          grantedAt: new Date(now - 5 * DAY),
          purchasedAt: new Date(now - 5 * DAY),
          expiresAt: new Date(now + 25 * DAY),
        }),
      ),
      database
        .update(userData)
        .set({ federalStatus: "GOLD" })
        .where(eq(userData.userId, "transfer-source")),
    ]);
    await deleteUser(database, OLD_USER_ID);
    await transferStorePurchases(database, {
      eventId: "transfer-to-deleted",
      fromUserIds: ["transfer-source"],
      toUserIds: [OLD_USER_ID],
      store: "APPLE",
      isSandbox: false,
      occurredAt: new Date(now),
    });
    const [moved, source] = await Promise.all([
      database.query.storePurchase.findFirst({
        columns: { userId: true },
        where: eq(storePurchase.transactionId, "moves-to-deleted"),
      }),
      database.query.userData.findFirst({
        columns: { federalStatus: true },
        where: eq(userData.userId, "transfer-source"),
      }),
    ]);
    // The source stops vouching now; the receipt is under the identity that owns it.
    expect(moved?.userId).toBe(OLD_USER_ID);
    expect(source?.federalStatus).toBe("NONE");
    const created = await registerAgain(OLD_USER_ID, "transfer-window", "Received");
    expect(created.success).toBe(true);
    const reborn = await database.query.userData.findFirst({
      columns: { federalStatus: true },
      where: eq(userData.userId, OLD_USER_ID),
    });
    expect(reborn?.federalStatus).toBe("GOLD");
  });

  it("resolves a renamed id to the deleted identity rather than its tombstone", async () => {
    // A receipt or a delayed webhook naming the old id still belongs to the identity the
    // rename moved it to, deleted or not, and registration takes only the tombstone.
    const database = await getTestDatabase();
    await database.insert(storeUserIdAlias).values({
      oldUserId: "old-clerk-id",
      newUserId: OLD_USER_ID,
      updatedAt: new Date(),
    });
    await deleteUser(database, OLD_USER_ID);
    await expect(canonicalStoreUserId(database, "old-clerk-id")).resolves.toBe(
      OLD_USER_ID,
    );
    await expect(canonicalStoreUserId(database, OLD_USER_ID)).resolves.toBe(
      OLD_USER_ID,
    );
    const created = await registerAgain(OLD_USER_ID, "renamed-window", "Rerouted");
    expect(created.success).toBe(true);
    const [rename, tombstone] = await Promise.all([
      database.query.storeUserIdAlias.findFirst({
        columns: { newUserId: true },
        where: eq(storeUserIdAlias.oldUserId, "old-clerk-id"),
      }),
      database.query.storeUserIdAlias.findFirst({
        where: eq(storeUserIdAlias.oldUserId, OLD_USER_ID),
      }),
    ]);
    expect(rename?.newUserId).toBe(OLD_USER_ID);
    expect(tombstone).toBeUndefined();
  });

  it("settles on a retry that finds the tombstone already gone", async () => {
    // The first attempt died between removing the tombstone and settling. Store history
    // is what triggers settlement, so the retry still delivers and re-derives.
    const database = await getTestDatabase();
    const now = Date.now();
    await database.insert(storePurchase).values([
      storeReceipt({
        userId: OLD_USER_ID,
        transactionId: "gold-across-retry",
        productId: "tnr_federal_gold",
        federalStatus: "GOLD",
        acceptedAt: new Date(now - DAY),
        grantedAt: new Date(now - DAY),
        purchasedAt: new Date(now - DAY),
        expiresAt: new Date(now + 29 * DAY),
      }),
      storeReceipt({
        userId: OLD_USER_ID,
        transactionId: "reps-across-retry",
        productId: "tnr_reps_tier1",
        reputationPoints: 8,
        acceptedAt: new Date(now),
        purchasedAt: new Date(now),
      }),
    ]);
    await deleteUser(database, OLD_USER_ID);
    await database
      .delete(storeUserIdAlias)
      .where(eq(storeUserIdAlias.oldUserId, OLD_USER_ID));
    const created = await registerAgain(OLD_USER_ID, "retry-window", "Retried");
    expect(created.success).toBe(true);
    const reborn = await database.query.userData.findFirst({
      columns: { federalStatus: true, reputationPoints: true },
      where: eq(userData.userId, OLD_USER_ID),
    });
    expect(reborn?.federalStatus).toBe("GOLD");
    expect(reborn?.reputationPoints).toBe(STARTING_REPUTATION_POINTS + 8);
  });

  it("settles pending receipts when a retry finds the character already created", async () => {
    const database = await getTestDatabase();
    const before = await database.query.userData.findFirst({
      columns: { reputationPoints: true },
      where: eq(userData.userId, OLD_USER_ID),
    });
    await database.insert(storePurchase).values(
      storeReceipt({
        userId: OLD_USER_ID,
        transactionId: "reps-pending-on-retry",
        productId: "tnr_reps_tier1",
        reputationPoints: 8,
        acceptedAt: new Date(),
        purchasedAt: new Date(),
      }),
    );
    await expect(
      registerAgain(OLD_USER_ID, "retry-existing", "Existing"),
    ).resolves.toEqual({
      success: false,
      message: "Character already created for this account",
    });
    const after = await database.query.userData.findFirst({
      columns: { reputationPoints: true },
      where: eq(userData.userId, OLD_USER_ID),
    });
    expect(after?.reputationPoints).toBe((before?.reputationPoints ?? 0) + 8);
  });

  it("lets a deleted PayPal subscriber's tier follow onto the new character", async () => {
    // PayPal rows survive deletion just as store receipts do, so the same settlement
    // derives the tier from them.
    const database = await getTestDatabase();
    await database.insert(paypalSubscription).values({
      id: nanoid(),
      createdById: OLD_USER_ID,
      affectedUserId: OLD_USER_ID,
      subscriptionId: nanoid(),
      federalStatus: "SILVER",
      status: "ACTIVE",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await deleteUser(database, OLD_USER_ID);
    const created = await registerAgain(OLD_USER_ID, "paypal-window", "Paypaler");
    expect(created.success).toBe(true);
    const reborn = await database.query.userData.findFirst({
      columns: { federalStatus: true },
      where: eq(userData.userId, OLD_USER_ID),
    });
    expect(reborn?.federalStatus).toBe("SILVER");
  });

  it("gives deletion durable ownership before cleanup and refuses a concurrent rename", async () => {
    const database = await getTestDatabase();
    await database.insert(notification).values({
      userId: OLD_USER_ID,
      content: "deletion barrier",
    });
    // Mid-cleanup, the tombstone is already down, so a rename refuses at once.
    const deleting = beforeStatements(database, notification, [
      async () => {
        const marker = await database.query.storeUserIdAlias.findFirst({
          where: eq(storeUserIdAlias.oldUserId, OLD_USER_ID),
        });
        expect(marker?.newUserId).toMatch(/^__tnr_deleted_store_user__:/);
        await expect(
          callerForDatabase(staffRouter, STAFF, database).updateUserId({
            userId: OLD_USER_ID,
            newUserId: NEW_USER_ID,
          }),
        ).resolves.toEqual({
          success: false,
          message: "UserId is being deleted and cannot be renamed",
        });
      },
    ]);
    await deleteUser(deleting, OLD_USER_ID);
    const [oldUser, renamedUser, marker] = await Promise.all([
      database.query.userData.findFirst({
        where: eq(userData.userId, OLD_USER_ID),
      }),
      database.query.userData.findFirst({
        where: eq(userData.userId, NEW_USER_ID),
      }),
      database.query.storeUserIdAlias.findFirst({
        where: eq(storeUserIdAlias.oldUserId, OLD_USER_ID),
      }),
    ]);
    expect(oldUser).toBeUndefined();
    expect(renamedUser).toBeUndefined();
    expect(marker?.newUserId).toMatch(/^__tnr_deleted_store_user__:/);
  });

  it("refuses to move an identity that a deletion claimed between its check and its write", async () => {
    const database = await getTestDatabase();
    // The rename has passed its check; the deletion lands whole before its alias write
    // and keeps the row.
    const renaming = beforeStatements(database, storeUserIdAlias, [
      () => deleteUser(database, OLD_USER_ID),
    ]);
    await expect(
      callerForDatabase(staffRouter, STAFF, renaming).updateUserId({
        userId: OLD_USER_ID,
        newUserId: NEW_USER_ID,
      }),
    ).resolves.toEqual({
      success: false,
      message: "UserId is being deleted and cannot be renamed",
    });
    const [alias, moved] = await Promise.all([
      database.query.storeUserIdAlias.findFirst({
        where: eq(storeUserIdAlias.oldUserId, OLD_USER_ID),
      }),
      database.query.userData.findFirst({
        where: eq(userData.userId, NEW_USER_ID),
      }),
    ]);
    expect(alias?.newUserId).toMatch(/^__tnr_deleted_store_user__:/);
    expect(moved).toBeUndefined();
  });

  it("refuses to delete an identity that a rename has already claimed", async () => {
    const database = await getTestDatabase();
    // The rename's first statement has landed; whatever else it has moved so far, the
    // identity is its to finish.
    await database.insert(storeUserIdAlias).values({
      oldUserId: OLD_USER_ID,
      newUserId: NEW_USER_ID,
      updatedAt: new Date(),
    });
    await expect(deleteUser(database, OLD_USER_ID)).rejects.toThrow(
      /is being renamed and cannot be deleted/,
    );
    const [alias, user] = await Promise.all([
      database.query.storeUserIdAlias.findFirst({
        where: eq(storeUserIdAlias.oldUserId, OLD_USER_ID),
      }),
      database.query.userData.findFirst({
        columns: { userId: true },
        where: eq(userData.userId, OLD_USER_ID),
      }),
    ]);
    expect(alias?.newUserId).toBe(NEW_USER_ID);
    expect(user?.userId).toBe(OLD_USER_ID);
  });

  it("answers a failed rename only after its other moves have landed", async () => {
    const database = await getTestDatabase();
    await database
      .insert(notification)
      .values({ userId: OLD_USER_ID, content: "rename" });
    // Hold every account statement back, so the account move is still in flight when the
    // notification move fails
    const pause = () => new Promise((resolve) => setTimeout(resolve, 150));
    const slowAccount = beforeStatements(database, userData, Array(6).fill(pause));
    await expect(
      callerForDatabase(
        staffRouter,
        STAFF,
        failStatements(slowAccount, notification),
      ).updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }),
    ).rejects.toThrow();
    const moved = await database.query.userData.findFirst({
      columns: { userId: true },
      where: eq(userData.userId, NEW_USER_ID),
    });
    expect(moved?.userId).toBe(NEW_USER_ID);
  });

  it("leaves its intent behind when a write fails, and finishes when run again", async () => {
    const database = await getTestDatabase();
    await Promise.all([
      database.insert(storeEntitlementState).values({
        id: nanoid(),
        userId: OLD_USER_ID,
        store: "APPLE",
        revokedThrough: new Date(),
      }),
      database.insert(storePurchaseTransfer).values({
        id: nanoid(),
        eventId: nanoid(),
        sourceUserId: OLD_USER_ID,
        destinationUserId: "some-owner",
        store: "APPLE",
        transferredAt: new Date(),
      }),
      database.insert(notification).values({ userId: OLD_USER_ID, content: "rename" }),
    ]);
    const caller = await callerFor(staffRouter, STAFF);
    await expect(
      callerForDatabase(
        staffRouter,
        STAFF,
        failStatements(database, notification),
      ).updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }),
    ).rejects.toThrow();
    // The alias is the durable intent; whatever else moved or did not, the second run
    // picks the rename up from there.
    const intent = await database.query.storeUserIdAlias.findFirst({
      where: eq(storeUserIdAlias.oldUserId, OLD_USER_ID),
    });
    expect(intent?.newUserId).toBe(NEW_USER_ID);
    await expect(
      caller.updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }),
    ).resolves.toEqual({ success: true, message: "UserId updated", userPatch: {} });
    const [oldUser, newUser, entitlement, transfer, message] = await Promise.all([
      database.query.userData.findFirst({
        columns: { userId: true },
        where: eq(userData.userId, OLD_USER_ID),
      }),
      database.query.userData.findFirst({
        columns: { userId: true },
        where: eq(userData.userId, NEW_USER_ID),
      }),
      database.query.storeEntitlementState.findFirst({
        columns: { userId: true },
        where: eq(storeEntitlementState.store, "APPLE"),
      }),
      database.query.storePurchaseTransfer.findFirst({
        columns: { sourceUserId: true },
        where: eq(storePurchaseTransfer.destinationUserId, "some-owner"),
      }),
      database.query.notification.findFirst({
        columns: { userId: true },
        where: eq(notification.content, "rename"),
      }),
    ]);
    expect(oldUser).toBeUndefined();
    expect(newUser?.userId).toBe(NEW_USER_ID);
    expect(entitlement?.userId).toBe(NEW_USER_ID);
    expect(transfer?.sourceUserId).toBe(NEW_USER_ID);
    expect(message?.userId).toBe(NEW_USER_ID);
  });

  it("routes a delayed webhook carrying the retired id to the renamed user", async () => {
    const database = await getTestDatabase();
    const caller = await callerFor(staffRouter, STAFF);
    await expect(
      caller.updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID }),
    ).resolves.toEqual({ success: true, message: "UserId updated", userPatch: {} });

    await expect(
      grantStorePurchase(database, {
        userId: OLD_USER_ID,
        transactionId: nanoid(),
        productId: "tnr_reps_tier1",
        store: "APPLE",
        isSandbox: false,
        purchasedAt: new Date(),
        raw: {},
      }),
    ).resolves.toMatchObject({ status: "granted" });

    const [renamed, receipt] = await Promise.all([
      database.query.userData.findFirst({
        columns: { reputationPoints: true },
        where: eq(userData.userId, NEW_USER_ID),
      }),
      database.query.storePurchase.findFirst({
        columns: { userId: true, originalUserId: true },
      }),
    ]);
    expect(renamed?.reputationPoints).toBeGreaterThan(0);
    expect(receipt).toEqual({
      userId: NEW_USER_ID,
      originalUserId: NEW_USER_ID,
    });
  });

  it("repairs and grants a duplicate pending receipt left on the retired id", async () => {
    const database = await getTestDatabase();
    const caller = await callerFor(staffRouter, STAFF);
    await caller.updateUserId({ userId: OLD_USER_ID, newUserId: NEW_USER_ID });
    const renamedBefore = await database.query.userData.findFirst({
      columns: { reputationPoints: true },
      where: eq(userData.userId, NEW_USER_ID),
    });
    const transactionId = nanoid();
    const purchasedAt = new Date();
    await database.insert(storePurchase).values(
      storeReceipt({
        userId: OLD_USER_ID,
        transactionId,
        productId: "tnr_reps_tier1",
        reputationPoints: 8,
        acceptedAt: new Date(),
        purchasedAt,
      }),
    );

    await expect(
      grantStorePurchase(database, {
        userId: OLD_USER_ID,
        transactionId,
        productId: "tnr_reps_tier1",
        store: "APPLE",
        isSandbox: false,
        purchasedAt,
        raw: {},
      }),
    ).resolves.toMatchObject({ status: "granted" });
    const [renamedAfter, receipt] = await Promise.all([
      database.query.userData.findFirst({
        columns: { reputationPoints: true },
        where: eq(userData.userId, NEW_USER_ID),
      }),
      database.query.storePurchase.findFirst({
        columns: { userId: true, originalUserId: true, grantedAt: true },
        where: eq(storePurchase.transactionId, transactionId),
      }),
    ]);
    expect(renamedAfter?.reputationPoints).toBe(
      (renamedBefore?.reputationPoints ?? 0) + 8,
    );
    expect(receipt).toMatchObject({
      userId: NEW_USER_ID,
      originalUserId: NEW_USER_ID,
    });
    expect(receipt?.grantedAt).toBeInstanceOf(Date);
  });
});
