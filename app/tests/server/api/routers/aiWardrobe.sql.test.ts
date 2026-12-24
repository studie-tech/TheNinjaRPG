import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { applyAiWardrobeUpdate } from "@/deltas/ai";
import { IMG_AVATAR_DEFAULT } from "@/drizzle/constants";
import {
  actionLog,
  aiSpriteAnimation,
  contentProposal,
  contentProposalBasis,
  gameAsset,
  item,
  itemVariant,
  userCosmetic,
  userCosmeticSlot,
  userData,
  userItem,
  userItemVariant,
} from "@/drizzle/schema";
import { resolveNpcEquipment } from "@/libs/characterSprites/npcEquipment";
import { loadEntities } from "@/libs/contentReview/entities";
import { contentVersion } from "@/libs/contentReview/version";
import * as profiles from "@/libs/rendering/world3d/modelProfile";
import { findAiWardrobe } from "@/queries/ai";
import { aiRouter } from "@/server/api/routers/ai";
import { itemRouter } from "@/server/api/routers/item";
import { profileRouter } from "@/server/api/routers/profile";
import { invalidateOverworldSectorPlacements } from "@/server/utils/caches/overworldSectorPlacements";
import { insertItems, insertUserItems, insertUsers } from "../../../setup/factories";
import { publishedCharacterSpriteAssets } from "../../../setup/publishedCharacterSprites";
import { beforeStatements } from "../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const id = "wardrobe-actor";
const avatar = "https://ui0arpl8sm.ufs.sh/f/lzAi8J-6y6bxAPPyL3POX.webp";
const input = {
  id,
  slot: "CHEST" as const,
  expected: null,
  choice: { itemId: "coat", variantId: "blue" },
};
describeWithDatabase("Staff AI wardrobe", () => {
  beforeEach(async () => {
    await resetTables(
      actionLog,
      aiSpriteAnimation,
      contentProposal,
      contentProposalBasis,
      gameAsset,
      userCosmetic,
      userCosmeticSlot,
      userItem,
      userItemVariant,
      userData,
      item,
      itemVariant,
    );
    await invalidateOverworldSectorPlacements();
    await insertUsers([
      { userId: "editor", role: "CONTENT-ADMIN" },
      { userId: "visitor", avatar },
      { userId: "unknown", isAi: true, avatar: "https://example.com/unknown.png" },
      { userId: id, isAi: true, avatar, username: "Shipwright" },
    ]);
    await insertItems([
      {
        id: "coat",
        slot: "CHEST",
        itemType: "COSMETIC",
        inShop: false,
        characterProfile: "leather-work-apron",
        characterColor: "brown",
        characterMaterialColors: { trim: "gold" },
      },
      { id: "wrong", slot: "FEET", characterProfile: "boots" },
      { id: "unassigned", slot: "CHEST" },
    ]);
    const db = await getTestDatabase();
    await db.insert(gameAsset).values({
      id: "leather-work-apron",
      type: "CHARACTER",
      name: "Apron",
      image: "apron.png",
      url: "",
      characterManifest: {
        format: "model",
        url: "https://uploadthing.b-cdn.net/f/apron",
        category: "equipment",
        bytes: 100,
        sha256: "a".repeat(64),
      },
    });
    await db.insert(itemVariant).values({
      id: "blue",
      itemId: "coat",
      name: "Sea",
      image: "sea.png",
      costType: "MONEY",
      characterColor: "blue",
    });
  });
  afterEach(() => vi.restoreAllMocks());
  it("requires a model for the effective item or variant before offering or saving a garment", async () => {
    const db = await getTestDatabase();
    const editor = await callerFor(aiRouter, "editor");
    const shoes = "shoes-9c8907d1e0";
    const sprite = "shoes-0174e6034e";
    const trousers = "trousers-0a53cfdf4f";
    const assets = publishedCharacterSpriteAssets().filter(({ id }) =>
      [shoes, sprite, trousers].includes(id),
    );
    await db.insert(gameAsset).values(assets);
    const shoe = assets.find((x) => x.id === shoes)!;
    vi.spyOn(profiles, "readCharacterModelIndex").mockResolvedValue({
      version: 1,
      format: "model",
      revision: "c".repeat(64),
      profiles: {
        [shoes]: {
          ...shoe,
          manifest: { ...shoe.characterManifest, format: "model" },
        },
      },
    });
    await insertItems([
      { id: "footwear", name: "Footwear", slot: "FEET", characterProfile: shoes },
      { id: "trousers", name: "Trousers", slot: "LEGS", characterProfile: trousers },
    ]);
    await db.insert(itemVariant).values({
      id: "mage",
      itemId: "footwear",
      name: "Mage",
      image: "mage.png",
      costType: "MONEY",
      characterProfile: sprite,
    });
    const data = await editor.getWardrobe({ id });
    expect(
      data?.choices.filter((x) => x.itemId === "footwear").map((x) => x.variantId),
    ).toEqual([null]);
    expect(data?.choices.some((x) => x.itemId === "trousers")).toBe(false);
    for (const [slot, itemId, variantId] of [
      ["FEET", "footwear", "mage"],
      ["LEGS", "trousers", null],
    ] as const) {
      const choice = { itemId, variantId };
      const result = await editor.saveWardrobe({ id, slot, expected: null, choice });
      expect(result.success).toBe(false);
    }
    expect(await db.select().from(userCosmeticSlot)).toEqual([]);
    const choice = { itemId: "footwear", variantId: null };
    const equip = { id, slot: "FEET" as const, expected: null, choice };
    const result = await editor.saveWardrobe(equip);
    expect(result.success).toBe(true);
    const saved = applyAiWardrobeUpdate(data, equip, result.wardrobeUpdate!)!;
    expect(saved.choices).toBe(data!.choices);
    expect(saved).toEqual((await editor.getWardrobe({ id }))!);
    expect(saved.appearance.layers.find((x) => x.slot === "feet")?.baseGarment).toEqual(
      data?.slots.find((x) => x.slot === "FEET")?.layer,
    );
    expect(applyAiWardrobeUpdate(saved, equip, result.wardrobeUpdate!)).toBeUndefined();
    const clear = { ...equip, expected: choice, choice: null };
    const reset = await editor.saveWardrobe(clear);
    expect(applyAiWardrobeUpdate(saved, clear, reset.wardrobeUpdate!)).toEqual(data!);
  });
  const loadActor = async () => {
    const db = await getTestDatabase();
    return (await loadEntities(db, [{ entityType: "AI", entityId: id }])).get(
      `AI:${id}`,
    )!;
  };
  const proposeOutfit = async (version: string) => {
    const db = await getTestDatabase();
    await db.insert(contentProposal).values({
      id: "outfit",
      title: "Review the shipwright's portrait",
      rationale: "Match the portrait to the outfit.",
      category: "VISUAL",
      source: "STAFF",
    });
    await db.insert(contentProposalBasis).values({
      proposalId: "outfit",
      entityType: "AI",
      entityId: id,
      version,
      role: "TARGET",
    });
  };
  it.each(["item", "variant"])(
    "rejects a wardrobe save if the selected %s is deleted before the write",
    async (target) => {
      const db = await getTestDatabase();
      const items = await callerFor(itemRouter, "editor");
      const choice = {
        ...input.choice,
        variantId: target === "variant" ? input.choice.variantId : null,
      };
      const editor = callerForDatabase(
        aiRouter,
        "editor",
        beforeStatements(db, userCosmeticSlot, [
          async () => {
            const deleted = choice.variantId
              ? await items.deleteItemVariant({ variantId: choice.variantId })
              : await items.delete({ id: choice.itemId });
            expect(deleted.success).toBe(true);
          },
        ]),
      );
      const result = await editor.saveWardrobe({ ...input, choice });
      expect(result.success).toBe(false);
      expect(result.wardrobeUpdate).toBeUndefined();
      expect(await db.select().from(userCosmeticSlot)).toEqual([]);
      expect(
        await db.select().from(actionLog).where(eq(actionLog.relatedId, id)),
      ).toEqual([]);
    },
  );
  it("protects a wardrobe-only item even if the AI equips it during deletion", async () => {
    const db = await getTestDatabase();
    const editor = await callerFor(aiRouter, "editor");
    const items = await callerFor(itemRouter, "editor");
    const request = { id: input.choice.itemId };
    const raced = callerForDatabase(
      itemRouter,
      "editor",
      beforeStatements(db, item, [() => editor.saveWardrobe(input)], {
        operations: ["delete"],
      }),
    );
    expect(await raced.delete(request)).toMatchObject({
      success: false,
      message: expect.stringContaining("Delete incomplete"),
    });
    expect(await items.getDeleteImpact(request)).toMatchObject({
      inUse: true,
      ownerCount: 0,
      quantity: 0,
      wardrobeAis: [{ id, name: "Shipwright" }],
    });
    expect(await items.delete(request)).toMatchObject({
      success: false,
      message: expect.stringContaining("Shipwright"),
    });
    expect(await db.select().from(userCosmeticSlot)).toEqual([
      { userId: id, slot: input.slot, ...input.choice },
    ]);
  });
  it("outdates an AI proposal when its drop is deleted without a wardrobe override", async () => {
    const db = await getTestDatabase();
    await insertUserItems([{ userId: id, itemId: "wrong", dropChancePerc: 25 }]);
    await proposeOutfit((await loadActor()).version);
    const items = await callerFor(itemRouter, "editor");
    expect((await items.delete({ id: "wrong", force: true })).success).toBe(true);
    expect((await db.query.contentProposal.findFirst())?.status).toBe("OUTDATED");
  });
  it.each(["item", "variant"])(
    "outdates an AI proposal immediately when its wardrobe %s is deleted",
    async (target) => {
      const db = await getTestDatabase();
      const editor = await callerFor(aiRouter, "editor");
      const items = await callerFor(itemRouter, "editor");
      expect((await editor.saveWardrobe(input)).success).toBe(true);
      await proposeOutfit((await loadActor()).version);
      const result =
        target === "variant"
          ? await items.deleteItemVariant({ variantId: input.choice.variantId })
          : await items.delete({ id: input.choice.itemId, force: true });
      expect(result.success).toBe(true);
      expect((await db.query.contentProposal.findFirst())?.status).toBe("OUTDATED");
    },
  );
  it("outdates proposals based on the outfit and restores the original version on reset", async () => {
    const db = await getTestDatabase();
    const editor = await callerFor(aiRouter, "editor");
    const before = await loadActor();
    expect(before.version).toBe(contentVersion(before.editable));
    await proposeOutfit(before.version);
    expect((await editor.saveWardrobe(input)).success).toBe(true);
    expect((await db.query.contentProposal.findFirst())?.status).toBe("OUTDATED");
    expect((await loadActor()).version).toBe(
      contentVersion({
        ...before.editable,
        cosmeticSlots: [{ slot: input.slot, ...input.choice }],
      }),
    );
    const clear = { ...input, expected: input.choice, choice: null };
    expect((await editor.saveWardrobe(clear)).success).toBe(true);
    expect((await loadActor()).version).toBe(before.version);
  });
  it("clones the fitted variant over a stale override without activating armor or changing loot", async () => {
    const db = await getTestDatabase();
    const userId = "smith";
    await insertUsers([
      {
        userId,
        isAi: true,
        username: "Smith",
        avatar:
          "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIz5ShLwG3k4sAT0ftkQShaR5EpVFJWLueXM6co",
      },
    ]);
    await insertItems([
      {
        id: "sash",
        name: "Sash",
        slot: "WAIST",
        itemType: "ARMOR",
        characterProfile: "sash",
        characterColor: "brown",
      },
      { id: "stale", name: "Old belt", slot: "WAIST", characterProfile: "NONE" },
    ]);
    await db.insert(itemVariant).values({
      id: "dye",
      itemId: "sash",
      name: "Blue sash",
      image: "dye.png",
      costType: "MONEY",
      characterColor: "blue",
    });
    await insertUserItems([
      {
        userId,
        itemId: "sash",
        equipped: "WAIST",
        activeVariantId: "dye",
        dropChancePerc: 25,
      },
      { userId, itemId: "coat", equipped: "CHEST" },
    ]);
    await db.insert(userCosmeticSlot).values([
      { userId, slot: "FEET", itemId: "wrong" },
      { userId, slot: "WAIST", itemId: "stale" },
    ]);
    const original = resolveNpcEquipment((await findAiWardrobe(db, userId))!);
    expect(original?.layers.find((layer) => layer.slot === "WAIST")?.color).toBe(
      "blue",
    );
    const profile = await callerFor(profileRouter, "editor");
    const clone = await profile.cloneAi({ id: userId });
    expect(clone.success).toBe(true);
    expect(resolveNpcEquipment((await findAiWardrobe(db, clone.message))!)).toEqual(
      original,
    );
    const slots = await db
      .select()
      .from(userCosmeticSlot)
      .where(eq(userCosmeticSlot.userId, clone.message));
    expect(slots).toHaveLength(2);
    expect(slots).toEqual(
      expect.arrayContaining([
        { userId: clone.message, slot: "FEET", itemId: "wrong", variantId: null },
        { userId: clone.message, slot: "WAIST", itemId: "sash", variantId: "dye" },
      ]),
    );
    const inventory = await db
      .select()
      .from(userItem)
      .where(eq(userItem.userId, clone.message));
    expect(inventory).toHaveLength(2);
    for (const row of inventory) {
      expect(row).toMatchObject({
        equipped: "NONE",
        activeVariantId: null,
        dropChancePerc: 0,
      });
    }
  });
  it("previews, clones and resets a hidden costume without granting items, currency or unlocks", async () => {
    const db = await getTestDatabase();
    const editor = await callerFor(aiRouter, "editor");
    const start = await editor.getWardrobe({ id });
    expect(start?.choices.find((c) => c.variantId === "blue")?.visual).toMatchObject({
      profile: "leather-work-apron",
      color: "blue",
      materialColors: { trim: "gold" },
    });
    expect(start?.choices.some((c) => c.itemId === "unassigned")).toBe(false);
    const result = await editor.saveWardrobe(input);
    expect(result.success).toBe(true);
    const saved = await editor.getWardrobe({ id });
    expect(applyAiWardrobeUpdate(start, input, result.wardrobeUpdate!)).toEqual(saved!);
    expect(saved?.appearance.layers.find((x) => x.slot === "CHEST")).toMatchObject({
      color: "blue",
      materialColors: { trim: "gold" },
    });
    expect(saved?.appearance).toEqual(
      resolveNpcEquipment((await findAiWardrobe(db, id))!),
    );
    expect((await editor.saveWardrobe({ ...input, choice: null })).success).toBe(false);
    const clone = await (await callerFor(profileRouter, "editor")).cloneAi({ id });
    expect(clone.success).toBe(true);
    expect((await editor.getWardrobe({ id: clone.message }))?.appearance).toEqual(
      saved?.appearance,
    );
    expect(
      (await editor.saveWardrobe({ ...input, expected: input.choice, choice: null }))
        .success,
    ).toBe(true);
    expect((await editor.getWardrobe({ id }))?.appearance).toEqual(start?.appearance);
    expect((await editor.getWardrobe({ id: clone.message }))?.appearance).toEqual(
      saved?.appearance,
    );
    expect(await db.select().from(userCosmeticSlot)).toEqual([
      { userId: clone.message, slot: "CHEST", ...input.choice },
    ]);
    expect(await db.select().from(userItem)).toEqual([]);
    expect(await db.select().from(userCosmetic)).toEqual([]);
    expect(await db.select().from(userItemVariant)).toEqual([]);
    expect(
      await db.select().from(actionLog).where(eq(actionLog.relatedId, id)),
    ).toHaveLength(2);
  });
  it.each([
    [
      "6_c1fpF8YXIjoaLX0mIRT",
      IMG_AVATAR_DEFAULT,
      IMG_AVATAR_DEFAULT,
      "foundry-work-apron",
      "leather-work-apron",
      null,
    ],
    [
      "nqL-uL-Z_7I0iuowlpBDx",
      "https://ui0arpl8sm.ufs.sh/f/content-AbxRv9TmvsTq-cAw2S86G.webp",
      "https://ui0arpl8sm.ufs.sh/f/thumbnail-7UNXyc4Fbhrk6jVM6G_ge.png",
      "outfit-frayed-tunic",
      "ragged-wrap-tunic",
      "outfit-frayed-tunic-duskworn",
    ],
  ] as const)(
    "preserves the shared portrait and locked anchor for copies of %s",
    async (userId, image, thumbnail, itemId, characterProfile, variantId) => {
      const db = await getTestDatabase();
      const editor = await callerFor(aiRouter, "editor");
      const profile = await callerFor(profileRouter, "editor");
      await insertUsers([
        {
          userId,
          isAi: true,
          avatar: image,
          avatarLight: thumbnail,
          username: "Shared",
        },
      ]);
      await insertItems([
        {
          id: itemId,
          name: "Identifying garment",
          slot: "CHEST",
          itemType: "COSMETIC",
          inShop: false,
          characterProfile,
        },
      ]);
      // A deleted dye can still be referenced until the cosmetic slots are cleared.
      await db
        .insert(userCosmeticSlot)
        .values({ userId, itemId, slot: "CHEST", variantId });
      const original = await editor.getWardrobe({ id: userId });
      expect(original?.appearance.layers.find((x) => x.slot === "CHEST")?.profile).toBe(
        characterProfile,
      );
      const clone = await profile.cloneAi({ id: userId });
      expect(clone.success).toBe(true);
      const copy = await editor.getWardrobe({ id: clone.message });
      expect(copy?.appearance).toEqual(original?.appearance);
      expect(copy?.slots.some((x) => x.slot === "CHEST")).toBe(false);
      expect(
        (
          await editor.saveWardrobe({
            ...input,
            id: clone.message,
            expected: { itemId, variantId: null },
            choice: null,
          })
        ).success,
      ).toBe(false);
      const actor = (await findAiWardrobe(db, clone.message))!;
      expect(actor.cosmeticSlots).toMatchObject([{ itemId, variantId: null }]);
      expect(resolveNpcEquipment({ ...actor, isAi: false })).toBeUndefined();
      expect(resolveNpcEquipment({ ...actor, avatarLight: "other" })).toBeUndefined();
      expect(resolveNpcEquipment({ ...actor, cosmeticSlots: [] })).toBeUndefined();
      expect(resolveNpcEquipment({ ...actor, spriteWardrobe: null })).toBeUndefined();
    },
  );
  it("rejects other players, unknown art, stale variants and incompatible slots before any write", async () => {
    const db = await getTestDatabase();
    const player = await callerFor(aiRouter, "visitor");
    const editor = await callerFor(aiRouter, "editor");
    await expect(player.getWardrobe({ id })).rejects.toThrow(
      "Content editor access required",
    );
    expect((await player.saveWardrobe(input)).success).toBe(false);
    for (const target of ["visitor", "unknown"]) {
      expect(await editor.getWardrobe({ id: target })).toBeNull();
      expect((await editor.saveWardrobe({ ...input, id: target })).success).toBe(false);
    }
    for (const itemId of ["wrong", "unassigned", "absent"]) {
      expect(
        (await editor.saveWardrobe({ ...input, choice: { itemId, variantId: null } }))
          .success,
      ).toBe(false);
    }
    expect(
      (
        await editor.saveWardrobe({
          ...input,
          choice: { itemId: "coat", variantId: "absent" },
        })
      ).success,
    ).toBe(false);
    expect((await editor.saveWardrobe({ ...input, slot: "NONE" })).success).toBe(false);
    expect(await db.select().from(userCosmeticSlot)).toEqual([]);
    expect(await db.select().from(actionLog)).toEqual([]);
  });
});
