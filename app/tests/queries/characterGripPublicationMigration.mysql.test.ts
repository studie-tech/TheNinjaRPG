import { beforeEach, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { gameAsset } from "@/drizzle/schema";
import { invalidateCharacterSceneCatalog } from "@/server/utils/caches/characterSceneCatalog";
import {
  type CharacterManifestReference,
  characterManifestReferenceValidator,
} from "@/validators/characterManifest";
import { customCharacterConfig } from "../setup/customCharacters";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
  runRawSql,
} from "../setup/testDatabase";

const fixtures = JSON.parse(
  gunzipSync(
    await readFile(
      new URL("./fixtures/characterGripPublicationMigration.json.gz", import.meta.url),
    ),
  ).toString(),
) as { publications: Publication[]; unchanged: Publication };
for (const row of [...fixtures.publications, fixtures.unchanged]) {
  row.manifest = characterManifestReferenceValidator.parse(row.manifest);
  if (row.publishedManifest)
    row.publishedManifest = characterManifestReferenceValidator.parse(
      row.publishedManifest,
    );
}
const migration = await readFile(
  new URL("../../drizzle/migrations/0207_curvy_katie_power.sql", import.meta.url),
  "utf8",
);

describeWithDatabase("character grip publication migration", () => {
  beforeEach(async () => {
    await resetTables(gameAsset);
    await invalidateCharacterSceneCatalog();
  });

  it("publishes every reviewed grip without changing staff metadata and is idempotent", async () => {
    const database = await getTestDatabase();
    await database
      .insert(gameAsset)
      .values([...fixtures.publications, fixtures.unchanged].map(assetRow));
    const before = await database.query.gameAsset.findMany({ orderBy: gameAsset.id });
    await runRawSql(migration);
    const after = await database.query.gameAsset.findMany({ orderBy: gameAsset.id });
    const targets = new Map(
      fixtures.publications.map((row) => [row.id, row.publishedManifest]),
    );
    for (let index = 0; index < before.length; index++) {
      const previous = before[index]!;
      const saved = after[index]!;
      const target = targets.get(previous.id);
      expect(saved).toEqual(
        target
          ? { ...previous, characterManifest: target, updatedAt: saved.updatedAt }
          : previous,
      );
      if (target)
        expect(saved.updatedAt.getTime()).toBeGreaterThan(previous.updatedAt.getTime());
    }
    await runRawSql(migration);
    expect(await database.query.gameAsset.findMany({ orderBy: gameAsset.id })).toEqual(
      after,
    );
  });

  it("preserves staff publications, inline edits and different asset types", async () => {
    const database = await getTestDatabase();
    const [referenced, inline, differentType, missing] = fixtures.publications;
    await database.insert(gameAsset).values([
      {
        ...assetRow(referenced!),
        characterManifest: {
          ...referenced!.manifest,
          url: "https://uploadthing.b-cdn.net/f/staff-publication.gz",
        },
      },
      {
        ...assetRow(inline!),
        characterConfig: customCharacterConfig("body"),
      },
      { ...assetRow(differentType!), type: "STATIC" },
      { ...assetRow(missing!), characterManifest: null },
    ]);
    const before = await database.query.gameAsset.findMany({ orderBy: gameAsset.id });
    await runRawSql(migration);
    expect(await database.query.gameAsset.findMany({ orderBy: gameAsset.id })).toEqual(
      before,
    );
  });
});

/** Staff-owned metadata must survive a publication-only artwork update. */
const assetRow = (publication: Publication) => ({
  id: publication.id,
  name: `Staff name: ${publication.id}`,
  type: "CHARACTER" as const,
  url: "",
  image: "https://uploadthing.b-cdn.net/f/staff-poster.webp",
  hidden: true,
  characterManifest: publication.manifest,
  characterConfig: null,
  updatedAt: new Date("2000-01-01T00:00:00.000Z"),
});

type Publication = {
  id: string;
  manifest: CharacterManifestReference;
  publishedManifest?: CharacterManifestReference;
};
