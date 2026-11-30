import { expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { GameAssetTypes } from "@/drizzle/constants";
import { gameAsset, item, itemVariant } from "@/drizzle/schema";
import type { CharacterConfig } from "@/validators/characterAsset";
import { characterAssets } from "../setup/characterSprites";
import { insertItems } from "../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  queryRawSql,
  resetTables,
  runRawSql,
} from "../setup/testDatabase";

const migration = await readFile(
  new URL("../../drizzle/migrations/0199_ordinary_kang.sql", import.meta.url),
  "utf8",
);
// Wardrobe backfill has its own fixtures; these statements exercise the storage rename independently.
const storage = migration
  .split(";")
  .filter((statement) => !/`UserData`|`UserAttribute`/.test(statement))
  .join(";");
const tables = [
  ["GameAsset", "CharacterAssetRenameTest"],
  ["Item", "CharacterItemRenameTest"],
  ["ItemVariant", "CharacterVariantRenameTest"],
] as const;

describeWithDatabase("character storage migration", () => {
  it("preserves saved designs, item fields and variant inheritance while retiring the generator aliases", async () => {
    await resetTables(itemVariant, item, gameAsset);
    const database = await getTestDatabase();
    const source = characterAssets.find((asset) => asset.id === "shirt")!;
    await database.insert(gameAsset).values([
      source,
      {
        id: "static-art",
        name: "Scenery",
        type: "STATIC",
        image: "https://example.com/scenery.png",
        url: "https://example.com/scenery.png",
        licenseDetails: "Scenery licence",
      },
      {
        id: "animation-art",
        name: "Effect",
        type: "ANIMATION",
        image: "https://example.com/effect.png",
        url: "https://example.com/effect.png",
        licenseDetails: "Effect licence",
      },
    ]);
    await insertItems([
      {
        id: "configured",
        characterProfile: "coat",
        characterColor: "blue",
        characterMaterialColors: { cloth: "red", trim: "gold" },
      },
      {
        id: "unconfigured",
        characterProfile: null,
        characterColor: null,
        characterMaterialColors: null,
      },
    ]);
    await database.insert(itemVariant).values({
      id: "variant",
      itemId: "configured",
      name: "Alternate",
      image: "https://example.com/variant.png",
      costType: "MONEY",
      characterProfile: "katana",
      characterColor: null,
      characterMaterialColors: { metal: "silver", wood: null },
    });
    const expectedItems = await queryRawSql(
      "SELECT id, characterProfile, characterColor, characterMaterialColors FROM Item ORDER BY id",
    );
    const expectedVariants = await queryRawSql(
      "SELECT id, characterProfile, characterColor, characterMaterialColors FROM ItemVariant ORDER BY id",
    );
    const redirects = (sql: string) =>
      tables.reduce(
        (result, [from, to]) => result.replaceAll(`\`${from}\``, `\`${to}\``),
        sql,
      );
    const currentTypes = GameAssetTypes.map((type) => `'${type}'`).join(",");
    try {
      for (const [from, to] of tables)
        await runRawSql(
          `CREATE TABLE \`${to}\` LIKE \`${from}\`; INSERT INTO \`${to}\` SELECT * FROM \`${from}\`;`,
        );
      await runRawSql(`
        ALTER TABLE \`CharacterAssetRenameTest\` DROP COLUMN \`characterManifest\`;
        ALTER TABLE \`CharacterAssetRenameTest\` MODIFY COLUMN \`type\` enum(${currentTypes},'LPC') NOT NULL;
        UPDATE \`CharacterAssetRenameTest\` SET \`type\` = 'LPC' WHERE \`type\` = 'CHARACTER';
        ALTER TABLE \`CharacterAssetRenameTest\` RENAME COLUMN \`characterConfig\` TO \`lpcConfig\`;
        UPDATE \`CharacterAssetRenameTest\` SET \`lpcConfig\` = JSON_SET(\`lpcConfig\`, '$.upstream', JSON_ARRAY(JSON_OBJECT('id', 'retired-source')), '$.attributions', JSON_ARRAY(JSON_OBJECT('authors', JSON_ARRAY('Retired artist'))), '$.sourceUrl', 'https://example.com/retired-source') WHERE \`id\` = 'shirt';
        UPDATE \`CharacterAssetRenameTest\` SET \`url\` = 'https://example.com/retired-credits', \`licenseDetails\` = 'Retired character licence' WHERE \`id\` = 'shirt';
        ALTER TABLE \`CharacterItemRenameTest\` RENAME COLUMN \`characterProfile\` TO \`lpcProfile\`, RENAME COLUMN \`characterColor\` TO \`lpcColor\`, RENAME COLUMN \`characterMaterialColors\` TO \`lpcMaterialColors\`;
        ALTER TABLE \`CharacterVariantRenameTest\` RENAME COLUMN \`characterProfile\` TO \`lpcProfile\`, RENAME COLUMN \`characterColor\` TO \`lpcColor\`, RENAME COLUMN \`characterMaterialColors\` TO \`lpcMaterialColors\`;
      `);
      await runRawSql(redirects(storage));
      const assets = await queryRawSql<{
        id: string;
        type: string;
        characterConfig: CharacterConfig | null;
        characterManifest: null;
        url: string;
        licenseDetails: string;
      }>(
        "SELECT id, type, characterConfig, characterManifest, url, licenseDetails FROM CharacterAssetRenameTest ORDER BY id",
      );
      expect(assets.find((asset) => asset.id === "shirt")).toEqual({
        id: "shirt",
        type: "CHARACTER",
        characterConfig: source.characterConfig,
        characterManifest: null,
        url: "",
        licenseDetails: "",
      });
      expect(assets.filter((asset) => asset.id !== "shirt")).toEqual([
        {
          id: "animation-art",
          type: "ANIMATION",
          characterConfig: null,
          characterManifest: null,
          url: "https://example.com/effect.png",
          licenseDetails: "Effect licence",
        },
        {
          id: "static-art",
          type: "STATIC",
          characterConfig: null,
          characterManifest: null,
          url: "https://example.com/scenery.png",
          licenseDetails: "Scenery licence",
        },
      ]);
      expect(
        await queryRawSql(
          "SELECT id, characterProfile, characterColor, characterMaterialColors FROM CharacterItemRenameTest ORDER BY id",
        ),
      ).toEqual(expectedItems);
      expect(
        await queryRawSql(
          "SELECT id, characterProfile, characterColor, characterMaterialColors FROM CharacterVariantRenameTest ORDER BY id",
        ),
      ).toEqual(expectedVariants);
      const columns = await queryRawSql<{ COLUMN_NAME: string }>(
        "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('CharacterAssetRenameTest','CharacterItemRenameTest','CharacterVariantRenameTest') AND COLUMN_NAME LIKE 'lpc%'",
      );
      expect(columns).toEqual([]);
    } finally {
      for (const [, table] of [...tables].reverse())
        await runRawSql(`DROP TABLE IF EXISTS \`${table}\``);
    }
  });
});
