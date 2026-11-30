import { GameAssetTypes } from "@/drizzle/constants";
import { runRawSql } from "./testDatabase";

const currentTypes = GameAssetTypes.map((type) => `'${type}'`).join(",");
const historicalColumns = [
  ["GameAsset", [["characterConfig", "lpcConfig"]]],
  [
    "Item",
    [
      ["characterProfile", "lpcProfile"],
      ["characterColor", "lpcColor"],
      ["characterMaterialColors", "lpcMaterialColors"],
    ],
  ],
  [
    "ItemVariant",
    [
      ["characterProfile", "lpcProfile"],
      ["characterColor", "lpcColor"],
      ["characterMaterialColors", "lpcMaterialColors"],
    ],
  ],
] as const;

/** Execute applied SQL unchanged against its historical column names, then restore the current fixture schema. */
export const runHistoricalCharacterMigration = async (statement: string) => {
  const referencedColumns = historicalColumns.filter(([table]) =>
    statement.includes(`\`${table}\``),
  );
  const hasGameAssets = referencedColumns.some(([table]) => table === "GameAsset");
  const rename = (historical: boolean) =>
    referencedColumns
      .map(
        ([table, columns]) =>
          `ALTER TABLE \`${table}\` ${columns
            .map(([current, legacy]) =>
              historical
                ? `RENAME COLUMN \`${current}\` TO \`${legacy}\``
                : `RENAME COLUMN \`${legacy}\` TO \`${current}\``,
            )
            .join(", ")};`,
      )
      .join("\n");
  // Both enum labels are admitted while values move between the historical and current contracts.
  await runRawSql(`
    ${
      hasGameAssets
        ? `ALTER TABLE \`GameAsset\` MODIFY COLUMN \`type\` enum(${currentTypes},'LPC') NOT NULL;
    UPDATE \`GameAsset\` SET \`type\` = 'LPC' WHERE \`type\` = 'CHARACTER';
    `
        : ""
    }
    ${rename(true)}
  `);
  try {
    await runRawSql(statement);
  } finally {
    await runRawSql(`
      ${rename(false)}
      ${
        hasGameAssets
          ? `UPDATE \`GameAsset\` SET \`type\` = 'CHARACTER' WHERE \`type\` = 'LPC';
      ALTER TABLE \`GameAsset\` MODIFY COLUMN \`type\` enum(${currentTypes}) NOT NULL;
      `
          : ""
      }
    `);
  }
};
