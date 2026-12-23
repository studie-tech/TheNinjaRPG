import { beforeEach, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { and, eq } from "drizzle-orm";
import {
  BLACKSTEEL_PROCTOR_AI_ID,
  IMG_AVATAR_DEFAULT,
  MAX_ITEM_VARIANTS,
} from "@/drizzle/constants";
import fittedProfiles from "@/drizzle/data/characterModels/fitted.json";
import {
  aiTransformation,
  gameAsset,
  item,
  itemVariant,
  jutsu,
  overworldAiPlacement,
  overworldAiPlacementQuest,
  quest,
  userCosmeticSlot,
  userData,
  userItem,
} from "@/drizzle/schema";
import { resolveNpcEquipment } from "@/libs/characterSprites/npcEquipment";
import { placementToSectorUser } from "@/libs/overworldAi";
import { resolveWorldActorAppearance } from "@/libs/rendering/world3d/actorAppearance";
import { fittedModelReferences } from "@/libs/rendering/world3d/fittedModelReferences";
import { listUserDataForProcessUsersForBattle } from "@/queries/combat";
import { listCosmeticSlots } from "@/queries/cosmetic";
import { selectActiveSectorPlacements } from "@/queries/overworldAi";
import { listStoryCast } from "@/queries/travel";
import { invalidateCharacterSceneCatalog } from "@/server/utils/caches/characterSceneCatalog";
import { invalidateOverworldSectorPlacements } from "@/server/utils/caches/overworldSectorPlacements";
import { characterManifestReferenceValidator } from "@/validators/characterManifest";
import { SummonTag } from "@/validators/combat";
import { AllObjectives } from "@/validators/objectives";
import {
  insertItems,
  insertJutsus,
  insertQuests,
  insertUserItems,
  insertUsers,
} from "../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
  runRawSql,
} from "../setup/testDatabase";

const avatar = "https://ui0arpl8sm.ufs.sh/f/lzAi8J-6y6bxAPPyL3POX.webp";
const userId = "81lnIP-q97gItQYWl5vWD";
const migration = await readFile(
  new URL(
    "../../drizzle/migrations/0235_heavy_supreme_intelligence.sql",
    import.meta.url,
  ),
  "utf8",
);
const costumeId = "foundry-work-apron";

