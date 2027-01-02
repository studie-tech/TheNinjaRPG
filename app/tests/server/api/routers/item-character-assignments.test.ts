import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  actionLog,
  craftingRequirement,
  gameAsset,
  item,
  itemVariant,
  userData,
  userItem,
} from "@/drizzle/schema";
import { fetchItemWithCraftingRequirements } from "@/queries/item";
import { gameAssetRouter } from "@/routers/asset";
import { itemRouter } from "@/routers/item";
import type { DrizzleClient } from "@/server/db";
import { invalidateCharacterSceneCatalog } from "@/server/utils/caches/characterSceneCatalog";
import { ItemValidator } from "@/validators/combat";
import { ItemVariantValidator } from "@/validators/item";
import { characterAssets } from "../../../setup/characterSprites";
import { insertItems, insertUserItems, insertUsers } from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import { beforeStatements } from "../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const designId = "assignment-design";
const assignmentKinds = ["item", "variant-insert", "variant-update"] as const;
type AssignmentKind = (typeof assignmentKinds)[number];

describeWithDatabase("staff character item assignments", () => {
  beforeEach(async () => {
    stubRateLimitTransport({
      unexpectedRequestMessage: "Unexpected character test transport",
    });
    await resetTables(
      userItem,
      itemVariant,
      craftingRequirement,
      item,
      gameAsset,
      userData,
      actionLog,
    );
    const database = await getTestDatabase();
    await database
      .insert(gameAsset)
      .values(
        characterAssets
          .filter((asset) => asset.id === "katana")
          .map((asset) => ({ ...asset, id: designId })),
      );
    await invalidateCharacterSceneCatalog();
    await insertUsers([{ userId: "character-staff", role: "CODER" }]);
    await insertItems([
      {
        id: "character-coat",
        name: "Original coat",
        slot: "CHEST",
        itemType: "ARMOR",
        hidden: false,
      },
      { id: "character-thread", name: "Thread" },
    ]);
    await insertUserItems([
      {
        id: "character-worn",
        itemId: "character-coat",
        userId: "character-staff",
        equipped: "CHEST",
      },
    ]);
    await database.insert(craftingRequirement).values({
      id: "character-recipe",
      craftItemId: "character-coat",
      requirementItemId: "character-thread",
      quantity: 2,
    });
    await database.insert(itemVariant).values({
      id: "character-variant",
      itemId: "character-coat",
      name: "Original variant",
      image: "https://example.com/original.png",
      costType: "MONEY",
      cost: 5,
      order: 1,
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it("keeps the identifying tunic and allows its variant to inherit the design and change dyes", async () => {
    const database = await getTestDatabase();
    const api = callerForDatabase(itemRouter, "character-staff", database);
    const itemId = "outfit-frayed-tunic";
    await insertItems([
      {
        id: itemId,
        name: "Frayed Tunic",
        slot: "CHEST",
        itemType: "COSMETIC",
        characterProfile: "ragged-wrap-tunic",
      },
    ]);
    const row = await fetchItemWithCraftingRequirements(database, itemId);
    const rejected = {
      success: false,
      message: expect.stringContaining("identifies an NPC"),
    };
    expect(
      await api.update({
        id: itemId,
        changeNote: "Remove the appearance from this tunic",
        data: ItemValidator.parse({
          ...row,
          target: "SELF",
          method: "SINGLE",
          characterProfile: "NONE",
        }),
      }),
    ).toMatchObject(rejected);
    const variant = {
      id: "outfit-frayed-tunic-duskworn",
      name: "Duskworn",
      image: "https://example.com/duskworn.png",
      costType: "MONEY",
      cost: 10,
      order: 1,
    } as const;
    await database.insert(itemVariant).values({ ...variant, itemId });
    const save = (characterProfile: string | null) =>
      api.upsertItemVariant({
        itemId,
        variant: ItemVariantValidator.parse({
          ...variant,
          characterProfile,
          characterColor: "red",
        }),
      });
    expect(await save(designId)).toMatchObject(rejected);
    expect(await save(null)).toMatchObject({ success: true });
    expect(
      await database.query.itemVariant.findFirst({
        where: eq(itemVariant.id, variant.id),
      }),
    ).toMatchObject({ characterProfile: null, characterColor: "red" });
  });

  it.each(assignmentKinds)(
    "rejects %s when its selected design is deleted before the write",
    async (kind) => {
      const database = await getTestDatabase();
      const originalItem = await database
        .select()
        .from(item)
        .where(eq(item.id, "character-coat"));
      const originalVariants = await database.select().from(itemVariant);
      const originalRecipe = await database.select().from(craftingRequirement);
      const originalInventory = await database.select().from(userItem);
      const assets = callerForDatabase(gameAssetRouter, "character-staff", database);
      const interleaved = beforeStatements(
        database,
        kind === "item" ? item : itemVariant,
        [
          async () => {
            expect(await assets.delete({ id: designId })).toMatchObject({
              success: true,
            });
          },
        ],
      );

      const response = await saveAppearance(interleaved, kind, designId);
      expect(response.success).toBe(false);
      expect(response.message).toContain("character design");
      expect(response.message.toLowerCase()).toContain("refresh and try again");
      expect(
        await database.query.gameAsset.findFirst({ where: eq(gameAsset.id, designId) }),
      ).toBeUndefined();
      expect(
        await database.select().from(item).where(eq(item.id, "character-coat")),
      ).toEqual(originalItem);
      expect(await database.select().from(itemVariant)).toEqual(originalVariants);
      expect(await database.select().from(craftingRequirement)).toEqual(originalRecipe);
      expect(await database.select().from(userItem)).toEqual(originalInventory);
      // The successful asset deletion is logged; the rejected assignment has no success log.
      expect(
        await database.select({ relatedId: actionLog.relatedId }).from(actionLog),
      ).toEqual([{ relatedId: designId }]);
    },
  );

  it.each(assignmentKinds)(
    "saves %s with an existing design and prevents its deletion",
    async (kind) => {
      const database = await getTestDatabase();
      const response = await saveAppearance(database, kind, designId);
      expect(response.success, response.message).toBe(true);
      expect(await savedAppearance(database, kind)).toMatchObject({
        characterProfile: designId,
        characterColor: "red",
        name: "Edited appearance",
      });
      expect(
        await callerForDatabase(gameAssetRouter, "character-staff", database).delete({
          id: designId,
        }),
      ).toMatchObject({
        success: false,
        message: expect.stringContaining("used by an item or variant"),
      });
      if (kind !== "variant-insert") {
        const repeated = await saveAppearance(database, kind, designId);
        expect(repeated.success, repeated.message).toBe(true);
      }
    },
  );

  for (const profile of [null, "AUTO", "NONE"]) {
    it.each(assignmentKinds)(
      `saves %s with ${String(profile)} without a design reference`,
      async (kind) => {
        const database = await getTestDatabase();
        await database.delete(gameAsset);
        const response = await saveAppearance(database, kind, profile);
        expect(response.success, response.message).toBe(true);
        expect(await savedAppearance(database, kind)).toMatchObject({
          characterProfile: profile,
          characterColor: "red",
        });
      },
    );
  }

  it.each(assignmentKinds)(
    "rejects a new hidden-design assignment for %s",
    async (kind) => {
      const database = await getTestDatabase();
      await database
        .update(gameAsset)
        .set({ hidden: true })
        .where(eq(gameAsset.id, designId));
      expect(await saveAppearance(database, kind, designId)).toMatchObject({
        success: false,
        message: "Choose a visible character design.",
      });
    },
  );

  it.each([
    ["great-katana", false, "either hand"],
    ["elemental-staff", false, "either hand"],
    ["katana", true, "visible"],
  ] as const)(
    "checks variant %s when moving its item into a hand",
    async (profile, hidden, reason) => {
      const database = await getTestDatabase();
      await database
        .update(gameAsset)
        .set({ id: profile, hidden })
        .where(eq(gameAsset.id, designId));
      await database
        .update(itemVariant)
        .set({ characterProfile: profile })
        .where(eq(itemVariant.id, "character-variant"));

      const result = await saveAppearance(database, "item", null, "HAND");
      expect(result.success).toBe(false);
      expect(result.message).toContain("Original variant");
      expect(result.message).toContain(reason);
      expect(await savedAppearance(database, "item")).toMatchObject({ slot: "CHEST" });

      await database
        .update(item)
        .set({ slot: "HAND" })
        .where(eq(item.id, "character-coat"));
      const edit = await saveAppearance(database, "item", null);
      expect(edit.success, edit.message).toBe(true);
    },
  );

  it.each([null, "AUTO", "NONE", "katana"])(
    "allows variant %s when moving its item into a hand",
    async (profile) => {
      const database = await getTestDatabase();
      await database
        .update(gameAsset)
        .set({ id: "katana", hidden: false })
        .where(eq(gameAsset.id, designId));
      await database
        .update(itemVariant)
        .set({ characterProfile: profile })
        .where(eq(itemVariant.id, "character-variant"));
      const result = await saveAppearance(database, "item", null, "HAND");
      expect(result.success, result.message).toBe(true);
    },
  );

  it.each(["item", "variant-update"] as const)(
    "retains the existing hidden design for %s",
    async (kind) => {
      const database = await getTestDatabase();
      await database
        .update(gameAsset)
        .set({ hidden: true })
        .where(eq(gameAsset.id, designId));
      if (kind === "item") {
        await database
          .update(item)
          .set({ characterProfile: designId })
          .where(eq(item.id, "character-coat"));
      } else {
        await database
          .update(itemVariant)
          .set({ characterProfile: designId })
          .where(eq(itemVariant.id, "character-variant"));
      }
      const response = await saveAppearance(database, kind, designId);
      expect(response.success, response.message).toBe(true);
      expect(await savedAppearance(database, kind)).toMatchObject({
        characterProfile: designId,
        characterColor: "red",
      });
    },
  );
});

const saveAppearance = async (
  database: DrizzleClient,
  kind: AssignmentKind,
  profile: string | null,
  slot?: "HAND",
) => {
  const api = callerForDatabase(itemRouter, "character-staff", database);
  if (kind === "item") {
    const row = await fetchItemWithCraftingRequirements(database, "character-coat");
    if (!row) throw new Error("Missing character coat fixture");
    return api.update({
      changeNote: "Explain this fixture update and its player impact",
      id: row.id,
      data: ItemValidator.parse({
        ...row,
        slot: slot ?? row.slot,
        name: "Edited appearance",
        hidden: true,
        target: "SELF",
        method: "SINGLE",
        craftingRequirements: [],
        characterProfile: profile,
        characterColor: "red",
      }),
    });
  }
  return api.upsertItemVariant({
    itemId: "character-coat",
    variant: ItemVariantValidator.parse({
      id: kind === "variant-update" ? "character-variant" : undefined,
      name: "Edited appearance",
      image: "https://example.com/edited.png",
      costType: "MONEY",
      cost: 10,
      order: kind === "variant-update" ? 1 : 2,
      characterProfile: profile,
      characterColor: "red",
    }),
  });
};

const savedAppearance = (database: DrizzleClient, kind: AssignmentKind) =>
  kind === "item"
    ? database.query.item.findFirst({ where: eq(item.id, "character-coat") })
    : database.query.itemVariant.findFirst({
        where: eq(itemVariant.order, kind === "variant-update" ? 1 : 2),
      });
