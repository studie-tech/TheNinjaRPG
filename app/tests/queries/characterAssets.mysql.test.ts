import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { json, mysqlTable, varchar } from "drizzle-orm/mysql-core";
import sharp from "sharp";
import { actionLog, gameAsset, item, itemVariant, userData } from "@/drizzle/schema";
import {
  buildCharacterCatalog,
  spriteLayerSheets,
} from "@/libs/characterSprites/catalog";
import { characterSelectionError } from "@/libs/characterSprites/equipment";
import { CHARACTER_CORE_PROFILES } from "@/libs/characterSprites/library";
import { resolveCharacterAsset } from "@/libs/characterSprites/manifest";
import { unpackCharacterDesigns } from "@/libs/characterSprites/transport";
import { UPLOADTHING_HOST } from "@/libs/uploadthing";
import {
  compactCharacterAsset,
  deleteUnreferencedCharacterAsset,
  listCharacterAssets,
} from "@/queries/asset";
import { findCharacterDesignForSelection } from "@/queries/characterSprites";
import { gameAssetRouter } from "@/routers/asset";
import * as characterSceneCatalog from "@/server/utils/caches/characterSceneCatalog";
import * as ssrf from "@/server/utils/ssrf";
import { gameAssetValidator } from "@/validators/asset";
import type { CharacterConfig } from "@/validators/characterAsset";
import { characterManifestReferenceValidator } from "@/validators/characterManifest";
import { characterModelSeedAssets } from "../../drizzle/data/characterModels/seed";
import { seedCharacterAssets } from "../../drizzle/seeds/characterModels";
import { prepareDevCharacter } from "../../scripts/dev-characters";
import { loadCharacterSceneSources } from "../setup/characterSceneSources";
import { characterAssets } from "../setup/characterSprites";
import { customCharacterConfig } from "../setup/customCharacters";
import { deferred } from "../setup/deferred";
import { insertItems, insertUsers } from "../setup/factories";
import { publishedCharacterSpriteAssets } from "../setup/publishedCharacterSprites";
import { rateLimitResponse } from "../setup/rateLimit";
import {
  aroundStatements,
  beforeStatements,
  failStatements,
} from "../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
  runRawSql,
} from "../setup/testDatabase";
import publicationFixtures from "./fixtures/characterPublicationMigration.json";
import itemAppearanceMigration from "./fixtures/itemAppearanceMigration.json";

const bundledAssets = publishedCharacterSpriteAssets();
const nativeAssets = await characterModelSeedAssets();
const manifestReferences = new Map(
  bundledAssets.map((asset) => [asset.characterManifest.url, asset.characterManifest]),
);
const fetchedManifests: string[] = [];
const originalFetch = globalThis.fetch;

const migrationAsset = mysqlTable("CharacterGameAssetMigrationTest", {
  id: varchar("id", { length: 191 }),
  name: varchar("name", { length: 191 }),
  type: varchar("type", { length: 32 }),
  // The applied migration creates this historical physical column.
  characterConfig: json("lpcConfig").$type<CharacterConfig>(),
});