describeWithDatabase("NPC visual equipment", () => {
  beforeEach(async () => {
    await resetTables(
      aiTransformation,
      gameAsset,
      item,
      itemVariant,
      jutsu,
      quest,
      userCosmeticSlot,
      userData,
      userItem,
      overworldAiPlacement,
      overworldAiPlacementQuest,
    );
    await Promise.all([
      invalidateCharacterSceneCatalog(),
      invalidateOverworldSectorPlacements(),
    ]);
  });
  it("assigns the hooked blade only to the unedited Hachiwara hand weapon", async () => {
    const db = await getTestDatabase();
    const id = "XCUHuOaoQqOs8HDZyt4Or";
    await insertItems([
      {
        id,
        name: "Hachiwara",
        itemType: "WEAPON",
        slot: "HAND",
        inShop: true,
        characterProfile: null,
        characterColor: null,
        characterMaterialColors: null,
      },
    ]);
    const readBlade = () => db.select().from(item).where(eq(item.id, id));
    await runRawSql(migration);
    await runRawSql(migration);
    expect(await readBlade()).toMatchObject([
      {
        characterProfile: "hachiwara",
        characterColor: "silver",
        characterMaterialColors: { trim: "gold" },
        inShop: true,
      },
    ]);
    expect(
      await db.select().from(gameAsset).where(eq(gameAsset.id, "hachiwara")),
    ).toMatchObject([
      {
        type: "CHARACTER",
        characterManifest: fittedProfiles.hachiwara.manifest,
      },
    ]);
    await db
      .update(item)
      .set({
        characterProfile: "NONE",
        characterColor: null,
        characterMaterialColors: null,
      })
      .where(eq(item.id, id));
    await runRawSql(migration);
    expect(await readBlade()).toMatchObject([
      { characterProfile: "NONE", characterColor: null },
    ]);
    await db.update(item).set({ characterProfile: null }).where(eq(item.id, id));
    await db
      .update(gameAsset)
      .set({
        characterManifest: characterManifestReferenceValidator.parse(
          fittedProfiles.dagger.manifest,
        ),
      })
      .where(eq(gameAsset.id, "hachiwara"));
    await runRawSql(migration);
    expect(await readBlade()).toMatchObject([{ characterProfile: null }]);
  });

  it("matches the academy instructor with no thumbnail and respects a staff replacement", async () => {
    const db = await getTestDatabase();
    const instructor = {
      userId: "academy-instructor",
      isAi: true,
      isSummon: false,
      avatar: "https://uploadthing.b-cdn.net/f/content-NBVEXpYD8aRhwFof6jq45.webp",
      avatarLight: null,
    };
    await insertBootDesign();
    await insertUsers([{ ...instructor, avatarLight: "staff.webp" }]);
    await runRawSql(migration);
    expect(await listCosmeticSlots(db, instructor.userId)).toEqual([]);
    await db
      .update(userData)
      .set({ avatarLight: null })
      .where(eq(userData.userId, instructor.userId));
    await runRawSql(migration);
    await runRawSql(migration);
    const cosmeticSlots = await listCosmeticSlots(db, instructor.userId);
    expect(cosmeticSlots.map(({ itemId }) => itemId).sort()).toEqual([
      "deck-warden-trousers",
      "outfit-academy-guards",
      "outfit-courier-boots",
      "outfit-long-guard-coat",
    ]);
    const outfit = resolveWorldActorAppearance(instructor);
    if (!outfit) throw Error("Missing academy instructor outfit");
    expect(outfit.body).toBe("female");
    expect(resolveNpcEquipment({ ...instructor, cosmeticSlots })).toEqual(outfit);
    expect(fittedModelReferences(outfit, lookupProfile)?.size).toBe(
      outfit.layers.length,
    );
  });

  it("equips the Bellworks humanoids with matching dyes and fitted layers", async () => {
    const db = await getTestDatabase();
    const actors = [
      {
        userId: "MZ2b5cPl1hENkmlW1ET9k",
        isAi: true,
        avatar: "https://ui0arpl8sm.ufs.sh/f/content-DmMCPGT03QeUWTUvU3LiX.webp",
        avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-wGgZ5Yp9oibuk9kJbeluA.png",
        count: 4,
      },
      {
        userId: "BrAB1Ao6pkr3uTOnfjhzn",
        isAi: true,
        avatar: "https://ui0arpl8sm.ufs.sh/f/content-rnc3jNgf5s6QLqPDGqOlF.webp",
        avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-JBKnGW2IF33LPcOHlOGoW.png",
        count: 5,
        gear: "scribe-kit",
      },
      {
        userId: "KvR7y_ebPhSHQ7ege43b0",
        isAi: true,
        avatar: "https://ui0arpl8sm.ufs.sh/f/content-vbeLKbGzdqybYdzHXB43D.webp",
        avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-IBM5hfJqf25q2mkxeOIs1.png",
        count: 5,
        gear: "bell-hammer",
      },
      {
        userId: "56z0IuiNUrBc2P6HHi2r5",
        isAi: true,
        avatar: "https://ui0arpl8sm.ufs.sh/f/content-FXT177HCfitw5HcwRPNGs.webp",
        avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-XbcuO6HfiX-wEATHqyNJk.png",
        count: 5,
        gear: "resonance-fork",
      },
    ];
    await insertUsers(actors.map(({ count: _count, gear: _gear, ...actor }) => actor));
    await insertBootDesign();
    await insertGarmentDesign(
      "footarmour",
      "Character footarmour",
      "3673ba339e8865945c024f4c4e9a0f672988e9db5f562505cdb79ed81e1ceb8b",
    );
    await insertGarmentDesign(
      "headwear-6c7ff7217b",
      "Swept Crest Helm",
      "93534a71816f86f357be981e32b477243ef6e3517ac99f3d4f4cae885d8a784a",
    );
    await insertGarmentDesign(
      "hood",
      "Character hood",
      "5cc26024f18b8c1fd5aa21090f293a201e918e25ae7bf7a840f9a92b7d96e4b8",
    );
    await insertGarmentDesign(
      "long-sleeved-field-wrap",
      "Long-sleeved field wrap",
      "168c03529701216fa48c28e087f33ed079299db592307df3da080ea3621bc913",
    );
    await insertGarmentDesign(
      "pants",
      "Character pants",
      "a422da05a86b3ee15069d477d9f4a1573db87347a0a72e9d0a4827bce6c38719",
    );
    await insertGarmentDesign(
      "plate",
      "Character plate",
      "65a49e937fe588f563891aa9b95b62b89308925098a3f204cb3c7fe619fdc118",
    );
    await insertGarmentDesign(
      "segmented-field-vest",
      "Segmented field vest",
      "8e2df0bf569c08f5ffd8f18b7568d3a1234ec37dbed6a05359fe2d9e0c3a0030",
    );

    await runRawSql(migration);
    await runRawSql(migration);
    const costumes = await db.select().from(item);
    for (const actor of actors) {
      const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
      expect(cosmeticSlots.length).toBe(actor.count);
      if (actor.gear === "resonance-fork" || !actor.gear) {
        const hood = cosmeticSlots.find(({ slot }) => slot === "HEAD");
        expect(hood?.itemId).toBe("outfit-watch-coif");
        expect(hood?.item?.characterProfile).toBe("watch-coif");
        expect(costumes.find(({ id }) => id === hood?.itemId)).toMatchObject({
          inShop: false,
          canBeTraded: false,
          preventBattleUsage: true,
          effects: [],
        });
      }
      if (actor.gear) {
        const gearSlot = actor.gear === "scribe-kit" ? "ITEM_1" : "HAND_1";
        const equipped = cosmeticSlots.find(({ slot }) => slot === gearSlot);
        expect(equipped?.itemId).toBe(`outfit-${actor.gear}`);
        expect(equipped?.item?.characterProfile).toBe(actor.gear);
        const costume = costumes.find(({ id }) => id === equipped?.itemId);
        expect(costume).toMatchObject({
          itemType: "COSMETIC",
          inShop: false,
          canBeTraded: false,
          preventBattleUsage: true,
          effects: [],
        });
      }
      const outfit = resolveWorldActorAppearance(actor);
      if (!outfit) throw Error("Missing Bellworks outfit");
      expect(resolveNpcEquipment({ ...actor, cosmeticSlots })).toEqual(outfit);
      expect(fittedModelReferences(outfit, lookupProfile)?.size).toBe(
        outfit.layers.length,
      );
    }
    // A replacement in an occupied hand belongs to the editor.
    const wardenId = "KvR7y_ebPhSHQ7ege43b0";
    await db
      .update(userCosmeticSlot)
      .set({ itemId: "outfit-resonance-fork" })
      .where(
        and(eq(userCosmeticSlot.userId, wardenId), eq(userCosmeticSlot.slot, "HAND_1")),
      );
    await runRawSql(migration);
    expect(
      (await listCosmeticSlots(db, wardenId)).find(({ slot }) => slot === "HAND_1")
        ?.itemId,
    ).toBe("outfit-resonance-fork");
  });

  it("equips matching trouser colors without replacing staff choices or unrelated portraits", async () => {
    const db = await getTestDatabase();
    const overseer = {
      userId: "5nfTe8PUxNO4ktfL1-OgP",
      isAi: true,
      isSummon: false,
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-5nfTe8PUxNO4ktfL1-OgP-main-4d1117c9265c.webp",
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-5nfTe8PUxNO4ktfL1-OgP-thumbnail-3dcd47ca534c.png",
    };
    const captain = {
      userId: "xTfDUSDalduRg43MlcCbO",
      isAi: true,
      isSummon: false,
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-QY69h271Nx9uHrBeR6jwW-main-b2d624ff6f62.webp",
      avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-6gg4LB4ngFIUeddXEl9nP.png",
    };
    const summon = {
      userId: "RPyVKLWMVYK6nkznxkJas",
      isAi: true,
      isSummon: true,
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RPyVKLWMVYK6nkznxkJas-main-772821913a45.webp",
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RPyVKLWMVYK6nkznxkJas-thumbnail-224a77740a5b.png",
    };
    const scout = {
      userId: "JBTjl1mvOWRfTPX0Igj03",
      isAi: true,
      isSummon: false,
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-JBTjl1mvOWRfTPX0Igj03-main-d255a2fffa3a.webp",
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-JBTjl1mvOWRfTPX0Igj03-thumbnail-4db30c39b6e3.png",
    };
    const tagwright = {
      userId: "1syezT0axWVQVgeOGN-LH",
      isAi: true,
      isSummon: false,
      avatar: "https://ui0arpl8sm.ufs.sh/f/OkZNMz2Mhc63nkBVZ3Lk9.webp",
      avatarLight:
        "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
    };
    const edited = {
      userId: "Pgf283U2EcKNnhacBQJmV",
      isAi: true,
      isSummon: false,
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Pgf283U2EcKNnhacBQJmV-main-52d39fdd5312.webp",
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Pgf283U2EcKNnhacBQJmV-thumbnail-beb2b2e5a12b.png",
    };
    const other = {
      userId: "I6bph15IwA0--iAwacxIn",
      isAi: true,
      isSummon: false,
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-I6bph15IwA0--iAwacxIn-main-1789ed5e0875.webp",
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-I6bph15IwA0--iAwacxIn-thumbnail-d6de605cd022.png",
    };
    await insertUsers([
      overseer,
      captain,
      summon,
      scout,
      tagwright,
      { ...edited, avatarLight: "replaced" },
      { ...other, isAi: false },
    ]);
    await insertItems([{ id: "custom", slot: "LEGS" }]);
    await db
      .insert(userCosmeticSlot)
      .values({ userId: tagwright.userId, slot: "LEGS", itemId: "custom" });
    await runRawSql(migration);
    await runRawSql(migration);
    for (const id of ["field-bindings", "training-slacks"]) {
      expect(await db.select().from(item).where(eq(item.id, id))).toMatchObject([
        {
          itemType: "COSMETIC",
          inShop: false,
          preventBattleUsage: true,
          canBeTraded: false,
          effects: [],
        },
      ]);
    }
    for (const [actor, itemId, variantId] of [
      [overseer, "training-slacks", "training-slacks-black-leather"],
      [captain, "field-bindings", "field-bindings-black-leather"],
      [summon, "training-slacks", "training-slacks-slate-edging"],
      [scout, "field-bindings", null],
    ] as const) {
      const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
      expect(cosmeticSlots.filter((row) => row.slot === "LEGS")).toMatchObject([
        { slot: "LEGS", itemId, variantId },
      ]);
      const outfit = resolveWorldActorAppearance(actor);
      if (!outfit) throw Error("Missing registered outfit");
      const dressed = resolveNpcEquipment({ ...actor, cosmeticSlots });
      expect(dressed).toEqual(outfit);
      expect(fittedModelReferences(outfit, lookupProfile)).toBeDefined();
    }
    expect(await listCosmeticSlots(db, tagwright.userId)).toMatchObject([
      { slot: "LEGS", itemId: "custom" },
    ]);
    for (const actor of [edited, other])
      expect(await listCosmeticSlots(db, actor.userId)).toEqual([]);
    expect(await db.select().from(userItem)).toHaveLength(0);
  });

  it("preserves authored layers when equipping chest pieces and shared trouser dyes", async () => {
    const db = await getTestDatabase();
    const outfits = [
      {
        actor: {
          userId: "f8F9ZRiwifvb5qkFVXW0W",
          isAi: true,
          isSummon: false,
          avatar:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-f8F9ZRiwifvb5qkFVXW0W-main-d5db3c80aea1.webp",
          avatarLight:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-f8F9ZRiwifvb5qkFVXW0W-thumbnail-a491bce6d674.png",
        },
        slot: "CHEST",
        itemId: "outfit-tide-wrap",
        variantId: null,
      },
      {
        actor: {
          userId: "WxsmoaAoV0y8vqcWYw96y",
          isAi: true,
          isSummon: false,
          avatar:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-WxsmoaAoV0y8vqcWYw96y-main-a44d592648f5.webp",
          avatarLight:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-WxsmoaAoV0y8vqcWYw96y-thumbnail-804a2a725bf9.png",
        },
        slot: "CHEST",
        itemId: "outfit-winter-guard-vest",
        variantId: null,
      },
      {
        actor: {
          userId: "BUxrRsXKaEEPV01CUKbl6",
          isAi: true,
          isSummon: false,
          avatar:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-BUxrRsXKaEEPV01CUKbl6-main-2cfc68fccf4b.webp",
          avatarLight:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-BUxrRsXKaEEPV01CUKbl6-thumbnail-7361fd6a3c91.png",
        },
        slot: "CHEST",
        itemId: "outfit-court-coat",
        variantId: "outfit-court-coat-royal-purple",
      },
      {
        actor: {
          userId: "Vg5Tqp6mBvOJsm5zPMpdv",
          isAi: true,
          isSummon: false,
          avatar:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Vg5Tqp6mBvOJsm5zPMpdv-main-6727156fd8c8.webp",
          avatarLight:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Vg5Tqp6mBvOJsm5zPMpdv-thumbnail-9fe48d3fa557.png",
        },
        slot: "LEGS",
        itemId: "deck-warden-trousers",
        variantId: "deck-warden-trousers-black-fittings",
      },
    ] as const;
    await insertUsers(outfits.map(({ actor }) => actor));
    await runRawSql(migration);
    await runRawSql(migration);
    for (const row of await db.select().from(item)) {
      if (!row.id.startsWith("outfit-")) continue;
      expect(row).toMatchObject({
        itemType: "COSMETIC",
        inShop: false,
        preventBattleUsage: true,
        canBeTraded: false,
        effects: [],
      });
    }
    for (const variant of await db.select().from(itemVariant)) {
      expect(variant.order).toBeGreaterThan(0);
      expect(variant.order).toBeLessThanOrEqual(MAX_ITEM_VARIANTS);
    }
    for (const { actor, slot, itemId, variantId } of outfits) {
      const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
      expect(cosmeticSlots.filter((row) => row.slot === slot)).toMatchObject([
        { slot, itemId, variantId },
      ]);
      if (itemId === "outfit-court-coat") {
        expect(cosmeticSlots.map((row) => row.itemId).sort()).toEqual(
          [itemId, "outfit-jester-cap", "outfit-wanderer-trousers"].sort(),
        );
      }
      const outfit = resolveWorldActorAppearance(actor);
      const dressed = resolveNpcEquipment({ ...actor, cosmeticSlots });
      if (!outfit || !dressed) throw Error("Missing registered outfit");
      expect(dressed).toEqual(outfit);
      expect(fittedModelReferences(dressed, lookupProfile)).toBeDefined();
    }
    expect(await db.select().from(userItem)).toHaveLength(0);
  });

  it("shares monastery clothing while preserving each monk's kimono dye", async () => {
    const db = await getTestDatabase();
    const monks = [
      {
        actor: {
          userId: "AIABq5Kv3gNGmp2shUDt6",
          avatar:
            "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzedn8ox9S8VReqhaitN7XMmEsl9YOz6rxW2kD",
          avatarLight:
            "https://ui0arpl8sm.ufs.sh/f/thumbnail-3ZHJFT9WSzbgKEm2CXmQV.png",
          isAi: true,
          isSummon: false,
        },
        variantId: "ash-travel-kimono-gold-panels",
      },
      {
        actor: {
          userId: "gfYxL5ZbAOQkuPIApmZhJ",
          avatar:
            "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzEuOg3K7jK2JvnHgLOldXB4NmbqQcF6a89ZUi",
          avatarLight:
            "https://ui0arpl8sm.ufs.sh/f/thumbnail-vJjYe5m8ZkxtP0OQ9ymBR.png",
          isAi: true,
          isSummon: false,
        },
        variantId: "ash-travel-kimono-gray-and-gold",
      },
    ];
    await insertUsers(monks.map(({ actor }) => actor));
    await runRawSql(migration);
    await runRawSql(migration);
    const garments = await db.select().from(item);
    for (const { actor, variantId } of monks) {
      const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
      expect(
        cosmeticSlots
          .map(({ slot, itemId, variantId }) => ({ slot, itemId, variantId }))
          .sort((a, b) => a.slot.localeCompare(b.slot)),
      ).toEqual([
        { slot: "CHEST", itemId: "ash-travel-kimono", variantId },
        { slot: "FEET", itemId: "outfit-academy-sandals", variantId: null },
        { slot: "LEGS", itemId: "outfit-monastery-slacks", variantId: null },
      ]);
      for (const { itemId } of cosmeticSlots)
        expect(garments.find((row) => row.id === itemId)).toMatchObject({
          itemType: "COSMETIC",
          inShop: false,
          preventBattleUsage: true,
          canBeTraded: false,
          effects: [],
        });
      const original = resolveWorldActorAppearance(actor);
      expect(original).toBeDefined();
      expect(resolveNpcEquipment({ ...actor, cosmeticSlots })).toEqual(original);
    }
    expect(await db.select().from(userItem)).toHaveLength(0);
  });

  it("keeps the registered clothing and head layers when using shared dyes and non-shop outfits", async () => {
    const db = await getTestDatabase();
    const actors = [
      {
        actor: {
          userId: "3-2jbHJN_4IjEs4765e91",
          avatar:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3-2jbHJN_4IjEs4765e91-main-d5ad27158537.webp",
          avatarLight:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3-2jbHJN_4IjEs4765e91-thumbnail-7da75a3faa0f.png",
          isAi: true,
          isSummon: false,
        },
        slot: "CHEST",
        itemId: "outfit-tidal-robe",
        variantId: null,
      },
      {
        actor: {
          userId: "bCTTWqMLn_clRjR21aB2N",
          avatar:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-bCTTWqMLn_clRjR21aB2N-main-026fa96d4dcf.webp",
          avatarLight:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-bCTTWqMLn_clRjR21aB2N-thumbnail-9f0e325d50e3.png",
          isAi: true,
          isSummon: false,
        },
        slot: "CHEST",
        itemId: "outfit-frayed-tunic",
        variantId: null,
      },
      {
        actor: {
          userId: "5C-jm87KVb4r0w4NAaOoV",
          avatar:
            "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzphGdIHUCToatIj3q1EcUVmCM7KRrQ2d4ObS0",
          avatarLight:
            "https://ui0arpl8sm.ufs.sh/f/thumbnail-VykZ_I33dlu2TwNm9aDiE.png",
          isAi: true,
          isSummon: false,
        },
        slot: "HEAD",
        itemId: "outfit-scaled-hood",
        variantId: null,
      },
      {
        actor: {
          userId: BLACKSTEEL_PROCTOR_AI_ID,
          avatar:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-main-fcbea1b32546.webp",
          avatarLight:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-thumbnail-b6b3f4d1f36b.png",
          isAi: true,
          isSummon: false,
        },
        slot: "CHEST",
        itemId: "outfit-watch-tunic",
        variantId: "outfit-watch-tunic-white-wraps",
      },
      {
        actor: {
          userId: "97U7ui81xEMFFVz1Isn-z",
          avatar:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-97U7ui81xEMFFVz1Isn-z-main-17401b3d5ba7.webp",
          avatarLight:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-97U7ui81xEMFFVz1Isn-z-thumbnail-db5af56b34dd.png",
          isAi: true,
          isSummon: false,
        },
        slot: "CHEST",
        itemId: "outfit-watch-tunic",
        variantId: "outfit-watch-tunic-gray-fittings",
      },
      {
        actor: {
          userId: "7T_S65RAV7gVg9AsfKlMK",
          avatar:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7T_S65RAV7gVg9AsfKlMK-main-56947ece2205.webp",
          avatarLight:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7T_S65RAV7gVg9AsfKlMK-thumbnail-4f06a4726b3a.png",
          isAi: true,
          isSummon: false,
        },
        slot: "CHEST",
        itemId: "outfit-watch-tunic",
        variantId: null,
      },
      {
        actor: {
          userId: "blacksteel-masked-courier",
          avatar:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-gocAYWKP6NwO3YXFHfPV_-main-60ab311f15ee.webp",
          avatarLight:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-gocAYWKP6NwO3YXFHfPV_-thumbnail-84e05b831101.png",
          isAi: true,
          isSummon: false,
        },
        slot: "CHEST",
        itemId: "outfit-ember-tunic",
        variantId: "outfit-ember-tunic-charcoal",
      },
    ] as const;
    await insertUsers(actors.map(({ actor }) => actor));
    for (const [id, sha256, url, bytes] of [
      [
        "tunic-aad010a02b",
        "d7972b3820fd5cf39cfa9277dea9bcb863aacabb780f184c156cf03159660814",
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJHo4UCwQvYURJhgs76VZtf9wxpMa13Cq0iOnr",
        6166,
      ],
      [
        "tunic-26461ceca3",
        "620885147c1e48e7354d509ae0fbfef926a10ed303704bb031087fce031c3f97",
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRcSFHXx0udmODoNtpa0FMcwI4k2Eq7nJhyvj",
        3856,
      ],
    ] as const) {
      await db.insert(gameAsset).values({
        id,
        name: id,
        type: "CHARACTER",
        image: "https://uploadthing.b-cdn.net/f/tunic-image",
        frames: 1,
        speed: 1,
        licenseDetails: "",
        url: "",
        onInitialBattleField: false,
        hidden: false,
        characterManifest: {
          url,
          sha256,
          bytes,
          category: "equipment",
        },
      });
    }
    await runRawSql(migration);
    await runRawSql(migration);
    for (const { actor, slot, itemId, variantId } of actors) {
      const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
      expect(cosmeticSlots.filter((row) => row.slot === slot)).toMatchObject([
        { slot, itemId, variantId },
      ]);
      expect(await db.select().from(item).where(eq(item.id, itemId))).toMatchObject([
        {
          itemType: "COSMETIC",
          inShop: false,
          preventBattleUsage: true,
          canBeTraded: false,
          effects: [],
        },
      ]);
      const outfit = resolveWorldActorAppearance(actor);
      if (!outfit) throw Error("Missing registered outfit");
      expect(resolveNpcEquipment({ ...actor, cosmeticSlots })).toEqual(outfit);
    }
    const [proctor] = await listStoryCast(db, [BLACKSTEEL_PROCTOR_AI_ID]);
    if (!proctor) throw Error("Missing story proctor");
    expect(resolveNpcEquipment({ ...proctor, isAi: true })).toEqual(
      resolveWorldActorAppearance({ ...proctor, isAi: true }),
    );
    expect(await db.select().from(userItem)).toHaveLength(0);
  });

  it("skips a new trouser assignment when its dye has been edited", async () => {
    const db = await getTestDatabase();
    await runRawSql(migration);
    await db
      .update(itemVariant)
      .set({ characterColor: "red" })
      .where(eq(itemVariant.id, "training-slacks-slate-edging"));
    const actor = {
      userId: "RPyVKLWMVYK6nkznxkJas",
      isAi: true,
      isSummon: true,
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RPyVKLWMVYK6nkznxkJas-main-772821913a45.webp",
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RPyVKLWMVYK6nkznxkJas-thumbnail-224a77740a5b.png",
    };
    await insertUsers([actor]);
    await runRawSql(migration);
    expect(await listCosmeticSlots(db, actor.userId)).toEqual([]);
    expect(
      await db
        .select({ color: itemVariant.characterColor })
        .from(itemVariant)
        .where(eq(itemVariant.id, "training-slacks-slate-edging")),
    ).toEqual([{ color: "red" }]);
  });

  it("equips three trial forms without changing staff dyes or shared portraits", async () => {
    const db = await getTestDatabase();
    const actor = {
      userId: "creator-trial-student",
      avatar:
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuPc3g1CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b",
      avatarLight:
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrtvrVLqhuJPmdY8zI2ptZXAoEj1c6BMKvrQO",
      isAi: true,
    };
    const second = {
      userId: "creator-trial-genin",
      avatar:
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJh2nXBjMfUBdnwAX5LTajlNc4mrgzi0RJtqpM",
      avatarLight:
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJypy1jpukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp",
      isAi: true,
    };
    const third = {
      userId: "creator-trial-chunin",
      avatar:
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ53hXBY797jl4ubX8xrRqTZasyMp2WA5eLGUP",
      avatarLight:
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2ME4mqukVH2MI5Lo4ehEfAXvZdcmtWqPg7r",
      isAi: true,
    };
    const copy = { ...actor, userId: "unrelated-trial" };
    await insertUsers([actor, second, third, copy]);
    await db.insert(gameAsset).values(
      (["headband-tied", "plate", "footarmour"] as const).map((id) => ({
        id,
        name: id,
        type: "CHARACTER" as const,
        image: "https://uploadthing.b-cdn.net/f/tied-band",
        frames: 1,
        speed: 1,
        licenseDetails: "",
        url: "",
        onInitialBattleField: false,
        hidden: false,
        characterManifest: characterManifestReferenceValidator.parse({
          ...fittedProfiles[id].manifest,
          sha256: fittedProfiles[id].source,
        }),
      })),
    );
    await runRawSql(migration);
    await runRawSql(migration);
    const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
    expect(cosmeticSlots.map((x) => x.itemId).sort()).toEqual([
      "deck-warden-trousers",
      "indigo-field-wrap",
      "indigo-sandals",
      "indigo-tie",
    ]);
    expect(cosmeticSlots.find((x) => x.slot === "LEGS")?.variantId).toBe(
      "silver-joints",
    );
    expect(await listCosmeticSlots(db, copy.userId)).toHaveLength(0);
    const appearance = resolveWorldActorAppearance(actor);
    expect(resolveNpcEquipment({ ...actor, cosmeticSlots })).toEqual(appearance);
    if (!appearance) throw Error("Missing trial outfit");
    const refs = fittedModelReferences(appearance, lookupProfile);
    expect(refs?.get("smooth-face-mask")?.sha256).toBe(
      fittedProfiles["smooth-face-mask"].withClockworkMask.sha256,
    );
    const turboSlots = await listCosmeticSlots(db, second.userId);
    expect(turboSlots.map((r) => r.itemId).sort()).toEqual([
      "deck-warden-trousers",
      "indigo-tie",
      "indigo-trial-scarf",
      "pulse-boots",
      "pulse-plate",
    ]);
    const turbo = resolveWorldActorAppearance(second);
    if (!turbo) throw Error("Missing second trial outfit");
    expect(resolveNpcEquipment({ ...second, cosmeticSlots: turboSlots })).toEqual(
      turbo,
    );
    const secondRefs = fittedModelReferences(turbo, lookupProfile);
    expect(secondRefs?.get("gloves")).toEqual(refs?.get("gloves"));
    expect(secondRefs?.get("plate")?.sha256).toBe(
      fittedProfiles.plate.withPulsePlates.sha256,
    );
    expect(secondRefs?.get("panelled-field-trousers")).not.toEqual(
      refs?.get("panelled-field-trousers"),
    );
    const finalSlots = await listCosmeticSlots(db, third.userId);
    expect(Object.fromEntries(finalSlots.map((r) => [r.itemId, r.variantId]))).toEqual({
      "indigo-tie": "amethyst-tie",
      "pulse-plate": "amethyst-plate",
      "pulse-boots": "amethyst-boots",
      "skyglass-sash": "amethyst-sash",
      "deck-warden-trousers": "night-watch-trousers",
    });
    const finalForm = resolveWorldActorAppearance(third);
    if (!finalForm) throw Error("Missing third trial outfit");
    expect(resolveNpcEquipment({ ...third, cosmeticSlots: finalSlots })).toEqual(
      finalForm,
    );
    const finalRefs = fittedModelReferences(finalForm, lookupProfile);
    expect(finalRefs?.get("plate")?.sha256).toBe(
      fittedProfiles.plate.withAmethystPlates.sha256,
    );
    expect(finalRefs?.get("headband-tied")).toEqual(secondRefs?.get("headband-tied"));
    await db
      .update(itemVariant)
      .set({ characterColor: "red" })
      .where(eq(itemVariant.id, "amethyst-boots"));
    await db.delete(userCosmeticSlot);
    await db
      .update(itemVariant)
      .set({ characterColor: "red" })
      .where(eq(itemVariant.id, "silver-joints"));
    await db
      .update(item)
      .set({ characterColor: "red" })
      .where(eq(item.id, "pulse-plate"));
    await db.update(item).set({ inShop: true }).where(eq(item.id, "indigo-tie"));
    await runRawSql(migration);
    expect(
      (await listCosmeticSlots(db, actor.userId)).map((row) => row.slot).sort(),
    ).toEqual(["CHEST", "FEET"]);
    expect(
      (await listCosmeticSlots(db, second.userId)).map((row) => row.slot).sort(),
    ).toEqual(["FEET", "ITEM_1"]);
    expect(
      (await listCosmeticSlots(db, third.userId)).map((row) => row.slot).sort(),
    ).toEqual(["LEGS", "WAIST"]);
    await db.delete(userCosmeticSlot);
    await db
      .update(userData)
      .set({ avatarLight: "https://uploadthing.b-cdn.net/f/custom" })
      .where(eq(userData.userId, actor.userId));
    await runRawSql(migration);
    expect(await listCosmeticSlots(db, actor.userId)).toHaveLength(0);
  });

  it("shares the ship crew dyes without changing the published outfits or staff choices", async () => {
    const db = await getTestDatabase();
    const crew = [
      {
        userId: "kW67ukAMLxHk-_geH7OVN",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-v7T9_XdGMfP46em0dPuBc-main-84598d9f5e8a.webp",
        isAi: true,
      },
      {
        userId: "y3z0Y3NTb9VS0VLWSj9Ox",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-0PZU_FvlbM3ErYGlD5r56-main-e3de85db0334.webp",
        isAi: true,
      },
      {
        userId: "3lqAf9rhGsYLuzraoCstv",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-main-782112d1afca.webp",
        isAi: true,
      },
    ] as const;
    await insertUsers([...crew]);
    await db.insert(gameAsset).values({
      id: "shoes-253094259c",
      name: "Steel boots",
      type: "CHARACTER",
      image: "https://uploadthing.b-cdn.net/f/boots-image",
      frames: 1,
      speed: 1,
      licenseDetails: "",
      url: "",
      onInitialBattleField: false,
      hidden: false,
      characterManifest: {
        url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJv0RZPpEmSnXwslYEpV1yOeNL8gMtqhjPdf36",
        sha256: "32b97a88b4134c0ede097bc2f5880ecdababedf3233584daf89cf5171de96e81",
        bytes: 2923,
        category: "equipment",
      },
    });
    await runRawSql(migration);
    for (const member of crew)
      expect(await listCosmeticSlots(db, member.userId)).toHaveLength(0);
    await insertQuests([
      {
        id: "voyage",
        hidden: false,
        content: {
          objectives: crew.map(({ userId }) =>
            AllObjectives.parse({
              id: userId,
              task: "start_battle",
              opponentAIs: [{ ids: [userId], number: 1 }],
            }),
          ),
        },
      },
    ]);
    await runRawSql(migration);
    await runRawSql(migration);
    for (const [index, member] of crew.entries()) {
      const cosmeticSlots = await listCosmeticSlots(db, member.userId);
      expect(cosmeticSlots.map((s) => s.variantId ?? s.itemId).sort()).toEqual(
        index === 2
          ? ["skyglass-boots", "skyglass-cuirass", "skyglass-hood", "skyglass-sash"]
          : ["wayfinder-coat", "wayfinder-hood"],
      );
      expect(resolveNpcEquipment({ ...member, cosmeticSlots })).toEqual(
        resolveWorldActorAppearance(member),
      );
    }
    await db
      .delete(userCosmeticSlot)
      .where(eq(userCosmeticSlot.userId, crew[0].userId));
    await db
      .update(itemVariant)
      .set({ characterColor: "blue" })
      .where(eq(itemVariant.id, "wayfinder-hood"));
    await runRawSql(migration);
    expect((await listCosmeticSlots(db, crew[0].userId)).map((s) => s.slot)).toEqual([
      "CHEST",
    ]);
    expect(await db.select().from(userItem)).toHaveLength(0);
  });
  it("selects the villager only for the equipped template sharing the outbreak portrait", async () => {
    const db = await getTestDatabase();
    const actor = {
      userId: "nqL-uL-Z_7I0iuowlpBDx",
      avatar: "https://ui0arpl8sm.ufs.sh/f/content-AbxRv9TmvsTq-cAw2S86G.webp",
      avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-7UNXyc4Fbhrk6jVM6G_ge.png",
      isAi: true,
      isSummon: false,
    };
    const others = [
      "TK7UuEQqnlJm0s1M66-EX",
      "uzlBfwiKdcH44ZZ0ZGw16",
      "vxW8lqo2cZEhZpygev-Vs",
    ].map((userId) => ({ ...actor, userId }));
    await insertGarmentDesign(
      "trousers-bb15e97355",
      "Woodland trousers",
      "7eea94f765a768f738c00c7d9c8b473fea6db32e0bdfc3926c1bcf50628739d2",
      {
        url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJoVKafcZ9MPZpHJ7VliuEWDfATdxhv62SXnm4",
        bytes: 4104,
      },
    );
    await insertUsers([actor, ...others]);
    await runRawSql(migration);
    await runRawSql(migration);
    const rows = await listUserDataForProcessUsersForBattle(db, [
      actor.userId,
      ...others.map((row) => row.userId),
    ]);
    expect(rows).toHaveLength(4);
    const villager = rows.find((row) => row.userId === actor.userId)!;
    const { cosmeticSlots } = villager;
    expect(cosmeticSlots.map((s) => s.slot).sort()).toEqual([
      "CHEST",
      "FEET",
      "LEGS",
      "WAIST",
    ]);
    for (const row of rows) {
      expect(resolveWorldActorAppearance(row)).toBeUndefined();
      if (row.userId === actor.userId) continue;
      expect(row.cosmeticSlots).toHaveLength(0);
      expect(resolveNpcEquipment({ ...row, cosmeticSlots })).toBeUndefined();
    }
    const look = resolveNpcEquipment(villager);
    if (!look) throw Error("Missing villager equipment");
    expect(fittedModelReferences(look, lookupProfile)?.size).toBe(look.layers.length);
    expect(look.layers.find((layer) => layer.slot === "head")?.profile).toBe(
      "skeletal-visage",
    );
    expect(look.layers.find((layer) => layer.slot === "CHEST")).toMatchObject({
      profile: "ragged-wrap-tunic",
      color: "purple",
    });
    expect(look.layers.find((layer) => layer.slot === "WAIST")?.color).toBe("purple");
    for (const change of [
      { isAi: false },
      { avatar: "changed" },
      { avatarLight: "changed" },
      { cosmeticSlots: cosmeticSlots.filter((s) => s.slot !== "CHEST") },
    ])
      expect(resolveNpcEquipment({ ...villager, ...change })).toBeUndefined();
    expect(await db.select().from(userItem)).toHaveLength(0);
  });
  it("limits the shipwright outfit to the equipped quest template despite its shared portrait", async () => {
    const db = await getTestDatabase();
    const actor = {
      userId: "6_c1fpF8YXIjoaLX0mIRT",
      isAi: true,
      avatar: IMG_AVATAR_DEFAULT,
      avatarLight: IMG_AVATAR_DEFAULT,
    };
    const other = { ...actor, userId: "unrelated" };
    await insertUsers([actor, other]);
    await runRawSql(migration);
    expect(await listCosmeticSlots(db, actor.userId)).toHaveLength(0);
    await insertQuests([
      {
        id: "pCFFWT8ZNDMfXCrvR-0hk",
        hidden: false,
        content: {
          objectives: [
            AllObjectives.parse({
              id: "encounter",
              task: "start_battle",
              opponentAIs: [{ ids: [actor.userId], number: 1 }],
            }),
          ],
        },
      },
    ]);
    await runRawSql(migration);
    await runRawSql(migration);
    const [loaded] = await listUserDataForProcessUsersForBattle(db, [actor.userId]);
    const cosmeticSlots = loaded!.cosmeticSlots;
    expect(cosmeticSlots.map((s) => s.itemId).sort()).toEqual([
      "deck-warden-trousers",
      "foundry-work-apron",
    ]);
    expect(await listCosmeticSlots(db, other.userId)).toHaveLength(0);
    expect(resolveWorldActorAppearance(actor)).toBeUndefined();
    expect(resolveNpcEquipment(actor)).toBeUndefined();
    expect(resolveNpcEquipment({ ...other, cosmeticSlots })).toBeUndefined();
    expect(
      resolveNpcEquipment({ ...actor, isAi: false, cosmeticSlots }),
    ).toBeUndefined();
    expect(
      resolveNpcEquipment({ ...actor, avatarLight: "changed", cosmeticSlots }),
    ).toBeUndefined();
    expect(
      resolveNpcEquipment({
        ...actor,
        cosmeticSlots: cosmeticSlots.filter((s) => s.slot !== "CHEST"),
      }),
    ).toBeUndefined();
    const resolved = resolveNpcEquipment(loaded!);
    expect(resolved?.layers.find((l) => l.slot === "CHEST")?.profile).toBe(
      "leather-work-apron",
    );
    expect(resolved?.layers.find((l) => l.slot === "legs")?.profile).toBe(
      "panelled-field-trousers",
    );
    expect(resolved?.layers.find((l) => l.slot === "feet")?.profile).toBe("boots");
    await db.insert(overworldAiPlacement).values({
      id: "shipyard",
      aiTemplateUserId: actor.userId,
      interactionType: "FRIENDLY",
      sectorList: [],
    });
    const [placement] = await selectActiveSectorPlacements(db);
    expect(resolveNpcEquipment(placement!.aiTemplate!)).toEqual(resolved);
    await insertWardenShoes();
    await runRawSql(migration);
    const fitted = resolveNpcEquipment({
      ...actor,
      cosmeticSlots: await listCosmeticSlots(db, actor.userId),
    });
    expect(fitted?.layers.find((l) => l.slot === "feet")?.profile).toBe(
      "shoes-9c8907d1e0",
    );
    for (const appearance of [resolved, fitted]) {
      if (!appearance) throw new Error("Missing shipwright equipment");
      const refs = fittedModelReferences(appearance, lookupProfile);
      expect(refs?.size).toBe(appearance.layers.length);
      expect(refs?.get("beard-full")?.sha256).toBe(
        fittedProfiles["beard-full"].manifest.sha256,
      );
    }
    expect(await db.select().from(userItem)).toHaveLength(0);
  });
  it("shares the blossom kimono with the arena avatar and fits only an unchanged skirt", async () => {
    const db = await getTestDatabase();
    const actor = {
      userId: "2ynvJXB7NSFaa-Ygyuy_c",
      isAi: true,
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2ynvJXB7NSFaa-Ygyuy_c-main-3905dd4ba72b.webp",
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2ynvJXB7NSFaa-Ygyuy_c-thumbnail-1d4d1c113295.png",
      inArena: true,
    } as const;
    await insertUsers([{ ...actor, inArena: false }]);
    await runRawSql(migration);
    expect(await listCosmeticSlots(db, actor.userId)).toHaveLength(0);
    await db
      .update(userData)
      .set({ inArena: true })
      .where(eq(userData.userId, actor.userId));
    await runRawSql(migration);
    expect(
      (await listCosmeticSlots(db, actor.userId)).map((s) => s.slot).sort(),
    ).toEqual(["CHEST", "HEAD", "WAIST"]);
    await db.insert(gameAsset).values({
      id: "skirt",
      name: "Skirt",
      type: "CHARACTER",
      image: "https://uploadthing.b-cdn.net/f/skirt-image",
      frames: 1,
      speed: 1,
      licenseDetails: "",
      url: "",
      onInitialBattleField: false,
      hidden: false,
      characterManifest: {
        url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJRc1Sl9p0udmODoNtpa0FMcwI4k2Eq7nJhyvj",
        sha256: "2cc2acbe21d922b1e7d50c3ff1e9973cb19016acaab68667e9011a6ca3a5b5e0",
        bytes: 4607,
        category: "equipment",
      },
    });
    await runRawSql(migration);
    await runRawSql(migration);
    const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
    expect(cosmeticSlots.map((s) => s.itemId).sort()).toEqual([
      "blossom-travel-kimono",
      "daybreak-crown",
      "daybreak-skirt",
      "daybreak-train",
    ]);
    const appearance = resolveWorldActorAppearance(actor);
    expect(appearance?.layers.find((l) => l.slot === "WAIST")?.profile).toBe(
      "daybreak-train",
    );
    expect(resolveNpcEquipment({ ...actor, cosmeticSlots })).toEqual(appearance);
    expect(resolveWorldActorAppearance({ ...actor, avatar: null })).toEqual(appearance);
  });
  it("uses the doll wardrobe only for a published hunt and preserves a staff-edited kimono dye", async () => {
    const db = await getTestDatabase();
    const actor = {
      userId: "x8WbnaeJe4fkH-vCi4itG",
      isAi: true,
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-x8WbnaeJe4fkH-vCi4itG-main-e58bfa93e1e4.webp",
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-x8WbnaeJe4fkH-vCi4itG-thumbnail-49f68c4f7a03.png",
    } as const;
    await insertUsers([actor]);
    await insertQuests([
      {
        id: "hunt",
        hidden: true,
        content: {
          objectives: [
            AllObjectives.parse({
              id: "encounter",
              task: "win_encounter_at_location",
              sector: 50,
              attackers: [{ ids: [actor.userId], number: 100 }],
            }),
          ],
        },
      },
    ]);
    await runRawSql(migration);
    expect(await listCosmeticSlots(db, actor.userId)).toHaveLength(0);
    await db.update(quest).set({ hidden: false }).where(eq(quest.id, "hunt"));
    await runRawSql(migration);
    await runRawSql(migration);
    const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
    expect(cosmeticSlots.map((s) => s.variantId ?? s.itemId).sort()).toEqual([
      "thread-doll-mask",
      "thread-kimono",
      "thread-streamers",
    ]);
    const appearance = resolveWorldActorAppearance(actor);
    expect(appearance?.layers.find((l) => l.slot === "WAIST")?.profile).toBe(
      "thread-streamers",
    );
    expect(resolveNpcEquipment({ ...actor, cosmeticSlots })).toEqual(appearance);
    expect(resolveWorldActorAppearance({ ...actor, avatar: null })).toEqual(appearance);
    await db.delete(userCosmeticSlot).where(eq(userCosmeticSlot.userId, actor.userId));
    await db
      .update(itemVariant)
      .set({ characterColor: "blue" })
      .where(eq(itemVariant.id, "thread-kimono"));
    await runRawSql(migration);
    expect(
      (await listCosmeticSlots(db, actor.userId)).map((s) => s.slot).sort(),
    ).toEqual(["HEAD", "WAIST"]);
  });
  it("fits the peach spirit only to a referenced summon and preloads its cosmetics for combat", async () => {
    const db = await getTestDatabase();
    const actor = {
      userId: "kkRImVBXHpsbT5umRzTEo",
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-kkRImVBXHpsbT5umRzTEo-main-e1ecfa3b3e99.webp",
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-kkRImVBXHpsbT5umRzTEo-thumbnail-16d46154826b.png",
      isAi: true,
      isSummon: true,
    } as const;
    await insertItems([
      {
        id: "T2suAUBwdOOCp3Yr6AaSV",
        name: "Sash of the Crimson Court",
        itemType: "ARMOR",
        slot: "WAIST",
        hidden: false,
        characterProfile: "sash",
        characterColor: "red",
        characterMaterialColors: null,
      },
    ]);
    await insertSashDesign();
    await insertUsers([actor]);
    await runRawSql(migration);
    expect(await listCosmeticSlots(db, actor.userId)).toHaveLength(0);
    await insertJutsus([
      {
        id: "momo",
        hidden: true,
        effects: [SummonTag.parse({ aiId: actor.userId })],
      },
    ]);
    await runRawSql(migration);
    expect(await listCosmeticSlots(db, actor.userId)).toHaveLength(0);
    await db.update(jutsu).set({ hidden: false }).where(eq(jutsu.id, "momo"));
    await runRawSql(migration);
    await runRawSql(migration);
    const [template] = await listUserDataForProcessUsersForBattle(db, [actor.userId]);
    expect(template?.cosmeticSlots.map((s) => s.itemId).sort()).toEqual([
      "T2suAUBwdOOCp3Yr6AaSV",
      "blossom-travel-kimono",
      "peach-spirit-mask",
    ]);
    expect(template?.items).toHaveLength(0);
    const appearance = resolveWorldActorAppearance(actor);
    expect(appearance?.layers.find((l) => l.slot === "HEAD")?.profile).toBe(
      "peach-spirit",
    );
    expect(resolveNpcEquipment(template!)).toEqual(appearance);
    expect(resolveWorldActorAppearance({ ...actor, avatar: null })).toEqual(appearance);
  });
  it("shares the halo with the linked arena transformation only", async () => {
    const db = await getTestDatabase();
    const base = {
      userId: "yyl49IwWOet9jax-5Dv0a",
      avatar: "https://ui0arpl8sm.ufs.sh/f/m-Dl27oHF1rtNlyAm-dv6.webp",
      avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-3HSEIuoWRX10JnUkvXvkT.png",
      isAi: true,
      inArena: true,
    };
    const divine = {
      userId: "H0x1INArubwEtPMt0YR0e",
      avatar: "https://ui0arpl8sm.ufs.sh/f/bn0WSLZhQDTiNPWveEtmy.webp",
      avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-1HyvJfydYtxpJALCz7DWC.png",
      isAi: true,
      inArena: false,
    };
    await insertUsers([base, divine]);
    await runRawSql(migration);
    expect(await listCosmeticSlots(db, divine.userId)).toHaveLength(0);
    await db.insert(aiTransformation).values({
      userId: base.userId,
      nextAiId: divine.userId,
      announce: "Divine",
      log: "Transformed",
      tier: 1,
      color: 0,
      glow: 0,
    });
    await runRawSql(migration);
    await runRawSql(migration);
    for (const actor of [base, divine]) {
      const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
      expect(
        cosmeticSlots.filter((row) => row.slot === "HEAD").map((s) => s.itemId),
      ).toEqual(["flowering-halo"]);
      const fitted = resolveNpcEquipment({ ...actor, cosmeticSlots });
      expect(fitted?.layers.find((l) => l.slot === "HEAD")?.profile).toBe(
        "blossom-wheel",
      );
      expect(fitted).toEqual(resolveWorldActorAppearance(actor));
      expect(fitted).toEqual(
        resolveWorldActorAppearance({ ...actor, avatar: actor.avatarLight }),
      );
    }
    expect(resolveWorldActorAppearance(divine)).not.toEqual(
      resolveWorldActorAppearance(base),
    );
  });
  it("shares the foundry accessories across keeper portraits without overwriting a saved slot", async () => {
    const db = await getTestDatabase();
    const avatar =
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-main-e5ee91c495de.webp";
    const keepers = [
      "2OXJEXoktxJcjqMkE851g",
      "D0QOfen_krYc1l7QgzVvr",
      "gd41Je7jTbQXjpHks1x7J",
      "V_WvKgkLIux79A8it4Sg8",
    ].map((userId) => ({ userId, avatar, isAi: true }));
    await insertUsers([...keepers, { userId: "other-keeper", avatar, isAi: true }]);
    await runRawSql(migration);
    await runRawSql(migration);
    for (const actor of keepers) {
      const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
      expect(cosmeticSlots.map((s) => s.itemId).sort()).toEqual([
        "foundry-ampoule-case",
        "foundry-inspection-canister",
      ]);
      const fitted = resolveNpcEquipment({ ...actor, cosmeticSlots });
      expect(fitted).toEqual(resolveWorldActorAppearance(actor));
      expect(fitted?.layers.find((l) => l.slot === "HAND_2")).toMatchObject({
        mirror: true,
        profile: "ampoule-toolcase",
        materialColors: { metal: "gray", trim: "black" },
      });
    }
    expect(await listCosmeticSlots(db, "other-keeper")).toHaveLength(0);
    await db
      .update(userCosmeticSlot)
      .set({ itemId: "foundry-inspection-canister" })
      .where(eq(userCosmeticSlot.slot, "HAND_2"));
    await runRawSql(migration);
    const slots = await listCosmeticSlots(db, keepers.at(0)?.userId ?? "missing");
    expect(slots.find((s) => s.slot === "HAND_2")?.itemId).toBe(
      "foundry-inspection-canister",
    );
  });
  it("equips the river spirit robe once and preserves the actor palette with either portrait", async () => {
    const db = await getTestDatabase();
    const actor = {
      userId: "71AN-IjKcA8FrjirWLyDY",
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-71AN-IjKcA8FrjirWLyDY-main-e04323156f1a.webp",
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-71AN-IjKcA8FrjirWLyDY-thumbnail-d489f42a7ebf.png",
      isAi: true,
      inArena: true,
    };
    await insertUsers([actor]);
    await runRawSql(migration);
    await runRawSql(migration);
    const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
    expect(cosmeticSlots.map((x) => [x.itemId, x.variantId])).toEqual([
      ["river-spirit-wrap", null],
      ["indigo-sandals", "indigo-sandals-blue-cloth"],
    ]);
    const fitted = resolveNpcEquipment({ ...actor, cosmeticSlots });
    expect(fitted).toEqual(resolveWorldActorAppearance(actor));
    expect(fitted).toEqual(resolveWorldActorAppearance({ ...actor, avatar: null }));
    expect(fitted?.layers.find((l) => l.slot === "CHEST")).toMatchObject({
      profile: "ceremonial-wrap",
      materialColors: { cloth: "blue", trim: "white" },
    });
    expect(fitted?.layers.find((l) => l.slot === "head")).toMatchObject({
      color: "ivory",
      eyes: "blue",
    });
  });
  it("fits the three arena headpieces once and leaves retired opponents unchanged", async () => {
    const db = await getTestDatabase();
    const actors = [
      {
        userId: "z-5yOixqfgvxakGkP-2mE",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-z-5yOixqfgvxakGkP-2mE-main-b349f9771cb4.webp",
        avatarLight:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-z-5yOixqfgvxakGkP-2mE-thumbnail-97dba04fe7eb.png",
        isAi: true,
        inArena: true,
      },
      {
        userId: "HF7DU5E-Eo3bgxQ-R0pS8",
        avatar: "https://ui0arpl8sm.ufs.sh/f/jP9H2n07VZ7SmKj8-YfcK.webp",
        avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-78wldmETs4iaW1-pdme9B.png",
        isAi: true,
        inArena: true,
      },
      {
        userId: "yyl49IwWOet9jax-5Dv0a",
        avatar: "https://ui0arpl8sm.ufs.sh/f/m-Dl27oHF1rtNlyAm-dv6.webp",
        avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-3HSEIuoWRX10JnUkvXvkT.png",
        isAi: true,
        inArena: true,
      },
    ] as const;
    await insertUsers(actors.map((a, i) => ({ ...a, inArena: i !== 2 })));
    await runRawSql(migration);
    expect(await listCosmeticSlots(db, actors[2].userId)).toHaveLength(0);
    await db
      .update(userData)
      .set({ inArena: true })
      .where(eq(userData.userId, actors[2].userId));
    await runRawSql(migration);
    await runRawSql(migration);
    const fittings = [
      ["harvest-travel-hat", null],
      ["icebranch-diadem", null],
      ["flowering-halo", null],
    ];
    for (const [i, actor] of actors.entries()) {
      const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
      expect(
        cosmeticSlots
          .filter((row) => row.slot === "HEAD")
          .map((x) => [x.itemId, x.variantId]),
      ).toEqual([fittings[i]!]);
      const appearance = resolveWorldActorAppearance(actor);
      expect(resolveNpcEquipment({ ...actor, cosmeticSlots })).toEqual(appearance);
      expect(resolveWorldActorAppearance({ ...actor, avatar: null })).toEqual(
        appearance,
      );
      expect(appearance?.layers.find((l) => l.slot === "HEAD")?.profile).toBe(
        ["thatch-hat", "icebranch-crown", "blossom-wheel"][i],
      );
    }
  });
  it("shares the Echo Fan across two forms and preserves a staff-edited dye", async () => {
    const db = await getTestDatabase();
    const actors = [
      {
        userId: "Zp0PnhIagkMf-2jyi5NbB",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Zp0PnhIagkMf-2jyi5NbB-main-60e8e9dfeb26.webp",
        avatarLight:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Zp0PnhIagkMf-2jyi5NbB-thumbnail-b27a67291358.png",
        isAi: true,
      },
      {
        userId: "fJLcH1mpB1XHHGtNWwvzD",
        avatar: "https://ui0arpl8sm.ufs.sh/f/4Kd-UlQJzx1V62ibh0pc_.webp",
        avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-1-15q1XnneFeU_QdtXDkg.png",
        isAi: true,
      },
      {
        userId: "H3pNj2qUWpMpVRINiH6Vn",
        avatar: "https://ui0arpl8sm.ufs.sh/f/0Skp5PQiFhTfLt6UNO9a0.webp",
        avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-qyYzfYj0gCystRA9TpIgh.png",
        isAi: true,
      },
    ] as const;
    await insertUsers([...actors]);
    await runRawSql(migration);
    const fittings = [
      ["hollow-sun-cowl", null],
      ["echo-fan-circlet", null],
      ["echo-fan-circlet", "glasswright-fan"],
    ];
    for (const [i, actor] of actors.entries()) {
      const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
      expect(
        cosmeticSlots
          .filter((row) => row.slot === "HEAD")
          .map((x) => [x.itemId, x.variantId]),
      ).toEqual([fittings[i]!]);
      const appearance = resolveWorldActorAppearance(actor);
      expect(resolveNpcEquipment({ ...actor, cosmeticSlots })).toEqual(appearance);
      expect(resolveWorldActorAppearance({ ...actor, avatar: null })).toEqual(
        appearance,
      );
      expect(appearance?.layers.find((l) => l.slot === "HEAD")?.profile).toBe(
        i === 0 ? "hollow-sun-hood" : "echo-fan",
      );
    }
    await db
      .delete(userCosmeticSlot)
      .where(eq(userCosmeticSlot.userId, actors[2].userId));
    await db
      .update(itemVariant)
      .set({ characterColor: "blue" })
      .where(eq(itemVariant.id, "glasswright-fan"));
    await runRawSql(migration);
    expect(await listCosmeticSlots(db, actors[2].userId)).toHaveLength(0);
  });
  it("equips both Cellar Warden cosmetics while keeping the underlying face separate", async () => {
    const db = await getTestDatabase();
    const actor = {
      userId: "h51B5byN5pAWS3BOososr",
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-h51B5byN5pAWS3BOososr-main-335608aa1d58.webp",
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-h51B5byN5pAWS3BOososr-thumbnail-8d27b82e197a.png",
      isAi: true,
    };
    await insertUsers([actor]);
    await runRawSql(migration);
    const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
    expect(cosmeticSlots.map((x) => x.itemId).sort()).toEqual([
      "chapel-watch-helm",
      "deck-warden-trousers",
      "outfit-frayed-sash",
      "votive-coat",
    ]);
    const appearance = resolveWorldActorAppearance(actor);
    expect(resolveNpcEquipment({ ...actor, cosmeticSlots })).toEqual(appearance);
    expect(resolveWorldActorAppearance({ ...actor, avatar: null })).toEqual(appearance);
    expect(appearance?.layers.find((l) => l.slot === "head")?.profile).toBe(
      "shadow-head",
    );
    expect(appearance?.layers.find((l) => l.slot === "HEAD")?.profile).toBe(
      "chapel-helm",
    );
    expect(appearance?.layers.find((l) => l.slot === "CHEST")?.profile).toBe(
      "votive-cuirass",
    );
    for (const { itemId } of cosmeticSlots) {
      const [row] = await db.select().from(item).where(eq(item.id, itemId));
      expect(row).toMatchObject({
        inShop: false,
        preventBattleUsage: true,
        canBeTraded: false,
        itemType: "COSMETIC",
        effects: [],
      });
    }
  });
  it("fits reusable full suits only to their matching heads and preserves staff changes", async () => {
    const db = await getTestDatabase();
    const fittings = [
      {
        actor: {
          userId: "bkncKN-sTAXeXbcdbaqG_",
          avatar:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-bkncKN-sTAXeXbcdbaqG_-main-fc89ab2aee37.webp",
          avatarLight:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-bkncKN-sTAXeXbcdbaqG_-thumbnail-d5f926c5d488.png",
          isAi: true,
        },
        key: "cellar-stave-regalia",
        head: "cask-visage",
        suit: "cooper-regalia",
      },
      {
        actor: {
          userId: "ne75niX4whUEkou0bYcTC",
          avatar:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ne75niX4whUEkou0bYcTC-main-b8443238b426.webp",
          avatarLight:
            "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ne75niX4whUEkou0bYcTC-thumbnail-654bc172ecde.png",
          isAi: true,
        },
        key: "crypt-linen-wraps",
        head: "linen-visage",
        suit: "linen-wrappings",
      },
    ];
    await insertUsers(fittings.map(({ actor }) => actor));
    await runRawSql(migration);
    await runRawSql(migration);
    for (const { actor, key, head, suit } of fittings) {
      const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
      expect(cosmeticSlots.map((x) => x.itemId)).toEqual([key]);
      const appearance = resolveWorldActorAppearance(actor);
      expect(appearance?.layers.map((l) => l.profile)).toEqual(["body", head, suit]);
      expect(resolveNpcEquipment({ ...actor, cosmeticSlots })).toEqual(appearance);
      expect(resolveWorldActorAppearance({ ...actor, avatar: null })).toEqual(
        appearance,
      );
      const [row] = await db.select().from(item).where(eq(item.id, key));
      expect(row).toMatchObject({
        inShop: false,
        preventBattleUsage: true,
        canBeTraded: false,
        itemType: "COSMETIC",
        effects: [],
      });
    }
    await db.delete(userCosmeticSlot);
    await db
      .update(gameAsset)
      .set({ hidden: true })
      .where(eq(gameAsset.id, "cask-visage"));
    await db
      .update(item)
      .set({ name: "Staff linen" })
      .where(eq(item.id, "crypt-linen-wraps"));
    await runRawSql(migration);
    expect(await db.select().from(userCosmeticSlot)).toHaveLength(0);
  });
  it("preserves the exam opponent’s palette and portrait when fitting the cuirass", async () => {
    const db = await getTestDatabase();
    const actor = {
      userId: "yWmaHQTYMsvqZpChkoqKz",
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-yWmaHQTYMsvqZpChkoqKz-main-f20427d3ec7c.webp",
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-yWmaHQTYMsvqZpChkoqKz-thumbnail-a12930fa76db.png",
      isAi: true,
    };
    await insertUsers([actor]);
    await runRawSql(migration);
    const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
    expect(cosmeticSlots.map((x) => x.itemId)).toEqual([
      "sunlit-cuirass",
      "outfit-frayed-sash",
    ]);
    const appearance = resolveWorldActorAppearance(actor);
    expect(appearance?.layers.find((l) => l.slot === "CHEST")).toMatchObject({
      profile: "lapped-guard-cuirass",
      color: "gold",
      materialColors: { cloth: "blue" },
    });
    expect(resolveNpcEquipment({ ...actor, cosmeticSlots })).toEqual(appearance);
    expect(resolveWorldActorAppearance({ ...actor, avatar: null })).toEqual(appearance);
  });
  it("shares cinder mail only with matching colors and preserves each outfit", async () => {
    const db = await getTestDatabase();
    const actors = [
      {
        userId: "Q1ufQB8unfxIqkoGmRjuj",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Q1ufQB8unfxIqkoGmRjuj-main-b61bc6509ad7.webp",
        isAi: true,
      },
      {
        userId: "5NelTeyn5V54f907iQH2w",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-5NelTeyn5V54f907iQH2w-main-598d1a9fff71.webp",
        isAi: true,
      },
      {
        userId: "HMFa6Mu3XNvKBXvDH3-0K",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-HMFa6Mu3XNvKBXvDH3-0K-main-7e9af83eb0b0.webp",
        isAi: true,
      },
      {
        userId: "Zap3M6sNddUf3G5YXAzqA",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Zap3M6sNddUf3G5YXAzqA-main-3a3d7ab95bf9.webp",
        isAi: true,
      },
      {
        userId: "2r5LghYdi8AjThUJ4EvEU",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-2r5LghYdi8AjThUJ4EvEU-main-281218bd810b.webp",
        isAi: true,
      },
    ];
    await insertUsers(actors);
    await runRawSql(migration);
    for (const actor of actors) {
      const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
      expect(cosmeticSlots.map((x) => x.itemId)).toEqual(["cinder-watch-mail"]);
      const appearance = resolveWorldActorAppearance(actor);
      expect(appearance?.layers.find((l) => l.slot === "CHEST")?.profile).toBe(
        "cinder-mail",
      );
      expect(resolveNpcEquipment({ ...actor, cosmeticSlots })).toEqual(appearance);
    }
  });
  it("reconstructs the workshop outfit from four cosmetic slots for either portrait", async () => {
    const db = await getTestDatabase();
    const actor = {
      userId: "3wpecyEAeGA-swfu_rkJQ",
      avatar: "https://ui0arpl8sm.ufs.sh/f/nhCBiKL9j_K2_a53BLpnL.png",
      avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-sFsXKkXBcfLmYY8Qfnl1z.png",
      isAi: true,
    };
    await insertBootDesign();
    await insertGarmentDesign(
      "headwear-54ce832f68",
      "Knitted Cap",
      "ec7749b8f55101d060b437d39b1f9da6235d1ab891cb39e64313671735af98b5",
    );
    await insertUsers([actor]);
    await runRawSql(migration);
    await runRawSql(migration);
    const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
    expect(cosmeticSlots.map((row) => row.variantId).sort()).toEqual([
      "outfit-court-coat-workshop",
      "outfit-knitted-cap-workshop",
      "outfit-pilgrim-boots-workshop",
      "outfit-wanderer-trousers-workshop",
    ]);
    const appearance = resolveWorldActorAppearance(actor);
    expect(
      appearance?.layers.some((layer) => layer.profile === "headwear-54ce832f68"),
    ).toBe(true);
    expect(resolveNpcEquipment({ ...actor, cosmeticSlots })).toEqual(appearance);
    expect(resolveWorldActorAppearance({ ...actor, avatar: null })).toEqual(appearance);
  });

  it("keeps the court and cellar dyes on their own garments", async () => {
    const db = await getTestDatabase();
    const actors = [
      {
        userId: "1zEgkU9zAeIyOpxu1GPto",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-1zEgkU9zAeIyOpxu1GPto-main-27c9c15a089a.webp",
        avatarLight:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-1zEgkU9zAeIyOpxu1GPto-thumbnail-954de682b4ae.png",
        isAi: true,
      },
      {
        userId: "rd192n7iA32QKYWJD6o93",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-rd192n7iA32QKYWJD6o93-main-d45b635239f2.webp",
        avatarLight:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-rd192n7iA32QKYWJD6o93-thumbnail-78b892475f2e.png",
        isAi: true,
      },
      {
        userId: "fHo_dn7STwHkDe4_4geXp",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-fHo_dn7STwHkDe4_4geXp-main-f5d76b7b932a.webp",
        avatarLight:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-fHo_dn7STwHkDe4_4geXp-thumbnail-0c033c0a6ef4.png",
        isAi: true,
      },
    ] as const;
    await insertUsers([...actors]);
    await runRawSql(migration);
    await runRawSql(migration);
    const garments = [
      ["masquerade-coat", null],
      ["masquerade-coat", "herald-coat"],
      ["foundry-work-apron", "cellarer-apron"],
    ];
    for (const [index, actor] of actors.entries()) {
      const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
      expect(cosmeticSlots.map((x) => [x.itemId, x.variantId])).toEqual([
        garments[index]!,
      ]);
      const appearance = resolveWorldActorAppearance(actor);
      expect(appearance?.layers.find((l) => l.slot === "head")?.profile).toBe(
        "skeletal-visage",
      );
      expect(resolveNpcEquipment({ ...actor, cosmeticSlots })).toEqual(appearance);
      expect(resolveWorldActorAppearance({ ...actor, avatar: null })).toEqual(
        appearance,
      );
    }
    await db
      .delete(userCosmeticSlot)
      .where(eq(userCosmeticSlot.userId, actors[1].userId));
    await db
      .update(itemVariant)
      .set({ characterColor: "blue" })
      .where(eq(itemVariant.id, "herald-coat"));
    await runRawSql(migration);
    expect(await listCosmeticSlots(db, actors[1].userId)).toHaveLength(0);
  });
  it("equips a travel hat without replacing the face or assigning a second hat", async () => {
    const db = await getTestDatabase();
    const actors = [
      {
        userId: "YjFWldMKZ3HrNYLJRYOBH",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-YjFWldMKZ3HrNYLJRYOBH-main-aa597564d23e.webp",
        avatarLight:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-YjFWldMKZ3HrNYLJRYOBH-thumbnail-149f874afb0e.png",
        isAi: true,
      },
      {
        userId: "sxd1f3plxebhw4km47pgn4k4",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-sxd1f3plxebhw4km47pgn4k4-main-6c6cfeb5b958.webp",
        avatarLight:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-sxd1f3plxebhw4km47pgn4k4-thumbnail-49bd8832aa7a.png",
        isAi: true,
      },
    ];
    await insertUsers(actors);
    await runRawSql(migration);
    for (const actor of actors) {
      const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
      expect(
        cosmeticSlots.filter((row) => row.slot === "HEAD").map((x) => x.itemId),
      ).toEqual(["reed-travel-hat"]);
      const appearance = resolveNpcEquipment({ ...actor, cosmeticSlots });
      expect(
        appearance?.layers.filter((x) => x.slot === "HEAD").map((x) => x.profile),
      ).toEqual(["conical-travel-hat"]);
      expect(appearance?.layers.filter((x) => x.slot === "head")).toHaveLength(1);
      expect(appearance).toEqual(resolveWorldActorAppearance(actor));
      expect(appearance).toEqual(
        resolveWorldActorAppearance({ ...actor, avatar: null }),
      );
    }
  });
  it("uses only the coat for Crownhold and never claims the shared thumbnail", async () => {
    const db = await getTestDatabase();
    const actors = [
      {
        userId: "09gLgh9sCtshISC0dvpka",
        avatar: "https://ui0arpl8sm.ufs.sh/f/NZKVM_yx5ZHfXSRvzYvX4.webp",
        isAi: true,
      },
      {
        userId: "Q6QjSoH6d1SabfQOLb12-",
        avatar: "https://ui0arpl8sm.ufs.sh/f/VShwDbcrioVMHPyaxQXu-.webp",
        isAi: true,
      },
      {
        userId: "qQn9h2FY3GUUqgaFIRAuf",
        avatar: "https://ui0arpl8sm.ufs.sh/f/_UkBt5Mh77IUp6GOh-cUT.webp",
        isAi: true,
      },
    ];
    const avatarLight =
      "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp";
    await insertUsers(actors);
    await runRawSql(migration);
    expect(resolveWorldActorAppearance({ isAi: true, avatarLight })).toBeUndefined();
    for (const actor of actors) {
      const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
      expect(cosmeticSlots.map((x) => x.itemId)).toEqual(["deck-warden-coat"]);
      const appearance = resolveWorldActorAppearance(actor);
      expect(appearance?.layers.find((l) => l.slot === "CHEST")?.profile).toBe(
        "sleeved-segmented-cuirass",
      );
      expect(resolveNpcEquipment({ ...actor, cosmeticSlots })).toEqual(appearance);
    }
  });
  it("equips the Ash Travel Kimono only for the published Old Ghost encounter and preserves staff changes", async () => {
    const db = await getTestDatabase();
    const actor = {
      userId: "g8l7lt-ua1ptrWvhqjrnl",
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-g8l7lt-ua1ptrWvhqjrnl-main-7118349e6c67.webp",
      isAi: true,
      isSummon: false,
    };
    await insertUsers([actor]);
    await insertQuests([
      {
        id: "ghost-encounter",
        hidden: true,
        content: {
          objectives: [
            AllObjectives.parse({
              id: "encounter",
              task: "start_battle",
              opponentAIs: [{ ids: [actor.userId], number: 1 }],
            }),
          ],
        },
      },
    ]);
    await runRawSql(migration);
    expect(await listCosmeticSlots(db, actor.userId)).toHaveLength(0);
    await db
      .update(quest)
      .set({ hidden: false })
      .where(eq(quest.id, "ghost-encounter"));
    await runRawSql(migration);
    await runRawSql(migration);
    const cosmeticSlots = await listCosmeticSlots(db, actor.userId);
    expect(cosmeticSlots).toHaveLength(1);
    expect(cosmeticSlots[0]).toMatchObject({
      slot: "CHEST",
      itemId: "ash-travel-kimono",
      item: {
        characterProfile: "open-travel-kimono",
        characterColor: "black",
        characterMaterialColors: { cloth: "black", secondary: "gray", trim: "black" },
      },
    });
    const [wrap] = await db.select().from(item).where(eq(item.id, "ash-travel-kimono"));
    expect(wrap).toMatchObject({
      itemType: "COSMETIC",
      inShop: false,
      preventBattleUsage: true,
      canBeTraded: false,
      effects: [],
    });
    expect(resolveNpcEquipment({ ...actor, cosmeticSlots })).toEqual(
      resolveWorldActorAppearance(actor),
    );
    expect(await db.select().from(userItem)).toHaveLength(0);
    await insertItems([{ id: "custom-robe" }]);
    await db
      .update(userCosmeticSlot)
      .set({ itemId: "custom-robe" })
      .where(eq(userCosmeticSlot.userId, actor.userId));
    await runRawSql(migration);
    expect((await listCosmeticSlots(db, actor.userId))[0]?.itemId).toBe("custom-robe");
    await db.delete(userCosmeticSlot).where(eq(userCosmeticSlot.userId, actor.userId));
    await db
      .update(item)
      .set({ characterColor: "blue" })
      .where(eq(item.id, "ash-travel-kimono"));
    await runRawSql(migration);
    expect(await listCosmeticSlots(db, actor.userId)).toHaveLength(0);
  });
  it("shares the Spiral wrap across matching portraits without granting loot", async () => {
    const db = await getTestDatabase();
    const actors = [
      {
        userId: "z-GRVaZZ6NG_FCig4UwhD",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-z-GRVaZZ6NG_FCig4UwhD-main-9230149bf0d5.webp",
        avatarLight:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-z-GRVaZZ6NG_FCig4UwhD-thumbnail-97d536b171b2.png",
        isAi: true,
      },
      {
        userId: "_YNqmh1xbL43c_aXS2ehP",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-_YNqmh1xbL43c_aXS2ehP-main-a4e9eeeef4bb.webp",
        avatarLight:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-_YNqmh1xbL43c_aXS2ehP-thumbnail-7461ed19aed9.png",
        isAi: true,
      },
      {
        userId: "0Jf6KNZgKQWtVGUzFkpnk",
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-0Jf6KNZgKQWtVGUzFkpnk-main-ad99cd83a31d.webp",
        avatarLight:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-0Jf6KNZgKQWtVGUzFkpnk-thumbnail-9e12aa240a95.png",
        isAi: true,
      },
    ];
    await insertUsers(actors);
    await runRawSql(migration);
    await runRawSql(migration);
    const slots = await db.select().from(userCosmeticSlot);
    expect(slots).toHaveLength(10);
    const [wrap] = await db.select().from(item).where(eq(item.id, "spiral-field-wrap"));
    expect(wrap).toMatchObject({
      characterProfile: "spiral-scout-wrap",
      itemType: "COSMETIC",
      inShop: false,
      preventBattleUsage: true,
      canBeTraded: false,
      effects: [],
    });
    expect(await db.select().from(userItem)).toHaveLength(0);
    for (const actor of actors) {
      expect(
        slots.find((row) => row.userId === actor.userId && row.slot === "CHEST"),
      ).toMatchObject({
        slot: "CHEST",
        itemId: wrap!.id,
      });
      const base = resolveWorldActorAppearance(actor);
      expect(base?.layers.find((layer) => layer.slot === "CHEST")?.profile).toBe(
        "spiral-scout-wrap",
      );
      expect(resolveWorldActorAppearance({ ...actor, avatar: null })).toEqual(base);
      expect(
        resolveNpcEquipment({
          ...actor,
          cosmeticSlots: [{ slot: "CHEST", item: wrap!, variant: null }],
        }),
      ).toEqual(base);
    }
  });
  it("dresses only unchanged AI artwork and keeps existing choices across reapplication", async () => {
    const db = await getTestDatabase();
    const other = "ySwv3MDO5a-fzUF99M3pi";
    await insertUsers([
      { userId, avatar, isAi: true },
      { userId: "hBbq6ZO4JJE11ZIjGwN4k", avatar, isAi: false },
      { userId: "sXqGpkQlGDvPr8Tjf_G0J", avatar: `${avatar}.changed`, isAi: true },
      { userId: other, avatar, isAi: true },
      { userId: "unrelated", avatar, isAi: true },
    ]);
    await insertItems([{ id: "custom" }]);
    await db
      .insert(userCosmeticSlot)
      .values({ userId: other, itemId: "custom", slot: "CHEST" });
    await db.insert(overworldAiPlacement).values({
      id: "test-placement",
      aiTemplateUserId: userId,
      interactionType: "FRIENDLY",
      sectorList: [],
    });
    await runRawSql(migration);
    await runRawSql(migration);
    expect(await db.select().from(item).where(eq(item.id, costumeId))).toMatchObject([
      {
        itemType: "COSMETIC",
        inShop: false,
        preventBattleUsage: true,
        canBeTraded: false,
        characterProfile: "leather-work-apron",
        effects: [],
        slot: "CHEST",
      },
    ]);
    expect(await db.select().from(userItem)).toHaveLength(0);
    const slots = await db.select().from(userCosmeticSlot);
    expect(slots).toHaveLength(2);
    expect(slots.find((x) => x.userId === userId)?.itemId).toBe(costumeId);
    expect(slots.find((x) => x.userId === other)?.itemId).toBe("custom");
    const preview = async () => {
      const [placement] = await selectActiveSectorPlacements(db);
      const actor = placement!.aiTemplate!;
      const appearance = resolveNpcEquipment(actor);
      const sector = placementToSectorUser(placement!, {
        ...actor,
        spriteAppearance: appearance,
      });
      expect(sector).not.toHaveProperty("cosmeticSlots");
      return sector.spriteAppearance;
    };
    expect(await preview()).toEqual(
      resolveWorldActorAppearance({ isAi: true, avatar }),
    );
    await db
      .update(item)
      .set({ characterColor: "red", characterMaterialColors: { cloth: "blue" } })
      .where(eq(item.id, costumeId));
    await runRawSql(migration);
    expect((await preview())?.layers.find((x) => x.slot === "CHEST")).toMatchObject({
      color: "red",
      materialColors: { cloth: "blue" },
    });
    await db.delete(userCosmeticSlot).where(eq(userCosmeticSlot.userId, userId));
    expect(await preview()).toBeUndefined();
  });
  it("never adopts a conflicting staff item or replaces the staff design", async () => {
    const db = await getTestDatabase();
    await insertUsers([{ userId, avatar, isAi: true }]);
    await insertItems([{ id: costumeId, name: "Custom apron" }]);
    await runRawSql(migration);
    expect(await db.select().from(userCosmeticSlot)).toHaveLength(0);
    expect((await db.select().from(item).where(eq(item.id, costumeId)))[0]?.name).toBe(
      "Custom apron",
    );
    await db.delete(item).where(eq(item.id, costumeId));
    await db
      .update(gameAsset)
      .set({ hidden: true })
      .where(eq(gameAsset.id, "leather-work-apron"));
    await runRawSql(migration);
    expect(await db.select().from(item).where(eq(item.id, costumeId))).toHaveLength(0);
    expect(await db.select().from(userCosmeticSlot)).toHaveLength(0);
  });
  it("recreates the Deck Warden layer order and fills only free slots", async () => {
    const db = await getTestDatabase();
    const portrait =
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-texZaFi42S3EvJZBwQ8cd-main-eded2d557ed1.webp";
    const first = "q3ZuQQ52cIyB6cpTGH8lA";
    const second = "_MWGqy_lu7mNopka9nm3d";
    await insertUsers(
      [first, second].map((id) => ({ userId: id, avatar: portrait, isAi: true })),
    );
    const night = {
      username: "Night Watch",
      isAi: true,
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-d6g0mOM7RBSsYI1hrUVT9-main-ae7a2d4e4029.webp",
      userId: "d6g0mOM7RBSsYI1hrUVT9",
    };
    await insertUsers([night]);
    await insertItems([{ id: "custom", slot: "HEAD" }]);
    await db
      .insert(userCosmeticSlot)
      .values({ userId: second, slot: "HEAD", itemId: "custom" });
    await runRawSql(migration);
    expect((await listCosmeticSlots(db, first)).map((x) => x.itemId)).not.toContain(
      "deck-warden-boots",
    );
    // The catalog upgrades these shoes in place only if the matching source exists.
    await insertWardenShoes();
    await runRawSql(migration);
    await runRawSql(migration);
    const slots = await listCosmeticSlots(db, first);
    expect(slots.map((x) => x.itemId).sort()).toEqual([
      "deck-warden-boots",
      "deck-warden-coat",
      "deck-warden-hood",
      "deck-warden-tabard",
      "deck-warden-trousers",
    ]);
    const actor = { isAi: true, avatar: portrait };
    expect(resolveNpcEquipment({ ...actor, cosmeticSlots: slots })).toEqual(
      resolveWorldActorAppearance(actor),
    );
    expect((await listCosmeticSlots(db, second)).map((x) => x.itemId).sort()).toEqual([
      "custom",
      "deck-warden-boots",
      "deck-warden-coat",
      "deck-warden-tabard",
      "deck-warden-trousers",
    ]);
    const alternate = await listCosmeticSlots(db, night.userId);
    expect(alternate.map((x) => x.itemId).sort()).toEqual([
      "deck-warden-boots",
      "deck-warden-coat",
      "deck-warden-tabard",
      "deck-warden-trousers",
    ]);
    expect(alternate.filter((x) => x.variantId)).toHaveLength(3);
    const layers = resolveNpcEquipment({ ...night, cosmeticSlots: alternate })?.layers;
    expect(layers?.find((l) => l.slot === "legs")?.materialColors?.metal).toBe("gray");
    expect(layers?.find((l) => l.slot === "CHEST")?.materialColors?.metal).toBe(
      "silver",
    );
    expect(layers?.find((l) => l.slot === "WAIST")?.color).toBe("black");
    expect(layers).toEqual(resolveWorldActorAppearance(night)?.layers);
    expect(await db.select().from(userItem)).toHaveLength(0);
  });
  it("does not equip an edited dye when a new actor is added", async () => {
    const db = await getTestDatabase();
    await runRawSql(migration);
    await db
      .update(itemVariant)
      .set({ characterColor: "red" })
      .where(eq(itemVariant.id, "night-watch-coat"));
    const id = "1d5_FyPFnRyYSLw7Kyfgd";
    await insertUsers([
      {
        userId: id,
        isAi: true,
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-d6g0mOM7RBSsYI1hrUVT9-main-ae7a2d4e4029.webp",
      },
    ]);
    await runRawSql(migration);
    expect((await listCosmeticSlots(db, id)).map((x) => x.slot).sort()).toEqual([
      "LEGS",
      "WAIST",
    ]);
    expect(
      (
        await db
          .select()
          .from(itemVariant)
          .where(eq(itemVariant.id, "night-watch-coat"))
      )[0]?.characterColor,
    ).toBe("red");
  });
  it("uses the actual worn sashes without adding inventory, overwriting staff dyes or exposing the loadout", async () => {
    const db = await getTestDatabase();
    const actors = [
      {
        userId: "pAaX2OHLq10nv3Stm3UZl",
        avatar:
          "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIz5ShLwG3k4sAT0ftkQShaR5EpVFJWLueXM6co",
        itemId: "Rj9kQ4rq-xU9ezJfQkIMe",
        name: "Houndmaster's Sash",
      },
      {
        userId: "kKCxwHPGp72xtKJ84iak-",
        avatar:
          "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzPdc6U4YLO23pR7lfVXK58YSMqjdWDakGBhJA",
        itemId: "1ol3foKQE3WxQrCqJzYGF",
        name: "Gatemaster's Sash",
      },
      {
        userId: "Mcuibd-BSYHdiqoLmDQL9",
        avatar:
          "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzWyyfGIFZQxhTPKCRS8zq7UrL0mGONAeDwiMv",
        itemId: "uOghlR4lpU3gz2lIy44CI",
        name: "Demon Priest's Sash",
      },
    ];
    await insertUsers(
      actors.map(({ userId, avatar }) => ({ userId, avatar, isAi: true })),
    );
    await insertItems(
      actors.map(({ itemId, name }) => ({
        id: itemId,
        name,
        itemType: "ARMOR",
        slot: "WAIST",
        hidden: true,
        inShop: false,
        characterProfile: null,
        characterColor: null,
        characterMaterialColors: null,
      })),
    );
    await insertSashDesign();
    await runRawSql(migration);
    for (const { itemId } of actors)
      expect(
        (await db.select().from(item).where(eq(item.id, itemId)))[0]?.characterProfile,
      ).toBeNull();
    await insertUserItems(
      actors.map(({ userId, itemId }) => ({ userId, itemId, equipped: "WAIST" })),
    );
    await db.insert(overworldAiPlacement).values(
      actors.map(({ userId }) => ({
        id: userId,
        aiTemplateUserId: userId,
        interactionType: "HOSTILE" as const,
        sectorList: [],
      })),
    );
    const original = await db.select().from(userItem);
    await runRawSql(migration);
    const placements = await selectActiveSectorPlacements(db);
    expect(placements).toHaveLength(actors.length);
    for (const placement of placements) {
      const actor = placement.aiTemplate;
      if (!actor) throw Error("Missing actor");
      const appearance = resolveNpcEquipment(actor);
      expect(appearance).toBeDefined();
      expect(appearance).toEqual(resolveWorldActorAppearance(actor));
      const sector = placementToSectorUser(placement, {
        ...actor,
        spriteAppearance: appearance,
      });
      expect(sector).not.toHaveProperty("items");
    }
    await db
      .update(item)
      .set({ characterColor: "purple" })
      .where(eq(item.id, "Rj9kQ4rq-xU9ezJfQkIMe"));
    await runRawSql(migration);
    const changed = (await selectActiveSectorPlacements(db)).find(
      (p) => p.aiTemplateUserId === "pAaX2OHLq10nv3Stm3UZl",
    )?.aiTemplate;
    if (!changed) throw Error("Missing actor");
    expect(
      resolveNpcEquipment(changed)?.layers.find((x) => x.slot === "WAIST")?.color,
    ).toBe("purple");
    expect(await db.select().from(userItem)).toEqual(original);
    expect(await db.select().from(userCosmeticSlot)).toHaveLength(0);
  });
});

