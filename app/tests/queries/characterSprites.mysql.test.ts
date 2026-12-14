import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { COST_CHANGE_GENDER } from "@/drizzle/constants";
import {
  gameAsset,
  item,
  itemVariant,
  userAttribute,
  userCosmeticSlot,
  userData,
  userItem,
} from "@/drizzle/schema";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { fetchItemWithCraftingRequirements } from "@/queries/item";
import { fetchSectorWindowData } from "@/queries/travel";
import { fetchUserItems, fetchUserItemsWithVariants, itemRouter } from "@/routers/item";
import { blackMarketRouter } from "@/server/api/routers/blackmarket";
import type { DrizzleClient } from "@/server/db";
import { fetchProfileUser } from "@/server/utils/profileDefinitions";
import { ItemValidator } from "@/validators/combat";
import { ItemVariantValidator } from "@/validators/item";
import { characterAssets } from "../setup/characterSprites";
import { insertItems, insertUserItems, insertUsers } from "../setup/factories";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

// Exercise production query/mutation contracts against real rows, including selected variants and guards.
describeWithDatabase("sprite appearance database snapshots", () => {
  beforeEach(async () => {
    await resetTables(
      gameAsset,
      userCosmeticSlot,
      userItem,
      itemVariant,
      item,
      userAttribute,
      userData,
      gameAsset,
    );
    await insertUsers([
      {
        userId: "sprite-owner",
        gender: "Female",
        reputationPoints: 100,
        sector: 724,
        status: "AWAKE",
      },
    ]);
    await insertItems([
      {
        id: "sprite-coat",
        name: "Test coat",
        slot: "CHEST",
        itemType: "ARMOR",
        characterProfile: "plate",
        characterColor: "blue",
        characterMaterialColors: { cloth: "black", metal: "gold" },
      },
    ]);
    const database = await getTestDatabase();
    await database
      .insert(gameAsset)
      .values(
        characterAssets.filter((asset) =>
          [
            "body",
            "head-hard",
            "head-soft",
            "hair-long",
            "shirt",
            "pants",
            "sandals",
            "plate",
            "leather",
            "robe",
            "cloak",
            "dagger",
          ].includes(asset.id),
        ),
      );
    await database.insert(itemVariant).values({
      id: "sprite-red-coat",
      itemId: "sprite-coat",
      name: "Red leather",
      image: "/coat.png",
      costType: "MONEY",
      characterProfile: "leather",
      characterColor: "red",
      characterMaterialColors: { cloth: null, metal: "silver" },
    });
    await database.insert(userAttribute).values([
      { id: "sprite-hair", userId: "sprite-owner", attribute: "Long Hair" },
      { id: "sprite-color", userId: "sprite-owner", attribute: "Blue hair" },
    ]);
    await insertUserItems([
      {
        id: "sprite-worn",
        userId: "sprite-owner",
        itemId: "sprite-coat",
        equipped: "CHEST",
        activeVariantId: "sprite-red-coat",
      },
    ]);
  });
  it("loads creation traits and the selected worn variant in the existing sector snapshot", async () => {
    const client = (await getTestDatabase()) as unknown as DrizzleClient;
    const [users] = await fetchSectorWindowData(client, "viewer", 724);
    const user = users.find((entry) => entry.userId === "sprite-owner");
    expect(user).toBeDefined();
    if (!user) return;
    const appearance = resolveSpriteAppearance(user);
    expect(appearance.body).toBe("female");
    expect(appearance.layers.find((layer) => layer.slot === "hair")).toMatchObject({
      profile: "hair-long",
      color: "blue",
    });
    expect(
      appearance.layers.find((layer) => layer.profile === "leather"),
    ).toMatchObject({
      profile: "leather",
      color: "red",
      materialColors: { cloth: "black", metal: "silver" },
    });
  });
  it("uses the same appearance inputs for the authenticated profile", async () => {
    const client = (await getTestDatabase()) as unknown as DrizzleClient;
    const user = await fetchProfileUser(client, "sprite-owner");
    expect(user?.attributes).toHaveLength(2);
    expect(user?.items[0]?.activeVariant?.characterColor).toBe("red");
  });
  it("persists staff item and variant appearance overrides through their existing mutations", async () => {
    const database = await getTestDatabase();
    await database
      .update(userData)
      .set({ role: "CODER" })
      .where(eq(userData.userId, "sprite-owner"));
    const api = callerForDatabase(itemRouter, "sprite-owner", database);
    const row = await fetchItemWithCraftingRequirements(
      database as unknown as DrizzleClient,
      "sprite-coat",
    );
    if (!row) throw new Error("Missing coat fixture");
    const response = await api.update({
      changeNote: "Explain this fixture update and its player impact",
      id: row.id,
      data: ItemValidator.parse({
        ...row,
        target: "SELF",
        method: "SINGLE",
        characterProfile: "robe",
        characterColor: "green",
        characterMaterialColors: { cloth: "blue", trim: "gold" },
      }),
    });
    expect(response.success, response.message).toBe(true);
    expect(
      await database.query.item.findFirst({ where: eq(item.id, row.id) }),
    ).toMatchObject({
      characterProfile: "robe",
      characterColor: "green",
      characterMaterialColors: { cloth: "blue", trim: "gold" },
    });
    const variant = ItemVariantValidator.parse({
      name: "Emerald cloak",
      image: "https://example.com/sprite.png",
      costType: "MONEY",
      cost: 0,
      order: 2,
      characterProfile: "cloak",
      characterColor: "green",
      characterMaterialColors: { metal: "silver" },
    });
    const created = await api.upsertItemVariant({ itemId: row.id, variant });
    expect(created.success, created.message).toBe(true);
    const saved = await database.query.itemVariant.findFirst({
      where: eq(itemVariant.name, variant.name),
    });
    expect(saved).toMatchObject({
      characterProfile: "cloak",
      characterColor: "green",
      characterMaterialColors: { metal: "silver" },
    });
    if (!saved) throw new Error("Missing saved variant");
    const updated = await api.upsertItemVariant({
      itemId: row.id,
      variant: {
        ...variant,
        id: saved.id,
        characterProfile: "leather",
        characterColor: "purple",
      },
    });
    expect(updated.success, updated.message).toBe(true);
    expect(
      await database.query.itemVariant.findFirst({
        where: eq(itemVariant.id, saved.id),
      }),
    ).toMatchObject({ characterProfile: "leather", characterColor: "purple" });
  });
  it("retains both worn copies of the same weapon in a sector appearance", async () => {
    const client = (await getTestDatabase()) as unknown as DrizzleClient;
    await insertItems([
      {
        id: "sprite-blades",
        name: "Twin knives",
        slot: "HAND",
        itemType: "WEAPON",
        weaponType: "DAGGER",
        characterProfile: "dagger",
      },
    ]);
    await insertUserItems([
      {
        id: "sprite-left",
        userId: "sprite-owner",
        itemId: "sprite-blades",
        equipped: "HAND_1",
      },
      {
        id: "sprite-right",
        userId: "sprite-owner",
        itemId: "sprite-blades",
        equipped: "HAND_2",
      },
    ]);
    const [users] = await fetchSectorWindowData(client, "viewer", 724);
    const user = users.find((entry) => entry.userId === "sprite-owner")!;
    const appearance = resolveSpriteAppearance(user);
    expect(appearance.layers.filter((layer) => layer.profile === "dagger")).toEqual([
      { slot: "HAND_1", profile: "dagger", color: "gray" },
      { slot: "HAND_2", profile: "dagger", color: "gray", mirror: true },
    ]);
  });
  it("draws a saved cosmetic variant over worn equipment in a sector appearance", async () => {
    const client = (await getTestDatabase()) as unknown as DrizzleClient;
    await insertItems([
      {
        id: "sprite-robe",
        name: "Festival robe",
        slot: "CHEST",
        itemType: "ARMOR",
        characterProfile: "robe",
        characterColor: "white",
      },
    ]);
    const database = await getTestDatabase();
    await database.insert(itemVariant).values({
      id: "sprite-black-robe",
      itemId: "sprite-robe",
      name: "Black robe",
      image: "/robe.png",
      costType: "MONEY",
      characterColor: "black",
    });
    await database.insert(userCosmeticSlot).values({
      userId: "sprite-owner",
      slot: "CHEST",
      itemId: "sprite-robe",
      variantId: "sprite-black-robe",
    });
    const [users] = await fetchSectorWindowData(client, "viewer", 724);
    const user = users.find((entry) => entry.userId === "sprite-owner")!;
    expect(resolveSpriteAppearance(user).layers).toContainEqual({
      slot: "CHEST",
      profile: "robe",
      color: "black",
    });
  });
  it("preserves the selected appearance in inventory responses used by equipment cache patches", async () => {
    const client = (await getTestDatabase()) as unknown as DrizzleClient;
    const inventories = await Promise.all([
      fetchUserItems(client, "sprite-owner"),
      fetchUserItemsWithVariants(client, "sprite-owner"),
    ]);
    for (const items of inventories) {
      const appearance = resolveSpriteAppearance({ items });
      expect(
        appearance.layers.find((layer) => layer.profile === "leather"),
      ).toMatchObject({ profile: "leather", color: "red" });
    }
  });
  it("adapts selected equipment, inherited dye zones and hair through paid gender changes without rewriting their selections", async () => {
    const database = await getTestDatabase();
    const api = callerForDatabase(blackMarketRouter, "sprite-owner", database);
    const initial = await fetchProfileUser(database, "sprite-owner");
    for (const [index, gender] of ["Male", "Female"].entries()) {
      const response = await api.changeUserGender({
        gender: gender as "Male" | "Female",
      });
      expect(response.success, response.message).toBe(true);
      expect(response.userPatch).toEqual({
        gender,
        reputationPoints: 100 - (index + 1) * COST_CHANGE_GENDER,
      });
      const profile = await fetchProfileUser(database, "sprite-owner");
      const [users] = await fetchSectorWindowData(
        database as unknown as DrizzleClient,
        "viewer",
        724,
      );
      const sectorUser = users.find((entry) => entry.userId === "sprite-owner");
      const appearance = resolveSpriteAppearance(profile!);
      expect(appearance.body).toBe(gender === "Female" ? "female" : "male");
      expect(resolveSpriteAppearance(sectorUser!)).toEqual(appearance);
      expect(profile?.attributes).toEqual(initial?.attributes);
      expect(profile?.items).toEqual(initial?.items);
      expect(appearance.layers.find((layer) => layer.slot === "hair")).toMatchObject({
        profile: "hair-long",
        color: "blue",
      });
      expect(
        appearance.layers.find((layer) => layer.profile === "leather"),
      ).toMatchObject({
        color: "red",
        materialColors: { cloth: "black", metal: "silver" },
      });
    }
  });
});