describeWithDatabase("CHARACTER GameAsset persistence", () => {
  beforeEach(async () => {
    fetchedManifests.length = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const rateLimit = rateLimitResponse(init);
      if (rateLimit) return rateLimit;
      const url = String(input);
      const reference = manifestReferences.get(url);
      if (!reference) return originalFetch(input, init);
      fetchedManifests.push(url);
      const bytes = await readFile(
        join(
          homedir(),
          ".cache",
          "tnr",
          "character-manifests",
          `${reference.sha256}.gz`,
        ),
      );
      return new Response(new Uint8Array(bytes));
    });
    await resetTables(itemVariant, item, gameAsset, userData, actionLog);
    await characterSceneCatalog.invalidateCharacterSceneCatalog();
  }, 30_000);

  afterEach(() => vi.restoreAllMocks());

  /** Seed the reviewed content and existing destinations; the migration owns new definitions. */
  const insertAppearanceContent = async () => {
    const database = await getTestDatabase();
    const targets = new Set(
      itemAppearanceMigration.flatMap((row) =>
        "characterProfile" in row.set ? [row.set.characterProfile] : [],
      ),
    );
    const created = new Set([
      "kitsune-armor",
      "rugged-flak-jacket",
      "paired-daggers",
      "paired-katana",
    ]);
    const destinations = new Map(
      publicationFixtures.map((row) => [
        row.id,
        characterManifestReferenceValidator.parse(row.publishedManifest),
      ]),
    );
    await database.insert(gameAsset).values(
      bundledAssets
        .filter((asset) => targets.has(asset.id) && !created.has(asset.id))
        .map((asset) => ({
          ...asset,
          characterManifest: destinations.get(asset.id) ?? asset.characterManifest,
        })),
    );
    await insertItems(
      itemAppearanceMigration
        .filter((row) => row.kind === "Item")
        .map((row) => ({
          ...row.before,
          updatedAt: new Date(`${row.before.updatedAt.replace(" ", "T")}Z`),
        })),
    );
    for (const row of itemAppearanceMigration.filter(
      (row) => row.kind === "ItemVariant",
    )) {
      if (!row.before.itemId) throw new Error("Variant fixture requires its parent");
      await database.insert(itemVariant).values({
        ...row.before,
        itemId: row.before.itemId,
        costType: "MONEY",
        updatedAt: new Date(`${row.before.updatedAt.replace(" ", "T")}Z`),
      });
    }
  };

  /** Read the item and variant results together so both inheritance levels are checked. */
  const readAppearanceContent = async () => {
    const database = await getTestDatabase();
    const ids = itemAppearanceMigration.map((row) => row.before.id);
    const [items, variants] = await Promise.all([
      database.query.item.findMany({ where: inArray(item.id, ids) }),
      database.query.itemVariant.findMany({ where: inArray(itemVariant.id, ids) }),
    ]);
    return new Map([...items, ...variants].map((row) => [row.id, row]));
  };

  it("migrates every reviewed appearance and preserves unrelated content on repeated runs", async () => {
    await insertAppearanceContent();
    const before = await readAppearanceContent();
    const migration = await readFile(
      new URL("../../drizzle/migrations/0202_rich_elektra.sql", import.meta.url),
      "utf8",
    );
    await runRawSql(migration);
    const database = await getTestDatabase();
    const createdIds = [
      "kitsune-armor",
      "rugged-flak-jacket",
      "paired-daggers",
      "paired-katana",
    ].sort();
    // SQL NULL keeps published definitions eligible for configuration CAS guards; JSON null does not.
    const publishedOnly = await database
      .select({ id: gameAsset.id })
      .from(gameAsset)
      .where(and(inArray(gameAsset.id, createdIds), isNull(gameAsset.characterConfig)))
      .orderBy(gameAsset.id);
    expect(publishedOnly.map((asset) => asset.id)).toEqual(createdIds);
    const after = await readAppearanceContent();
    expect(after.size).toBe(itemAppearanceMigration.length);
    for (const row of itemAppearanceMigration) {
      const saved = after.get(row.before.id);
      expect(saved).toMatchObject(row.set);
      const unchanged = Object.fromEntries(
        Object.entries(before.get(row.before.id) ?? {}).filter(
          ([field]) => field !== "updatedAt" && !(field in row.set),
        ),
      );
      expect(saved).toMatchObject(unchanged);
    }
    await runRawSql(migration);
    expect(await readAppearanceContent()).toEqual(after);
  });

  it("leaves revised content, custom dyes and conflicting destination definitions untouched", async () => {
    await insertAppearanceContent();
    const database = await getTestDatabase();
    const ring = "nTr00p6uwLbooR3P67QJ-";
    const spear = "-LzgdTM1yTjlezOyjd-6H";
    const bloodthorn = "yVNeLzxHSFkNpTPnlm7yQ";
    const fire = "sXaqXBYXGHvK75D7Bpo1h";
    const daggers = "3EioEk3tLF0SzQTEZPsSm";
    const knife = "ACz3MvMZeKArhqCiWQPlv";
    await Promise.all([
      database.update(item).set({ characterColor: "red" }).where(eq(item.id, ring)),
      database
        .update(item)
        .set({
          description: "Staff-authored appearance intent",
          characterMaterialColors: { metal: "gold" },
        })
        .where(eq(item.id, spear)),
      database
        .update(item)
        .set({ updatedAt: new Date("2030-01-01T00:00:00Z") })
        .where(eq(item.id, bloodthorn)),
      database
        .update(item)
        .set({ characterMaterialColors: { metal: "red" } })
        .where(eq(item.id, fire)),
      database
        .update(item)
        .set({ image: "https://example.com/staff-authored-knife.webp" })
        .where(eq(item.id, knife)),
      database.insert(gameAsset).values({
        ...bundledAssets.find((asset) => asset.id === "dagger")!,
        id: "paired-daggers",
        name: "Staff paired blades",
      }),
    ]);
    const before = await readAppearanceContent();
    const migration = await readFile(
      new URL("../../drizzle/migrations/0202_rich_elektra.sql", import.meta.url),
      "utf8",
    );
    await runRawSql(migration);
    const after = await readAppearanceContent();
    for (const id of [ring, spear, bloodthorn, fire, daggers, knife])
      expect(after.get(id)).toEqual(before.get(id));
    expect(
      await database.query.gameAsset.findFirst({
        where: eq(gameAsset.id, "paired-daggers"),
      }),
    ).toMatchObject({ name: "Staff paired blades" });
    expect(after.get("u9mXSgVW_QjkRzCejGXZ1")).toMatchObject({
      characterProfile: "weapon-c8b41947d7",
      characterColor: "gray",
    });
    expect(after.get("xFyTBqje5M1_68EqRRoBu")).toMatchObject({
      characterProfile: "weapon-a40f5c2bc7",
    });
  });

  it.each(["bytes", "url"] as const)(
    "preserves item and variant assignments when the destination manifest %s changes",
    async (field) => {
      await insertAppearanceContent();
      const database = await getTestDatabase();
      const destination = bundledAssets.find(
        (asset) => asset.id === "weapon-a40f5c2bc7",
      )!;
      const reference = {
        ...destination.characterManifest,
        ...(field === "bytes"
          ? { bytes: destination.characterManifest.bytes + 1 }
          : { url: destination.characterManifest.url.replace("/f/", "/f/staff-") }),
      };
      await database
        .update(gameAsset)
        .set({ characterManifest: reference })
        .where(eq(gameAsset.id, destination.id));
      const definition = await database.query.gameAsset.findFirst({
        where: eq(gameAsset.id, destination.id),
      });
      const before = await readAppearanceContent();
      const migration = await readFile(
        new URL("../../drizzle/migrations/0202_rich_elektra.sql", import.meta.url),
        "utf8",
      );
      await runRawSql(migration);
      const after = await readAppearanceContent();
      for (const id of ["-LzgdTM1yTjlezOyjd-6H", "xFyTBqje5M1_68EqRRoBu"])
        expect(after.get(id)).toEqual(before.get(id));
      expect(
        await database.query.gameAsset.findFirst({
          where: eq(gameAsset.id, destination.id),
        }),
      ).toEqual(definition);
    },
  );

  it("preserves assignments when a matching destination manifest also has inline staff artwork", async () => {
    await insertAppearanceContent();
    const database = await getTestDatabase();
    const profiles = itemAppearanceMigration.flatMap((row) =>
      "characterProfile" in row.set && row.set.characterProfile
        ? [row.set.characterProfile]
        : [],
    );
    const configuration = customCharacterConfig("shirt");
    await database
      .insert(gameAsset)
      .values(
        bundledAssets
          .filter((asset) => profiles.includes(asset.id))
          .map((asset) => ({ ...asset, characterConfig: configuration })),
      )
      .onDuplicateKeyUpdate({ set: { characterConfig: configuration } });
    const before = await readAppearanceContent();
    const definitions = await database.query.gameAsset.findMany({
      where: inArray(gameAsset.id, profiles),
      orderBy: gameAsset.id,
    });
    const migration = await readFile(
      new URL("../../drizzle/migrations/0202_rich_elektra.sql", import.meta.url),
      "utf8",
    );
    await runRawSql(migration);
    const after = await readAppearanceContent();
    for (const row of itemAppearanceMigration)
      if ("characterProfile" in row.set)
        expect(after.get(row.before.id)).toEqual(before.get(row.before.id));
      else expect(after.get(row.before.id)).toMatchObject(row.set);
    expect(
      await database.query.gameAsset.findMany({
        where: inArray(gameAsset.id, profiles),
        orderBy: gameAsset.id,
      }),
    ).toEqual(definitions);
  });

  it("backfills the complete catalog through the deployment migration and preserves staff edits on rerun", async () => {
    const migration = await readFile(
      new URL("../../drizzle/migrations/0131_lpc_game_assets.sql", import.meta.url),
      "utf8",
    );
    const data = migration
      .slice(migration.indexOf("INSERT INTO"))
      .replaceAll("`GameAsset`", "`CharacterGameAssetMigrationTest`");
    const database = await getTestDatabase();
    await runRawSql(
      "CREATE TABLE `CharacterGameAssetMigrationTest` LIKE `GameAsset`; ALTER TABLE `CharacterGameAssetMigrationTest` DROP COLUMN `characterConfig`; ALTER TABLE `CharacterGameAssetMigrationTest` MODIFY COLUMN `type` enum('STATIC','ANIMATION','SCENE_BACKGROUND','SCENE_CHARACTER','SFX','MUSIC') NOT NULL; INSERT INTO `CharacterGameAssetMigrationTest` (`id`,`name`,`type`,`image`,`url`) VALUES ('unrelated','Existing artwork','STATIC','https://example.com/art.png','https://example.com/art.png');",
    );
    try {
      await runRawSql(
        migration.replaceAll("`GameAsset`", "`CharacterGameAssetMigrationTest`"),
      );
      const imported = await database.select().from(migrationAsset);
      expect(imported).toHaveLength(64);
      expect(imported.filter((asset) => asset.type === "LPC")).toHaveLength(63);
      expect(
        imported.find((asset) => asset.id === "katana")?.characterConfig?.variants[
          "male/black/blue"
        ],
      ).toHaveLength(4);
      expect(imported.find((asset) => asset.id === "unrelated")).toMatchObject({
        type: "STATIC",
        name: "Existing artwork",
      });
      await database
        .update(migrationAsset)
        .set({ name: "Staff katana" })
        .where(eq(migrationAsset.id, "katana"));
      await runRawSql(data);
      expect(
        (
          await database
            .select()
            .from(migrationAsset)
            .where(eq(migrationAsset.id, "katana"))
        )[0]?.name,
      ).toBe("Staff katana");
    } finally {
      await runRawSql("DROP TABLE `CharacterGameAssetMigrationTest`");
    }
  });

  it("rejects a case-variant design ID even when MySQL finds its canonical row", async () => {
    const database = await getTestDatabase();
    await database
      .insert(gameAsset)
      .values(characterAssets.filter((asset) => asset.id === "katana"));
    const asset = await findCharacterDesignForSelection(database, "KATANA");
    expect(asset?.id).toBe("katana");
    expect(characterSelectionError("KATANA", null, asset)).toContain("existing");
    expect(characterSelectionError("katana", null, asset)).toBeNull();
  }, 120_000);

  it("seeds only manifest references and preserves both staff configurations and published-reference edits", async () => {
    const database = await getTestDatabase();
    const seed = await recordQueries(() => seedCharacterAssets(database));
    expect(
      seed.statements.filter((statement) =>
        statement.startsWith("insert into `GameAsset`"),
      ),
    ).toHaveLength(Math.ceil(nativeAssets.length / 10));
    expect(seed.result).toEqual({
      designs: nativeAssets.length,
      inserted: nativeAssets.length,
      preserved: 0,
    });
    const first = (await database.query.gameAsset.findFirst({
      where: eq(gameAsset.id, "katana"),
    }))!;
    const seeded = await database.query.gameAsset.findMany();
    const sources = (
      rows: {
        id: string;
        image: string;
        characterManifest: unknown;
        characterConfig: unknown;
      }[],
    ) =>
      Object.fromEntries(
        rows.map((row) => [
          row.id,
          {
            image: row.image,
            manifest: row.characterManifest,
            config: row.characterConfig,
          },
        ]),
      );
    expect(sources(seeded)).toEqual(sources(nativeAssets));
    expect(first.characterConfig).toBeNull();
    expect(first.characterManifest).toEqual(
      nativeAssets.find((asset) => asset.id === "katana")!.characterManifest,
    );
    expect(fetchedManifests).toEqual([]);
    const original = characterAssets.find((asset) => asset.id === "katana")!;
    const edited: CharacterConfig = {
      ...original.characterConfig,
      replacementSlots: ["shirt"],
    };
    await database
      .update(gameAsset)
      .set({ name: "Edited katana", characterConfig: edited, characterManifest: null })
      .where(eq(gameAsset.id, "katana"));
    const gem = nativeAssets.find((asset) => asset.id === "gem")!;
    const editedReference = {
      ...gem.characterManifest,
      url: gem.characterManifest.url.replace(
        new URL(gem.characterManifest.url).origin,
        UPLOADTHING_HOST,
      ),
    };
    await database
      .update(gameAsset)
      .set({ name: "Edited gem", characterManifest: editedReference })
      .where(eq(gameAsset.id, "gem"));
    const repeated = await recordQueries(() => seedCharacterAssets(database));
    expect(repeated.result).toEqual({
      designs: nativeAssets.length,
      inserted: 0,
      preserved: nativeAssets.length,
    });
    expect(repeated.statements).toHaveLength(1);
    expect(repeated.statements[0]).not.toMatch(/characterConfig|characterManifest/);
    expect(fetchedManifests).toEqual([]);
    expect(
      await database.query.gameAsset.findFirst({ where: eq(gameAsset.id, "katana") }),
    ).toMatchObject({
      name: "Edited katana",
      characterConfig: edited,
      characterManifest: null,
    });
    expect(
      await database.query.gameAsset.findFirst({ where: eq(gameAsset.id, "gem") }),
    ).toMatchObject({
      name: "Edited gem",
      characterConfig: null,
      characterManifest: editedReference,
    });
    const snapshot = await recordQueries(() => listCharacterAssets(database));
    expect(snapshot.statements).toHaveLength(1);
    expect(snapshot.result.filter((asset) => asset.characterConfig)).toHaveLength(1);
    const saved = await resolveCharacterAsset(
      snapshot.result.find((asset) => asset.id === "katana")!,
    );
    expect(
      spriteLayerSheets(
        buildCharacterCatalog([saved]),
        { version: 1, body: "female", layers: [] },
        { profile: "katana", color: "black" },
      ),
    ).toEqual(
      spriteLayerSheets(
        buildCharacterCatalog([original]),
        { version: 1, body: "female", layers: [] },
        { profile: "katana", color: "black" },
      ),
    );
  }, 30_000);

  it("compacts matching configurations atomically and preserves a staff edit made before the write", async () => {
    const database = await getTestDatabase();
    const config = customCharacterConfig("shirt");
    const legacy = {
      ...config,
      attributions: [],
      sourceUrl: "https://example.com/retired-credit",
      upstream: [],
    };
    const reference = bundledAssets.find(
      (asset) => asset.id === "shirt",
    )!.characterManifest;
    await database.insert(gameAsset).values(
      ["compact-match", "compact-edit"].map((id) => ({
        id,
        name: id,
        type: "CHARACTER" as const,
        image: "https://example.com/poster.png",
        hidden: true,
        characterConfig: legacy,
        url: "https://example.com/retired-credit",
        licenseDetails: "Retired licence",
      })),
    );
    const matched = await recordQueries(() =>
      compactCharacterAsset(database, "compact-match", config, reference),
    );
    expect(matched.statements).toHaveLength(1);
    expect(matched.result.rowsAffected).toBe(1);
    const compacted = await database.query.gameAsset.findFirst({
      where: eq(gameAsset.id, "compact-match"),
    });
    expect(compacted).toMatchObject({
      name: "compact-match",
      image: "https://example.com/poster.png",
      hidden: true,
      characterConfig: null,
      characterManifest: reference,
      url: "",
      licenseDetails: "",
    });
    expect(
      (await compactCharacterAsset(database, "compact-match", config, reference))
        .rowsAffected,
    ).toBe(0);
    expect(
      await database.query.gameAsset.findFirst({
        where: eq(gameAsset.id, "compact-match"),
      }),
    ).toEqual(compacted);
    const edited: CharacterConfig = { ...config, replacementSlots: ["legs"] };
    const interleaved = beforeStatements(database, gameAsset, [
      async () => {
        await database
          .update(gameAsset)
          .set({ characterConfig: edited })
          .where(eq(gameAsset.id, "compact-edit"));
      },
    ]);
    expect(
      (await compactCharacterAsset(interleaved, "compact-edit", config, reference))
        .rowsAffected,
    ).toBe(0);
    expect(
      await database.query.gameAsset.findFirst({
        where: eq(gameAsset.id, "compact-edit"),
      }),
    ).toMatchObject({
      name: "compact-edit",
      characterConfig: edited,
      characterManifest: null,
      url: "https://example.com/retired-credit",
      licenseDetails: "Retired licence",
    });
  });

  it("retries a deadlocked seed upsert while preserving every design and staff edits", async () => {
    const database = await getTestDatabase();
    await seedCharacterAssets(database);
    const original = (await database.query.gameAsset.findFirst({
      where: eq(gameAsset.id, "beard-stubble"),
    }))!;
    const edited = {
      name: "Staff stubble",
      image: "https://example.com/stubble.png",
      characterManifest: null,
      characterConfig: {
        ...characterAssets.find((asset) => asset.id === "beard-stubble")!
          .characterConfig,
        defaultColor: "gray",
      },
    };
    await database.update(gameAsset).set(edited).where(eq(gameAsset.id, original.id));
    const saved = await database.query.gameAsset.findFirst({
      where: eq(gameAsset.id, original.id),
    });
    await database.delete(gameAsset).where(eq(gameAsset.id, "gem"));
    const deadlocked = beforeStatements(database, gameAsset, [
      async () => {
        throw new Error("Failed query: insert into GameAsset", {
          cause: Object.assign(
            new Error(
              "Deadlock found when trying to get lock; try restarting transaction",
            ),
            { errno: 1213, code: "ER_LOCK_DEADLOCK", sqlState: "40001" },
          ),
        });
      },
    ]);

    const sync = await recordQueries(() => seedCharacterAssets(deadlocked));
    expect(sync.result).toEqual({
      designs: nativeAssets.length,
      inserted: 1,
      preserved: nativeAssets.length - 1,
    });
    expect(
      sync.statements.filter((statement) =>
        statement.startsWith("insert into `GameAsset`"),
      ),
    ).toHaveLength(1);
    expect(await listCharacterAssets(database)).toHaveLength(nativeAssets.length);
    expect(
      await database.query.gameAsset.findFirst({
        where: eq(gameAsset.id, original.id),
      }),
    ).toEqual(saved);
  }, 120_000);

  it("allows concurrent local backfills without duplicate rows or overwriting saved designs", async () => {
    const database = await getTestDatabase();
    await Promise.all([seedCharacterAssets(database), seedCharacterAssets(database)]);
    expect(await listCharacterAssets(database)).toHaveLength(nativeAssets.length);
    const steady = await recordQueries(() => seedCharacterAssets(database));
    expect(steady.result).toEqual({
      designs: nativeAssets.length,
      inserted: 0,
      preserved: nativeAssets.length,
    });
    expect(steady.statements).toHaveLength(1);
  }, 120_000);

  it("prepares a fresh local catalog and performs no writes on repeated preparation", async () => {
    const database = await getTestDatabase();
    const first = await prepareDevCharacter({
      databaseUrl: "http://localhost:3002",
      client: database,
    });
    expect(first).toMatchObject({
      status: "ready",
      designs: nativeAssets.length,
      expectedDesigns: nativeAssets.length,
      missing: [],
      invalid: [],
    });
    const repeated = await recordQueries(() =>
      prepareDevCharacter({ databaseUrl: "http://localhost:3002", client: database }),
    );
    expect(repeated.result.status).toBe("ready");
    expect(fetchedManifests).toEqual([]);
    expect(
      repeated.statements.filter((statement) =>
        /^(insert|update|delete) /i.test(statement),
      ),
    ).toHaveLength(0);
  }, 120_000);

  it("reports missing and invalid local designs without replacing saved artwork", async () => {
    const database = await getTestDatabase();
    const before = await recordQueries(() =>
      prepareDevCharacter({
        databaseUrl: "http://localhost:3002",
        readOnly: true,
        client: database,
      }),
    );
    expect(before.result).toMatchObject({ status: "incomplete", designs: 0 });
    expect(before.statements).toHaveLength(1);
    await seedCharacterAssets(database);
    await database
      .update(gameAsset)
      .set({
        characterConfig: null,
        characterManifest: null,
        name: "Unfinished staff body",
      })
      .where(eq(gameAsset.id, "body"));
    const result = await prepareDevCharacter({
      databaseUrl: "http://localhost:3002",
      client: database,
    });
    expect(result).toMatchObject({ status: "incomplete", invalid: ["body"] });
    expect(
      await database.query.gameAsset.findFirst({ where: eq(gameAsset.id, "body") }),
    ).toMatchObject({ name: "Unfinished staff body", characterConfig: null });
  }, 120_000);

  it("stops local preparation before writes when a design ID belongs to other media", async () => {
    const database = await getTestDatabase();
    await database.insert(gameAsset).values({
      id: "body",
      name: "Existing image",
      type: "STATIC",
      image: "https://example.com/body.png",
      url: "https://example.com/body.png",
    });
    const result = await prepareDevCharacter({
      databaseUrl: "http://localhost:3002",
      client: database,
    });
    expect(result.status).toBe("unavailable");
    expect(result.message).toContain("GameAsset ID body belongs to another media type");
    expect(await listCharacterAssets(database)).toHaveLength(0);
  }, 120_000);

  it("propagates non-deadlock seed failures", async () => {
    const database = await getTestDatabase();
    await expect(
      seedCharacterAssets(failStatements(database, gameAsset, 10)),
    ).rejects.toThrow("Statement failed on purpose");
    expect(await listCharacterAssets(database)).toHaveLength(0);
  }, 120_000);

  it("prevents deletion while an item or variant references the design", async () => {
    const database = await getTestDatabase();
    await database
      .insert(gameAsset)
      .values(characterAssets.filter((asset) => asset.id === "katana"));
    await insertItems([{ id: "character-test-item", characterProfile: "katana" }]);
    expect(
      (await deleteUnreferencedCharacterAsset(database, "katana")).rowsAffected,
    ).toBe(0);
    await database
      .update(item)
      .set({ characterProfile: null })
      .where(eq(item.id, "character-test-item"));
    await database.insert(itemVariant).values({
      id: "character-test-variant",
      itemId: "character-test-item",
      name: "Sword variant",
      image: "https://example.com/item.png",
      costType: "MONEY",
      characterProfile: "katana",
    });
    expect(
      (await deleteUnreferencedCharacterAsset(database, "katana")).rowsAffected,
    ).toBe(0);
    await database
      .update(itemVariant)
      .set({ characterProfile: null })
      .where(eq(itemVariant.id, "character-test-variant"));
    expect(
      (await deleteUnreferencedCharacterAsset(database, "katana")).rowsAffected,
    ).toBe(1);
  }, 120_000);

  it("retains active scene snapshots and exposes saved settings to the next load", async () => {
    const database = await getTestDatabase();
    await database
      .insert(gameAsset)
      .values(bundledAssets.filter((asset) => ["body", "katana"].includes(asset.id)));
    await insertUsers([{ userId: "character-editor", role: "CODER" }]);
    const caller = callerForDatabase(gameAssetRouter, "character-editor", database);
    const designs = unpackCharacterDesigns(
      await caller.getCharacterCatalog({ profiles: ["katana"] }),
    );
    expect(fetchedManifests).toEqual([]);
    // Staff clients expand published definitions; the endpoint retains their CDN references.
    const before = buildCharacterCatalog(
      await Promise.all(designs.map((design) => resolveCharacterAsset(design))),
    );
    expect(
      await loadCharacterSceneSources(
        await caller.getCharacterSceneCatalog({ profiles: ["katana"] }),
      ),
    ).toEqual(before);
    const saved = await caller.get({ id: "katana" });
    expect(saved.characterManifest).not.toBeNull();
    expect(saved.characterConfig).toBeNull();
    const resolved = await resolveCharacterAsset(saved);
    const config = structuredClone(resolved.characterConfig!);
    config.replacementSlots = ["shirt"];
    const result = await caller.update({
      id: "katana",
      data: gameAssetValidator.parse({
        ...saved,
        characterConfig: config,
        characterManifest: null,
      }),
    });
    expect(result.success, result.message).toBe(true);
    expect(
      (await database.query.gameAsset.findFirst({ where: eq(gameAsset.id, "katana") }))
        ?.characterManifest,
    ).toBeNull();
    expect(before.designs.katana!.replacementSlots).toEqual([]);
    // The save replaces the cached scene snapshot on every instance.
    expect(
      (
        await loadCharacterSceneSources(
          await caller.getCharacterSceneCatalog({ profiles: ["katana"] }),
        )
      ).designs.katana!.replacementSlots,
    ).toEqual(["shirt"]);
    expect(
      buildCharacterCatalog(
        unpackCharacterDesigns(
          await caller.getCharacterCatalog({ profiles: ["katana"] }),
        ),
      ).designs.katana!.replacementSlots,
    ).toEqual(["shirt"]);
    expect((await caller.delete({ id: "body" })).success).toBe(false);
  }, 120_000);

  it("checks current content revisions and detects direct edits without an invalidation or timestamp change", async () => {
    const database = await getTestDatabase();
    await database
      .insert(gameAsset)
      .values(
        characterAssets.filter((asset) =>
          ["body", "katana", "cloak"].includes(asset.id),
        ),
      );
    const before = await characterSceneCatalog.fetchCharacterSceneSources(database, [
      "body",
      "katana",
      "cloak",
    ]);
    const unchanged = await recordQueries(() =>
      characterSceneCatalog.fetchCharacterSceneSources(database, [
        "body",
        "katana",
        "cloak",
      ]),
    );
    expect(unchanged.statements).toHaveLength(1);
    expect(unchanged.result.catalog).toBe(before.catalog);
    const saved = await database.query.gameAsset.findFirst({
      where: eq(gameAsset.id, "katana"),
    });
    const config = { ...saved!.characterConfig!, replacementSlots: ["shirt" as const] };
    await database
      .update(gameAsset)
      .set({ characterConfig: config })
      .where(eq(gameAsset.id, "katana"));
    const edited = await characterSceneCatalog.fetchCharacterSceneSources(database, [
      "body",
      "katana",
      "cloak",
    ]);
    expect(
      (await loadCharacterSceneSources(edited)).designs.katana!.replacementSlots,
    ).toEqual(["shirt"]);
    expect(
      (await loadCharacterSceneSources(before)).designs.katana!.replacementSlots,
    ).toEqual([]);
    await database.delete(gameAsset).where(eq(gameAsset.id, "cloak"));
    expect(
      (
        await loadCharacterSceneSources(
          await characterSceneCatalog.fetchCharacterSceneSources(database, [
            "body",
            "katana",
            "cloak",
          ]),
        )
      ).designs.cloak,
    ).toBeUndefined();
  }, 120_000);

  it("replaces the scene snapshot after a saved character edit even when its log fails", async () => {
    const database = await getTestDatabase();
    await database
      .insert(gameAsset)
      .values(characterAssets.filter((asset) => asset.id === "katana"));
    await insertUsers([{ userId: "character-editor", role: "CODER" }]);
    const wrote = deferred();
    const observed = aroundStatements(database, gameAsset, async (run) => {
      const result = await run();
      wrote.resolve();
      return result;
    });
    const failing = beforeStatements(observed, actionLog, [
      async () => {
        // Fail logging after the artwork commits, exposing an independently stale cache.
        await wrote.promise;
        throw new Error("Action log unavailable");
      },
    ]);
    const caller = callerForDatabase(gameAssetRouter, "character-editor", failing);
    const before = await caller.getCharacterSceneCatalog({ profiles: ["katana"] });
    const saved = await database.query.gameAsset.findFirst({
      where: eq(gameAsset.id, "katana"),
    });
    const config = { ...saved!.characterConfig!, replacementSlots: ["shirt"] };
    const invalidating = deferred();
    const release = deferred();
    const invalidate = characterSceneCatalog.invalidateCharacterSceneCatalog;
    vi.spyOn(
      characterSceneCatalog,
      "invalidateCharacterSceneCatalog",
    ).mockImplementation(async () => {
      invalidating.resolve();
      await release.promise;
      await invalidate();
    });
    const update = caller
      .update({
        id: "katana",
        data: gameAssetValidator.parse({ ...saved, characterConfig: config }),
      })
      .catch((error: unknown) => error);
    await invalidating.promise;
    expect(await Promise.race([update, setImmediate("pending")])).toBe("pending");
    release.resolve();
    expect(await update).toMatchObject({ message: "Action log unavailable" });
    expect(
      (await loadCharacterSceneSources(before)).designs.katana!.replacementSlots,
    ).toEqual([]);
    expect(
      (
        await loadCharacterSceneSources(
          await caller.getCharacterSceneCatalog({ profiles: ["katana"] }),
        )
      ).designs.katana!.replacementSlots,
    ).toEqual(["shirt"]);
  }, 120_000);

  it.each(["full", "travel"] as const)(
    "rejects imported settings with incomplete %s pixels before saving or logging",
    async (target) => {
      const database = await getTestDatabase();
      await database
        .insert(gameAsset)
        .values(characterAssets.filter((asset) => asset.id === "shirt"));
      await database
        .update(gameAsset)
        .set({ characterConfig: customCharacterConfig("shirt") })
        .where(eq(gameAsset.id, "shirt"));
      await insertUsers([{ userId: "character-editor", role: "CODER" }]);
      const caller = callerForDatabase(gameAssetRouter, "character-editor", database);
      const saved = (await database.query.gameAsset.findFirst({
        where: eq(gameAsset.id, "shirt"),
      }))!;
      const config = structuredClone(saved.characterConfig!);
      const image = new URL("/f/character-imported.png", UPLOADTHING_HOST).href;
      const bytes = await sharp({
        create: { width: 64, height: 64, channels: 4, background: "red" },
      })
        .png()
        .toBuffer();
      let responseBytes = bytes.subarray(0, 100);
      vi.spyOn(ssrf, "validateUrlForSsrf").mockResolvedValue(true);
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const rateLimit = rateLimitResponse(init);
        if (rateLimit) return rateLimit;
        if (String(input) === image) return new Response(new Uint8Array(responseBytes));
        throw new Error(`Unexpected image request: ${String(input)}`);
      });
      const sheet = config.variants["male/gray/blue"]![0]!;
      const replacement = {
        image,
        z: sheet.z,
        layout: {
          cell: 64 as const,
          columns: 1,
          clips: { stand: [[0], [0], [0], [0]], walk: [[0], [0], [0], [0]] },
        },
      };
      if (target === "full") Object.assign(sheet, replacement);
      else sheet.travel = replacement;

      const result = await caller.update({
        id: saved.id,
        data: gameAssetValidator.parse({
          ...saved,
          name: "Incomplete pixels",
          characterConfig: config,
        }),
      });

      expect(result.success, result.message).toBe(false);
      expect(result.message).toBeTruthy();
      expect(
        await database.query.gameAsset.findFirst({ where: eq(gameAsset.id, saved.id) }),
      ).toEqual(saved);
      expect(await database.select().from(actionLog)).toHaveLength(0);

      responseBytes = bytes;
      const accepted = await caller.update({
        id: saved.id,
        data: gameAssetValidator.parse({ ...saved, characterConfig: config }),
      });
      expect(accepted.success, accepted.message).toBe(true);
      expect(
        (
          await database.query.gameAsset.findFirst({
            where: eq(gameAsset.id, saved.id),
          })
        )?.characterConfig,
      ).toEqual(config);
      expect(await database.select().from(actionLog)).toHaveLength(1);
    },
    120_000,
  );

  it("discovers designs in bounded pages and serves only explicitly selected definitions", async () => {
    const database = await getTestDatabase();
    await seedCharacterAssets(database);
    const caller = callerForDatabase(gameAssetRouter, "public-library", database);
    const library = await caller.getCharacterLibrary();
    expect(library.length).toBe(nativeAssets.length);
    expect(library.every((entry) => !("characterConfig" in entry))).toBe(true);
    const { result: firstPage, statements } = await recordQueries(() =>
      caller.getAll({ type: "CHARACTER", limit: 500 }),
    );
    expect(statements).toHaveLength(1);
    expect(
      firstPage.data.assets.every(
        (row) =>
          row.characterConfig === null && row.characterManifest?.format === "model",
      ),
    ).toBe(true);
    expect(firstPage.data.assets).toHaveLength(64);
    expect(firstPage.nextCursor).toBe(1);
    const [secondPage, referencePage] = await Promise.all([
      caller.getAll({ type: "CHARACTER", limit: 500, cursor: 1 }),
      caller.getAll({ type: "CHARACTER", limit: 64, cursor: 1 }),
    ]);
    expect(secondPage.data.assets.map((row) => row.id)).toEqual(
      referencePage.data.assets.map((row) => row.id),
    );
    const initialSources = await recordQueries(() =>
      caller.getCharacterLibrary({ profiles: [...CHARACTER_CORE_PROFILES] }),
    );
    expect(initialSources.statements).toHaveLength(1);
    expect(initialSources.result.map((entry) => entry.id).sort()).toEqual(
      [...CHARACTER_CORE_PROFILES].sort(),
    );
    expect(
      initialSources.result.every(
        (entry) => entry.characterManifest?.format === "model",
      ),
    ).toBe(true);
    const discovery = unpackCharacterDesigns(
      await caller.getCharacterCatalog({ profiles: ["katana"] }),
    );
    expect(discovery.map((row) => row.id)).toEqual(["katana"]);
    await expect(
      caller.getCharacterCatalog({
        profiles: Array.from({ length: 33 }, () => "katana"),
      }),
    ).rejects.toThrow();
  }, 120_000);
});
