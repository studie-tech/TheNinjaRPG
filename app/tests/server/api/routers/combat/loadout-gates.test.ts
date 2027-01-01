import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq, sql } from "drizzle-orm";
import type { BattleType } from "@/drizzle/constants";
import {
  aiProfile,
  battle,
  item,
  itemLoadout,
  jutsu,
  jutsuEquipLimit,
  jutsuLoadout,
  userData,
  userItem,
  userJutsu,
} from "@/drizzle/schema";
import { battleJutsuGateFailure } from "@/libs/jutsuRequirements";
import { effectiveMasteries } from "@/libs/mastery";
import { Pusher } from "@/libs/pusher";
import { fetchBattleEssentials } from "@/queries/combat";
import { combatRouter } from "@/server/api/routers/combat";
import { jutsuRouter } from "@/server/api/routers/jutsu";
import { ActionEndTurn, AiRule } from "@/validators/ai";
import {
  insertSnapshotLobby,
  loadCombatant,
  preloadLobby,
} from "../../../../libs/combat/helpers/preload";
import { storedBattle } from "../../../../setup/battles";
import {
  insertDefaultAiProfile,
  insertItems,
  insertJutsus,
  insertUserItems,
  insertUsers,
} from "../../../../setup/factories";
import { equipLimitFixture } from "../../../../setup/jutsuEquipLimits";
import { beforeStatements } from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const USER = "lobby-gates-user";
const BATTLE = "lobby-gates-battle";
const VALID = Array.from({ length: 15 }, (_, index) => `valid-${index}`);
const LOCKED = ["element-locked", "wrong-bloodline", "hidden"];

/** Locked jutsu first so, without the shared gates, they take three of the 15 slots. */
const seedJutsu = async () => {
  const db = await getTestDatabase();
  await insertJutsus(
    [
      { id: "element-locked", elementClassification: "Fire" as const },
      {
        id: "wrong-bloodline",
        bloodlineId: "other-bloodline",
        jutsuType: "BLOODLINE" as const,
      },
      { id: "hidden", hidden: true },
      { id: "level-locked", requiredLevel: 100 },
      { id: "weapon-locked", jutsuWeapon: "SWORD" as const },
      { id: "mastery-locked", requiredNinjutsuMastery: 500 },
      ...VALID.map((id) => ({ id })),
    ].map((row) => ({ ...row, requiredRank: "GENIN" as const })),
  );
  const ids = [...LOCKED, "level-locked", "weapon-locked", "mastery-locked", ...VALID];
  await db.insert(userJutsu).values(
    ids.map((jutsuId) => ({
      id: `owned-${jutsuId}`,
      userId: USER,
      jutsuId,
      equipped: false,
    })),
  );
  await db
    .insert(jutsuLoadout)
    .values({ id: "gates", userId: USER, jutsuIds: [...LOCKED, ...VALID] });
};

/** The combatant exactly as battle initiation receives it, with every owned jutsu equipped. */
const rawUser = async (onlyEquipped: boolean) => {
  const db = await getTestDatabase();
  const essentials = await fetchBattleEssentials(db);
  const raw = await loadCombatant(db, USER, essentials, {
    applyReskins: false,
    unequippedJutsus: !onlyEquipped,
  });
  return { raw, essentials };
};

const processFor = async (battleType: BattleType, onlyEquipped = true) => {
  const db = await getTestDatabase();
  const { raw, essentials } = await rawUser(onlyEquipped);
  const processed = await preloadLobby(db, [raw], essentials, battleType);
  return { raw, essentials, processed };
};

const seedLobby = async (battleType: BattleType = "COMBAT") => {
  const db = await getTestDatabase();
  const { raw, processed } = await processFor(battleType);
  await insertSnapshotLobby(db, BATTLE, battleType, raw, processed);
};

/** An item loadout from before the battle pouch was limited to five items. */
const saveSixPotions = async () => {
  const db = await getTestDatabase();
  const potions = ([1, 2, 3, 4, 5, 6] as const).map((place) => ({
    userItemId: `potion-${place}`,
    itemId: `potion-${place}`,
    slot: `ITEM_${place}` as const,
  }));
  await insertItems(
    potions.map(({ itemId }) => ({
      id: itemId,
      name: itemId,
      itemType: "CONSUMABLE",
    })),
  );
  await insertUserItems(
    potions.map(({ userItemId, itemId }) => ({
      id: userItemId,
      itemId,
      userId: USER,
    })),
  );
  await db
    .insert(itemLoadout)
    .values({ id: "six", userId: USER, itemData: potions, hotkeys: {} });
};