const profiles = new Map(Object.entries(fittedProfiles));
const lookupProfile = (id: string) => {
  const profile = profiles.get(id);
  return (
    profile &&
    characterManifestReferenceValidator.parse({
      ...profile.manifest,
      sha256: profile.source,
    })
  );
};

const insertSashDesign = async () => {
  const db = await getTestDatabase();
  await db.insert(gameAsset).values({
    id: "sash",
    name: "Sash",
    type: "CHARACTER",
    image: "https://uploadthing.b-cdn.net/f/sash-image",
    frames: 1,
    speed: 1,
    licenseDetails: "",
    url: "",
    onInitialBattleField: false,
    hidden: false,
    characterManifest: {
      url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ1k0jin6bo95WClq4K0wxZUmJcvThgdVenO3P",
      sha256: "474b319a586ed127b91cff38b925ec13d8425440a054efe1bd19404a4d8c8824",
      bytes: 2623,
      category: "equipment",
    },
  });
};

const insertWardenShoes = () =>
  insertGarmentDesign(
    "shoes-9c8907d1e0",
    "Warden shoes",
    "efd363d5703667abe2e8549d510e401211a08c33213ec977891d8dc8963a0af4",
    {
      url: "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ34iljH8pYHJX5rdkUTfOKtvu2eGIELmSWqBx",
      bytes: 3508,
    },
  );
const insertGarmentDesign = async (
  id: string,
  name: string,
  sha256: string,
  source = { url: "https://uploadthing.b-cdn.net/f/garment-model", bytes: 1024 },
) => {
  const db = await getTestDatabase();
  await db.insert(gameAsset).values({
    id,
    name,
    type: "CHARACTER",
    image: "https://uploadthing.b-cdn.net/f/garment-poster",
    frames: 1,
    speed: 1,
    licenseDetails: "",
    url: "",
    onInitialBattleField: false,
    hidden: false,
    characterManifest: {
      ...source,
      sha256,
      category: "equipment",
    },
  });
};

const insertBootDesign = () =>
  insertGarmentDesign(
    "boots",
    "Pilgrim Boots",
    "37f267880aef3a17df93c15665020824fe043aade6db65be3fe196acb6c92d08",
  );
