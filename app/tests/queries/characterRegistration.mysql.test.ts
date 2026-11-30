import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  bloodline,
  bloodlineRolls,
  gameAsset,
  questHistory,
  sanctionTombstone,
  storeUserIdAlias,
  userAttribute,
  userData,
  userItem,
  village,
} from "@/drizzle/schema";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { spriteLayerSheets } from "@/libs/characterSprites/catalog";
import { findUserDataForQueryUpdatedUser } from "@/queries/profile";
import { characterCatalog } from "../setup/characterSprites";
import { stubRateLimitTransport } from "../setup/rateLimit";
import {
  insertCharacterFeatureDesigns,
  insertRegistrationContent,
  registerCharacter,
} from "../setup/registration";
import { sanctionIdentity, stubClerkUsers } from "../setup/sanctions";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

describeWithDatabase("fresh character appearance registration", () => {
  beforeEach(async () => {
    await resetTables(
      gameAsset,
      userItem,
      userAttribute,
      bloodlineRolls,
      questHistory,
      userData,
      village,
      bloodline,
      sanctionTombstone,
      storeUserIdAlias,
    );
    await insertRegistrationContent("character-register");
    await insertCharacterFeatureDesigns([
      "hair-pixie",
      "head-round",
      "tattoo",
      "hair-ponytail",
    ]);
    stubRateLimitTransport();
    stubClerkUsers((id) => sanctionIdentity(`${id}@example.com`));
  });
  afterEach(() => vi.restoreAllMocks());

  it.each([
    { hairstyle: "High Curls" },
    { facialHair: "Pointed Beard" },
    { scar: true },
  ] as const)(
    "rejects unpublished natural features before creating any character state: %j",
    async (feature) => {
      const database = await getTestDatabase();
      const result = await registerCharacter(
        "notpublished",
        {
          username: "notpublished",
          bloodlineId: "character-register-bloodline",
          ...feature,
        },
        { database },
      );
      expect(result).toMatchObject({
        success: false,
        message: expect.stringContaining("unavailable"),
      });
      for (const table of [
        userData,
        userAttribute,
        userItem,
        bloodlineRolls,
        questHistory,
      ])
        expect(await database.select().from(table)).toHaveLength(0);
    },
  );

  it("persists traits with the gender default and starts the guided tutorial", async () => {
    const database = await getTestDatabase();
    const traits = ["Pixie Hair", "Round features", "Tattoo"] as const;
    const userId = "freshsprite";
    const result = await registerCharacter(
      userId,
      {
        username: userId,
        bloodlineId: "character-register-bloodline",
        gender: "Female",
        hairstyle: traits[0],
        face: traits[1],
        tattoo: true,
      },
      { database },
    );
    expect(result.success, result.message).toBe(true);
    const user = await findUserDataForQueryUpdatedUser(database, userId);
    expect(user).toMatchObject({
      gender: "Female",
      tutorialOn: true,
      tutorialStep: 0,
      rank: "STUDENT",
      spriteWardrobe: {
        clothing: { top: "blue", trousers: "black", footwear: "brown" },
        accessories: { eyeWrap: false, glasses: false, piercing: false },
      },
    });
    const appearance = resolveSpriteAppearance(user!);
    expect(appearance.body).toBe("female");
    expect(appearance.layers.find((layer) => layer.slot === "shirt")?.color).toBe(
      "blue",
    );
    expect(
      appearance.layers.some((layer) =>
        ["bandana", "glasses", "piercing"].includes(layer.profile),
      ),
    ).toBe(false);
    for (const layer of appearance.layers)
      expect(
        spriteLayerSheets(characterCatalog, appearance, layer, "travel").length,
      ).toBeGreaterThan(0);
    const saved = await database.query.userAttribute.findMany({
      where: eq(userAttribute.userId, userId),
    });
    for (const trait of traits)
      expect(saved.some((row) => row.attribute === trait)).toBe(true);
  });

  it("tracks gender changes without changing appearance selections or tutorial progress", async () => {
    const database = await getTestDatabase();
    const result = await registerCharacter(
      "freshbuild",
      {
        username: "freshbuild",
        bloodlineId: "character-register-bloodline",
        gender: "Female",
        hairstyle: "Ponytail",
      },
      { database },
    );
    expect(result.success, result.message).toBe(true);
    const before = await findUserDataForQueryUpdatedUser(database, "freshbuild");
    expect(resolveSpriteAppearance(before!).body).toBe("female");
    await database
      .update(userData)
      .set({ gender: "Male" })
      .where(eq(userData.userId, "freshbuild"));
    const after = await findUserDataForQueryUpdatedUser(database, "freshbuild");
    expect(resolveSpriteAppearance(after!).body).toBe("male");
    expect(after?.attributes).toEqual(before?.attributes);
    expect(after?.tutorialStep).toBe(0);
  });
});