const equippedIds = async () => {
  const db = await getTestDatabase();
  return (await db.query.userJutsu.findMany({ where: eq(userJutsu.userId, USER) }))
    .filter((owned) => owned.equipped)
    .map((owned) => owned.jutsuId)
    .sort();
};

describeWithDatabase("combat lobby jutsu gates", () => {
  beforeEach(async () => {
    await resetTables(jutsuEquipLimit);
    await (await getTestDatabase()).insert(jutsuEquipLimit).values(equipLimitFixture);
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    await resetTables(
      battle,
      aiProfile,
      itemLoadout,
      userItem,
      item,
      userJutsu,
      jutsuLoadout,
      jutsu,
      userData,
    );
    // JONIN (9) + gold federal (3) + 2 extra slots + 1 base = 15 equip slots.
    await insertUsers([
      {
        userId: USER,
        username: USER,
        rank: "JONIN",
        level: 20,
        federalStatus: "GOLD",
        extraJutsuSlots: 2,
        isOutlaw: true,
        ninjutsuMastery: 100,
        // Keep Fire locked when profile maintenance runs between equip operations.
        primaryElement: "Water",
        secondaryElement: "Wind",
      },
    ]);
    await insertDefaultAiProfile();
    await seedJutsu();
  });
  afterEach(() => vi.restoreAllMocks());

  it("tells the lobby which item an older loadout has no room for", async () => {
    await saveSixPotions();
    await seedLobby();
    const result = await (await callerFor(combatRouter, USER)).updateCombatLoadout({
      battleId: BATTLE,
      itemLoadoutId: "six",
    });
    expect(result).toMatchObject({
      success: true,
      message:
        "Loadout selected. Removed from this loadout: potion-6. The battle pouch now holds 5 items besides an accessory",
    });
  });

  it("names a dropped item even when the battle moved on meanwhile", async () => {
    const db = await getTestDatabase();
    await saveSixPotions();
    await seedLobby();
    const raced = beforeStatements(
      db,
      battle,
      [
        () =>
          db
            .update(battle)
            .set({ version: sql`${battle.version} + 1` })
            .where(eq(battle.id, BATTLE)),
      ],
      { operations: ["update"] },
    );
    const result = await callerForDatabase(
      combatRouter,
      USER,
      raced,
    ).updateCombatLoadout({ battleId: BATTLE, itemLoadoutId: "six" });
    expect(result.success).toBe(false);
    expect(result.message).toContain("Removed from this loadout: potion-6");
  });

  it("skips locked jutsu in the lobby, warns about each and persists the Jutsu page's equipped set", async () => {
    const db = await getTestDatabase();
    await seedLobby();
    const result = await (await callerFor(combatRouter, USER)).updateCombatLoadout({
      battleId: BATTLE,
      jutsuLoadoutId: "gates",
    });
    expect(result.success).toBe(true);
    const warnings = result.message.split("Warnings: ")[1]?.split(", ") ?? [];
    expect(warnings).toHaveLength(3);
    expect(warnings.map((warning) => warning.split(/:| is hidden/)[0])).toEqual(LOCKED);
    const lobbyEquipped = await equippedIds();
    expect(lobbyEquipped).toEqual([...VALID].sort());
    // Battle initiation keeps every jutsu the lobby equipped.
    const stored = (await storedBattle(db, BATTLE))!;
    expect(stored.usersState[0]!.jutsus.map((owned) => owned.jutsuId).sort()).toEqual(
      lobbyEquipped,
    );

    await db
      .update(userJutsu)
      .set({ equipped: false })
      .where(eq(userJutsu.userId, USER));
    const page = await (await callerFor(jutsuRouter, USER)).selectJutsuLoadout({
      id: "gates",
    });
    expect(page.success).toBe(true);
    expect(await equippedIds()).toEqual(lobbyEquipped);
  });

  it.each([
    ["QUICK_PVP", true],
    ["RANKED_PVP", false],
  ] as const)("%s lobbies accept a loadout switch=%s", async (battleType, allowed) => {
    const db = await getTestDatabase();
    await seedLobby(battleType);
    const before = (await storedBattle(db, BATTLE))!.usersState[0]!;
    const result = await (await callerFor(combatRouter, USER)).updateCombatLoadout({
      battleId: BATTLE,
      jutsuLoadoutId: "gates",
    });
    expect(result.success).toBe(allowed);
    const after = (await storedBattle(db, BATTLE))!.usersState[0]!;
    if (!allowed) {
      expect(result.message).toBe("You can only update loadouts in the combat lobby");
      expect(after.jutsuLoadout).toBe(before.jutsuLoadout);
      return;
    }
    expect(after.jutsuLoadout).toBe("gates");
    expect(after.jutsus.map((owned) => owned.jutsuId).sort()).toEqual(
      [...VALID].sort(),
    );
    // Quick PvP keeps its normalized level and pools through the reprocessing.
    expect(after.level).toBe(before.level);
    expect(after.maxHealth).toBe(before.maxHealth);
    expect(after.curHealth).toBe(before.curHealth);
  });

  it("fights with the AI rules of the jutsu loadout chosen in the lobby", async () => {
    const db = await getTestDatabase();
    await db
      .insert(jutsuLoadout)
      .values({ id: "rules", userId: USER, jutsuIds: VALID, customAi: true });
    await db.insert(aiProfile).values({
      id: "rules-own",
      userId: USER,
      jutsuLoadoutId: "rules",
      rules: [AiRule.parse({ conditions: [], action: ActionEndTurn.parse({}) })],
    });
    await seedLobby();
    const api = await callerFor(combatRouter, USER);
    const stored = async () => (await storedBattle(db, BATTLE))!;

    const own = await api.updateCombatLoadout({
      battleId: BATTLE,
      jutsuLoadoutId: "rules",
    });
    expect(own.success).toBe(true);
    // The profile cache follows the loadout, and the rules it fights with, out of the lobby.
    expect("userPatch" in own && own.userPatch).toMatchObject({
      jutsuLoadout: "rules",
      aiProfileId: "rules-own",
    });
    const withRules = await stored();
    expect(withRules.usersState[0]!.aiProfileId).toBe("rules-own");
    expect(withRules.extraState.aiProfiles["rules-own"]?.rules).toHaveLength(1);

    // A loadout on the Default rules fights with them.
    await api.updateCombatLoadout({ battleId: BATTLE, jutsuLoadoutId: "gates" });
    expect((await stored()).usersState[0]!.aiProfileId).toBe("Default");
  });

  it.each([false, true])(
    "reapplies the jutsu loadout's custom AI choice %s to the profile and battle when switching items",
    async (customAi) => {
      const db = await getTestDatabase();
      await db
        .insert(jutsuLoadout)
        .values({ id: "rules", userId: USER, jutsuIds: VALID, customAi: !customAi });
      await db.insert(aiProfile).values({
        id: "rules-own",
        userId: USER,
        jutsuLoadoutId: "rules",
        rules: [AiRule.parse({ conditions: [], action: ActionEndTurn.parse({}) })],
      });
      await db.insert(itemLoadout).values([
        { id: "items-a", userId: USER, itemData: [] },
        { id: "items-b", userId: USER, itemData: [] },
      ]);
      await seedLobby();
      const api = await callerFor(combatRouter, USER);
      await api.updateCombatLoadout({ battleId: BATTLE, jutsuLoadoutId: "rules" });
      // Elsewhere the player selects another jutsu loadout; the battle still holds "rules".
      await (await callerFor(jutsuRouter, USER)).selectJutsuLoadout({ id: "gates" });
      await db
        .update(jutsuLoadout)
        .set({ customAi })
        .where(eq(jutsuLoadout.id, "rules"));
      const items = await api.updateCombatLoadout({
        battleId: BATTLE,
        itemLoadoutId: "items-b",
      });
      expect(items.success).toBe(true);
      expect("userPatch" in items && items.userPatch).toMatchObject({
        jutsuLoadout: "rules",
        aiProfileId: customAi ? "rules-own" : null,
      });
      const savedBattle = (await storedBattle(db, BATTLE))!;
      expect(savedBattle.usersState[0]!.aiProfileId).toBe(
        customAi ? "rules-own" : "Default",
      );
      if (customAi)
        expect(savedBattle.extraState.aiProfiles["rules-own"]?.rules).toHaveLength(1);
    },
  );

  it.each([false, true])(
    "applies the saved custom AI choice %s to the profile and battle when it changes mid-request",
    async (customAi) => {
      const db = await getTestDatabase();
      await db
        .insert(jutsuLoadout)
        .values({ id: "rules", userId: USER, jutsuIds: VALID, customAi: !customAi });
      await db.insert(aiProfile).values({
        id: "rules-own",
        userId: USER,
        jutsuLoadoutId: "rules",
        rules: [AiRule.parse({ conditions: [], action: ActionEndTurn.parse({}) })],
      });
      await seedLobby();
      // Another tab changes the AI choice after the lobby reads the loadout.
      const raced = beforeStatements(
        db,
        jutsuLoadout,
        [
          () =>
            db
              .update(jutsuLoadout)
              .set({ customAi })
              .where(eq(jutsuLoadout.id, "rules")),
        ],
        { operations: ["execute"] },
      );
      const result = await callerForDatabase(
        combatRouter,
        USER,
        raced,
      ).updateCombatLoadout({
        battleId: BATTLE,
        jutsuLoadoutId: "rules",
      });
      const stored = await db.query.userData.findFirst({
        where: eq(userData.userId, USER),
        columns: { jutsuLoadout: true, aiProfileId: true },
      });
      expect(stored).toEqual({
        jutsuLoadout: "rules",
        aiProfileId: customAi ? "rules-own" : null,
      });
      expect("userPatch" in result && result.userPatch).toMatchObject({
        jutsuLoadout: "rules",
        aiProfileId: customAi ? "rules-own" : null,
      });
      const savedBattle = (await storedBattle(db, BATTLE))!;
      expect(savedBattle.usersState[0]!.aiProfileId).toBe(
        customAi ? "rules-own" : "Default",
      );
      if (customAi)
        expect(savedBattle.extraState.aiProfiles["rules-own"]?.rules).toHaveLength(1);
    },
  );

  it("patches the profile with a saved loadout switch even when the lobby update loses a race", async () => {
    const db = await getTestDatabase();
    await db
      .insert(jutsuLoadout)
      .values({ id: "rules", userId: USER, jutsuIds: VALID, customAi: true });
    await db.insert(aiProfile).values({
      id: "rules-own",
      userId: USER,
      jutsuLoadoutId: "rules",
      rules: [AiRule.parse({ conditions: [], action: ActionEndTurn.parse({}) })],
    });
    await seedLobby();
    // Another lobby change lands between the saved loadout and this battle update.
    const raced = beforeStatements(
      db,
      battle,
      [
        () =>
          db
            .update(battle)
            .set({ version: sql`${battle.version} + 1` })
            .where(eq(battle.id, BATTLE)),
      ],
      { operations: ["update"] },
    );
    const result = await callerForDatabase(
      combatRouter,
      USER,
      raced,
    ).updateCombatLoadout({
      battleId: BATTLE,
      jutsuLoadoutId: "rules",
    });
    expect(result.success).toBe(false);
    expect("userPatch" in result && result.userPatch).toMatchObject({
      jutsuLoadout: "rules",
      aiProfileId: "rules-own",
    });
  });

  it.each(["COMBAT", "SPARRING", "RANKED_PVP"] as const)(
    "%s initiation drops exactly the jutsu the shared gate rejects",
    async (battleType) => {
      const { raw, processed } = await processFor(battleType, false);
      const masteries = effectiveMasteries({
        ...raw,
        items: raw.items.filter((ui) => ui.equipped !== "NONE"),
      });
      const expected = raw.jutsus
        .filter(
          (owned) => !battleJutsuGateFailure(owned.jutsu, raw, battleType, masteries),
        )
        .map((owned) => owned.jutsuId)
        .sort();
      expect(
        processed.usersState[0]!.jutsus.map((owned) => owned.jutsuId).sort(),
      ).toEqual(expected);
      // Ranked waives usability and weapon requirements, never the bloodline binding.
      const ranked = battleType === "RANKED_PVP";
      const rejected = [
        "element-locked",
        "level-locked",
        "weapon-locked",
        "mastery-locked",
      ];
      for (const id of rejected) expect(expected.includes(id)).toBe(ranked);
      expect(expected).not.toContain("wrong-bloodline");
      expect(expected).toEqual(expect.arrayContaining(VALID));
    },
  );

  it("explains each gate and lets AI combatants bypass player requirements", async () => {
    const { raw } = await rawUser(false);
    const masteries = effectiveMasteries(raw);
    const failure = (id: string, user = raw) =>
      battleJutsuGateFailure(
        raw.jutsus.find((owned) => owned.jutsuId === id)!.jutsu,
        user,
        "COMBAT",
        masteries,
      );
    expect(failure("valid-0")).toBeUndefined();
    expect(failure("element-locked")).toBe(
      "element-locked: You do not have the required elements to use this jutsu.",
    );
    expect(failure("wrong-bloodline")).toBe(
      "wrong-bloodline: You do not have the required bloodline to use this jutsu.",
    );
    expect(failure("weapon-locked")).toBe("weapon-locked: no sword weapon equipped");
    expect(failure("mastery-locked")).toBe(
      "mastery-locked: requires 500 Ninjutsu Mastery",
    );
    expect(failure("element-locked", { ...raw, isAi: true })).toBeUndefined();
  });
});
