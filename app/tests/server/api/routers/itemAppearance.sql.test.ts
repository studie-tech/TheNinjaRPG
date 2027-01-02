import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { getSelectedVariantInventory } from "@/deltas/item";
import {
  item,
  itemVariant,
  userAttribute,
  userCosmetic,
  userCosmeticSlot,
  userData,
  userItem,
  userItemVariant,
  village,
} from "@/drizzle/schema";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { listUserDataForQueryBattleUsers } from "@/queries/combat";
import { cosmeticRouter } from "@/server/api/routers/cosmetic";
import { itemRouter } from "@/server/api/routers/item";
import { profileRouter } from "@/server/api/routers/profile";
import { travelRouter } from "@/server/api/routers/travel";
import { preloadBattle } from "../../../libs/combat/helpers/preload";
import { insertItems, insertUserItems, insertUsers } from "../../../setup/factories";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const userId = "variant-owner";
const sector = 42;

describeWithDatabase("equipped character variants", () => {
  beforeEach(async () => {
    await resetTables(
      userCosmeticSlot,
      userCosmetic,
      userItemVariant,
      userItem,
      itemVariant,
      item,
      userAttribute,
      userData,
      village,
    );
    const db = await getTestDatabase();
    await db
      .insert(village)
      .values({ id: "home", name: "Home", kageId: "other", sector });
    await insertUsers([
      {
        userId,
        username: "Owner",
        status: "AWAKE",
        sector,
        villageId: "home",
        money: 100,
        updatedAt: new Date(),
        regenAt: new Date(),
      },
    ]);
    await insertItems([
      {
        id: "blade",
        name: "Blade",
        slot: "HAND",
        itemType: "WEAPON",
        characterProfile: "katana",
        characterColor: "gray",
        characterMaterialColors: { metal: "gray", trim: "black" },
      },
      {
        id: "cover",
        name: "Cover",
        slot: "HAND",
        itemType: "WEAPON",
        characterProfile: "axe",
        characterColor: "black",
      },
    ]);
    await insertUserItems([
      { id: "right", userId, itemId: "blade", equipped: "HAND_1" },
      { id: "left", userId, itemId: "blade", equipped: "HAND_2" },
    ]);
    await db.insert(itemVariant).values([
      {
        id: "dyed",
        itemId: "blade",
        name: "Dyed",
        image: "/dyed.png",
        costType: "MONEY",
        cost: 10,
        characterColor: "red",
        characterMaterialColors: { metal: "blue", trim: null },
      },
      {
        id: "gilded",
        itemId: "cover",
        name: "Gilded",
        image: "/gold.png",
        costType: "MONEY",
        characterColor: "gold",
      },
    ]);
    await db
      .insert(userCosmetic)
      .values({ id: "owned-cover", userId, itemId: "cover" });
    await db
      .insert(userItemVariant)
      .values({ id: "owned-gilded", userId, variantId: "gilded" });
  });
  it("keeps offhand dyes and cosmetic overrides consistent across inventory, profile, sector and battle", async () => {
    const db = await getTestDatabase();
    const inventory = callerForDatabase(itemRouter, userId, db);
    const cosmetics = callerForDatabase(cosmeticRouter, userId, db);
    const profile = callerForDatabase(profileRouter, userId, db);
    const travel = callerForDatabase(travelRouter, userId, db);
    const select = (variantId: string | null) =>
      inventory.selectVariant({ userItemId: "left", variantId });
    const check = async (profileId: string, color: string) => {
      const rows = await inventory.getUserItemsWithVariants();
      const { userData: owner } = await profile.getUser();
      if (!owner) throw Error("Missing character");
      const appearance = resolveSpriteAppearance(owner);
      const map = await travel.getSectorData({ sector });
      const participants = await listUserDataForQueryBattleUsers(db, [userId], [], []);
      const battle = await preloadBattle(participants, { client: db });
      expect(
        appearance.layers.filter((layer) => layer.slot?.startsWith("HAND")),
      ).toEqual([
        {
          slot: "HAND_1",
          profile: "katana",
          color: "gray",
          materialColors: { metal: "gray", trim: "black" },
        },
        {
          slot: "HAND_2",
          profile: profileId,
          color,
          mirror: true,
          ...(profileId === "katana"
            ? { materialColors: { metal: color, trim: "black" } }
            : {}),
        },
      ]);
      expect(resolveSpriteAppearance({ ...owner, items: rows })).toEqual(appearance);
      expect(map.users.find((u) => u.userId === userId)?.spriteAppearance).toEqual(
        appearance,
      );
      expect(battle.usersState[0]?.spriteAppearance).toEqual(appearance);
      return appearance;
    };
    expect((await select("dyed")).success).toBe(false);
    expect((await inventory.purchaseVariant({ variantId: "dyed" })).success).toBe(true);
    const snapshot = await inventory.getUserItemsWithVariants();
    // A staff edit between opening the inspector and choosing a variant changes the shared artwork.
    await db
      .update(itemVariant)
      .set({ characterColor: "blue" })
      .where(eq(itemVariant.id, "dyed"));
    const chosen = await select("dyed");
    if (!chosen.success || !chosen.activeVariant) throw Error(chosen.message);
    const patched = getSelectedVariantInventory(snapshot, "left", chosen.activeVariant);
    expect(patched?.map((row) => row.item.variants[0]?.characterColor)).toEqual([
      "blue",
      "blue",
    ]);
    expect(snapshot.map((row) => row.item.variants[0]?.characterColor)).toEqual([
      "red",
      "red",
    ]);
    const original = await check("katana", "blue");
    expect(
      resolveSpriteAppearance({ items: patched }).layers.filter((l) =>
        l.slot?.startsWith("HAND"),
      ),
    ).toEqual(original.layers.filter((l) => l.slot?.startsWith("HAND")));
    expect(
      (await cosmetics.select({ slot: "HAND_2", itemId: "cover", variantId: "gilded" }))
        .success,
    ).toBe(true);
    await check("axe", "gold");
    expect((await cosmetics.select({ slot: "HAND_2", itemId: null })).success).toBe(
      true,
    );
    await check("katana", "blue");
    expect((await select(null)).success).toBe(true);
    await check("katana", "gray");
    expect(original.layers.find((layer) => layer.slot === "HAND_2")?.color).toBe(
      "blue",
    );
  });
});
