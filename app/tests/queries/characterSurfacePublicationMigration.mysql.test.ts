import { beforeEach, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { GameAssetTypes } from "@/drizzle/constants";
import { gameAsset } from "@/drizzle/schema";
import { invalidateCharacterSceneCatalog } from "@/server/utils/caches/characterSceneCatalog";
import type { CharacterConfig } from "@/validators/characterAsset";
import {
  type CharacterManifestReference,
  characterManifestReferenceValidator,
} from "@/validators/characterManifest";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
  runRawSql,
} from "../setup/testDatabase";

// Historical JSON stays untouched so MySQL hashes the original stored configuration.
const fixtures = JSON.parse(
  gunzipSync(
    await readFile(
      new URL(
        "./fixtures/characterSurfacePublicationMigration.json.gz",
        import.meta.url,
      ),
    ),
  ).toString(),
) as { publications: Publication[]; unchanged: Publication };
// Validate object references before insertion: serialized JSON strings would exercise different CAS guards.
for (const row of [...fixtures.publications, fixtures.unchanged]) {
  if (row.manifest)
    row.manifest = characterManifestReferenceValidator.parse(row.manifest);
  if (row.publishedManifest)
    row.publishedManifest = characterManifestReferenceValidator.parse(
      row.publishedManifest,
    );
}
const migration = await readFile(
  new URL("../../drizzle/migrations/0204_common_silvermane.sql", import.meta.url),
  "utf8",
);

describeWithDatabase("character surface publication migration", () => {
  beforeEach(async () => {
    await resetTables(gameAsset);
    await invalidateCharacterSceneCatalog();
  });

  it("advances every reviewed publication, preserves staff metadata and is idempotent", async () => {
    const database = await getTestDatabase();
    await database
      .insert(gameAsset)
      .values([...fixtures.publications.map(assetRow), assetRow(fixtures.unchanged)]);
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
          ? {
              ...previous,
              characterConfig: null,
              characterManifest: target,
              updatedAt: saved.updatedAt,
            }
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

  it("preserves replaced references, edited inline JSON and different asset types", async () => {
    const database = await getTestDatabase();
    const referenced = fixtures.publications.filter((row) => row.manifest).slice(0, 3);
    const inline = fixtures.publications.find((row) => row.config)!;
    const changedColor = Object.keys(inline.config!.variants)
      .map((key) => key.split("/")[1])
      .find((color) => color !== inline.config!.defaultColor)!;
    await database.insert(gameAsset).values([
      {
        ...assetRow(referenced[0]!),
        characterManifest: {
          ...referenced[0]!.manifest!,
          url: "https://uploadthing.b-cdn.net/f/staff-publication.gz",
        },
      },
      { ...assetRow(referenced[1]!), characterConfig: inline.config },
      {
        ...assetRow(referenced[2]!),
        type: GameAssetTypes.find((type) => type !== "CHARACTER")!,
      },
      {
        ...assetRow(inline),
        characterConfig: { ...inline.config!, defaultColor: changedColor },
      },
    ]);
    const before = await database.query.gameAsset.findMany({ orderBy: gameAsset.id });
    await runRawSql(migration);
    expect(await database.query.gameAsset.findMany({ orderBy: gameAsset.id })).toEqual(
      before,
    );
  });
});

/** Use staff-owned metadata to ensure publication changes cannot overwrite unrelated edits. */
const assetRow = (publication: Publication) => ({
  id: publication.id,
  name: `Staff name: ${publication.id}`,
  type: "CHARACTER" as const,
  url: "",
  image: "https://uploadthing.b-cdn.net/f/staff-poster.webp",
  hidden: true,
  characterManifest: publication.manifest ?? null,
  characterConfig: publication.config ?? null,
  updatedAt: new Date("2000-01-01T00:00:00.000Z"),
});

type Publication = {
  id: string;
  manifest?: CharacterManifestReference;
  config?: CharacterConfig;
  publishedManifest?: CharacterManifestReference;
};
