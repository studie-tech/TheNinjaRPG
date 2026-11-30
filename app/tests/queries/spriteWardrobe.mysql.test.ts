import { beforeEach, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { eq, sql } from "drizzle-orm";
import { userAttribute, userData } from "@/drizzle/schema";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { updateSpriteWardrobe } from "@/queries/characterSprites";
import { profileRouter } from "@/server/api/routers/profile";
import { defaultSpriteWardrobe } from "@/validators/spriteWardrobe";
import { insertUsers } from "../setup/factories";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

const userId = "wardrobe-owner";
describeWithDatabase("sprite wardrobe persistence", () => {
  beforeEach(async () => {
    await resetTables(userAttribute, userData);
    await insertUsers([{ userId }]);
  });
  it("saves clothing and accessories independently and rejects stale snapshots or combat writes", async () => {
    const database = await getTestDatabase();
    const caller = callerForDatabase(profileRouter, userId, database);
    const clothing = { top: "blue", trousers: "gray", footwear: "brown" } as const;
    expect(
      (await caller.updateSpriteWardrobe({ clothing })).userPatch?.spriteWardrobe,
    ).toEqual({ ...defaultSpriteWardrobe, clothing });
    const accessories = { eyeWrap: false, glasses: true, piercing: false };
    const result = await caller.updateSpriteWardrobe({ accessories });
    expect(result.userPatch?.spriteWardrobe).toEqual({ clothing, accessories });
    expect(
      (await updateSpriteWardrobe(database, userId, null, defaultSpriteWardrobe))
        .rowsAffected,
    ).toBe(0);
    await database
      .update(userData)
      .set({ status: "BATTLE" })
      .where(eq(userData.userId, userId));
    expect(
      (await caller.updateSpriteWardrobe({ clothing: defaultSpriteWardrobe.clothing }))
        .success,
    ).toBe(false);
    const saved = await database.query.userData.findFirst({
      where: eq(userData.userId, userId),
    });
    expect(saved?.spriteWardrobe).toEqual({ clothing, accessories });
    expect(
      resolveSpriteAppearance(saved!).layers.find((layer) => layer.slot === "shirt")
        ?.color,
    ).toBe("blue");
  });
  it("migrates removable trait rows without losing accessories or natural features", async () => {
    const database = await getTestDatabase();
    await database.insert(userAttribute).values(
      ["Hat", "Glasses", "Piercing", "Long Hair", "Scar"].map((attribute, index) => ({
        id: `wardrobe-${index}`,
        userId,
        attribute,
      })),
    );
    const migration = await readFile(
      new URL("../../drizzle/migrations/0199_ordinary_kang.sql", import.meta.url),
      "utf8",
    );
    // Storage migration statements have separate fixtures; this exercises only wardrobe data.
    for (const statement of migration
      .slice(migration.indexOf("UPDATE `UserData`"))
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean))
      await database.execute(sql.raw(statement));
    const saved = await database.query.userData.findFirst({
      where: eq(userData.userId, userId),
      with: { attributes: true },
    });
    expect(saved?.spriteWardrobe?.accessories).toEqual({
      eyeWrap: true,
      glasses: true,
      piercing: true,
    });
    expect(saved?.attributes.map((row) => row.attribute).sort()).toEqual([
      "Long Hair",
      "Scar",
    ]);
    expect(
      resolveSpriteAppearance(saved!).layers.map((layer) => layer.profile),
    ).toEqual(
      expect.arrayContaining(["bandana", "glasses", "piercing", "hair-long", "scar"]),
    );
  });
});
