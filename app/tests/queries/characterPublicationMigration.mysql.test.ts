import { beforeEach, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { eq } from "drizzle-orm";
import { gameAsset } from "@/drizzle/schema";
import { unpackCharacterDesigns } from "@/libs/characterSprites/transport";
import { invalidateCharacterSceneCatalog } from "@/server/utils/caches/characterSceneCatalog";
import { characterManifestReferenceValidator } from "@/validators/characterManifest";
import { publishedCharacterSpriteAssets } from "../setup/publishedCharacterSprites";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
  runRawSql,
} from "../setup/testDatabase";
import publicationFixtures from "./fixtures/characterPublicationMigration.json";

const publications = publicationFixtures.map((row) => ({
  ...row,
  manifest: characterManifestReferenceValidator.parse(row.manifest),
  publishedManifest: characterManifestReferenceValidator.parse(row.publishedManifest),
}));

const migration = await readFile(
  new URL("../../drizzle/migrations/0202_rich_elektra.sql", import.meta.url),
  "utf8",
);
const bundled = new Map(
  publishedCharacterSpriteAssets().map((asset) => [asset.id, asset]),
);
/** Migration targets stay fixed when the bundled catalog receives later publications. */
const published = new Map(publications.map((row) => [row.id, row.publishedManifest]));
const customDefinitions = unpackCharacterDesigns(
  JSON.parse(
    gunzipSync(
      await readFile(
        new URL(
          "./fixtures/characterCustomPublicationMigration.json.gz",
          import.meta.url,
        ),
      ),
    ).toString(),
  ),
);
const tailConfig = customDefinitions[0]!.characterConfig!;

/** Exercise publication CAS guards against stored MySQL JSON, including staff-owned artwork. */
describeWithDatabase("fitted character publication migration", () => {
  beforeEach(async () => {
    await resetTables(gameAsset);
    await invalidateCharacterSceneCatalog();
  });

  it("advances every reviewed reference, preserves metadata and is idempotent", async () => {
    const database = await getTestDatabase();
    await database.insert(gameAsset).values(
      publications.map((previous) => ({
        ...bundled.get(previous.id)!,
        name: `Staff name: ${previous.id}`,
        hidden: true,
        image: previous.image,
        characterManifest: previous.manifest,
      })),
    );
    const before = await database.query.gameAsset.findMany({ orderBy: gameAsset.id });
    await runRawSql(migration);
    const after = await database.query.gameAsset.findMany({ orderBy: gameAsset.id });
    const savedById = new Map(after.map((row) => [row.id, row]));
    for (const previous of before) {
      const saved = savedById.get(previous.id);
      expect(saved).toEqual({
        ...previous,
        characterManifest: published.get(previous.id) ?? null,
        image: bundled.get(previous.id)!.image,
        updatedAt: saved!.updatedAt,
      });
    }
    await runRawSql(migration);
    expect(await database.query.gameAsset.findMany({ orderBy: gameAsset.id })).toEqual(
      after,
    );
  });

  it("preserves replaced references and inline configurations while retaining custom posters", async () => {
    const database = await getTestDatabase();
    const [replaced, custom, poster] = publications.slice(0, 3);
    await database.insert(gameAsset).values(
      [replaced!, custom!, poster!].map((previous) => ({
        ...bundled.get(previous.id)!,
        image: "https://example.com/staff-poster.webp",
        characterManifest:
          previous === replaced
            ? { ...previous.manifest, url: "https://example.com/staff-manifest.gz" }
            : previous.manifest,
        characterConfig: previous === custom ? tailConfig : null,
      })),
    );
    const before = await database.query.gameAsset.findMany({ orderBy: gameAsset.id });
    await runRawSql(migration);
    for (const previous of before) {
      const saved = await database.query.gameAsset.findFirst({
        where: eq(gameAsset.id, previous.id),
      });
      if (previous.id === poster!.id)
        expect(saved).toMatchObject({
          image: previous.image,
          characterManifest: published.get(previous.id) ?? null,
        });
      else expect(saved).toEqual(previous);
    }
  });

  it("preserves a poster with a case-changed file key while advancing its reviewed manifest", async () => {
    const database = await getTestDatabase();
    const previous = publications.find((publication) => publication.id === "axe")!;
    const image = previous.image.replace("g0dm", "G0dm");
    expect(image).not.toBe(previous.image);
    await database.insert(gameAsset).values({
      ...bundled.get(previous.id)!,
      image,
      characterManifest: previous.manifest,
    });
    await runRawSql(migration);
    expect(
      await database.query.gameAsset.findFirst({
        where: eq(gameAsset.id, previous.id),
      }),
    ).toMatchObject({
      image,
      characterManifest: published.get(previous.id) ?? null,
    });
  });

  it.each(
    customDefinitions.map((asset) => [asset.id, asset.characterConfig!] as const),
  )(
    "compacts the reviewed custom definition %s and preserves later staff configuration",
    async (id, characterConfig) => {
      const database = await getTestDatabase();
      await database.insert(gameAsset).values({
        id,
        name: id,
        url: "",
        type: "CHARACTER",
        image: "https://example.com/custom-poster.webp",
        characterConfig,
        characterManifest: null,
      });
      await runRawSql(migration);
      const compacted = (await database.query.gameAsset.findFirst({
        where: eq(gameAsset.id, id),
      }))!;
      expect(compacted.characterConfig).toBeNull();
      expect(compacted.characterManifest?.category).toBe(characterConfig.category);
      expect(compacted.name).toBe(id);
      expect(compacted.image).toBe("https://example.com/custom-poster.webp");
      await runRawSql(migration);
      expect(
        await database.query.gameAsset.findFirst({ where: eq(gameAsset.id, id) }),
      ).toEqual(compacted);
      await database
        .update(gameAsset)
        .set({
          characterManifest: null,
          characterConfig: { ...characterConfig, defaultColor: "white" },
        })
        .where(eq(gameAsset.id, id));
      const edited = await database.query.gameAsset.findFirst({
        where: eq(gameAsset.id, id),
      });
      await runRawSql(migration);
      expect(
        await database.query.gameAsset.findFirst({ where: eq(gameAsset.id, id) }),
      ).toEqual(edited);
    },
  );
});
