import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { eq } from "drizzle-orm";
import { json, mysqlTable, varchar } from "drizzle-orm/mysql-core";
import sharp from "sharp";
import { actionLog, gameAsset, item, itemVariant, userData } from "@/drizzle/schema";
import { characterSelectionError } from "@/libs/characterSprites/appearance";
import {
  buildCharacterCatalog,
  spriteLayerSheets,
} from "@/libs/characterSprites/catalog";
import { CHARACTER_CORE_PROFILES } from "@/libs/characterSprites/library";
import {
  loadCharacterSceneSources,
  resolveCharacterAsset,
} from "@/libs/characterSprites/manifest";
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
import { characterSeedAssets } from "../../drizzle/data/characterSprites/seed";
import { seedCharacterAssets } from "../../drizzle/seeds/characterSprites";
import { prepareDevCharacter } from "../../scripts/dev-characters";
import { characterAssets } from "../setup/characterSprites";
import { customCharacterConfig } from "../setup/customCharacters";
import { deferred } from "../setup/deferred";
import { insertItems, insertUsers } from "../setup/factories";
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

const bundledAssets = characterSeedAssets();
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
    expect(await seedCharacterAssets(database)).toEqual({
      designs: bundledAssets.length,
      inserted: bundledAssets.length,
      preserved: 0,
    });
    const first = (await database.query.gameAsset.findFirst({
      where: eq(gameAsset.id, "katana"),
    }))!;
    expect(first.characterConfig).toBeNull();
    expect(first.characterManifest).toEqual(
      bundledAssets.find((asset) => asset.id === "katana")!.characterManifest,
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
    const gem = bundledAssets.find((asset) => asset.id === "gem")!;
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
      designs: bundledAssets.length,
      inserted: 0,
      preserved: bundledAssets.length,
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
      designs: characterAssets.length,
      inserted: 1,
      preserved: characterAssets.length - 1,
    });
    expect(
      sync.statements.filter((statement) =>
        statement.startsWith("insert into `GameAsset`"),
      ),
    ).toHaveLength(1);
    expect(await listCharacterAssets(database)).toHaveLength(characterAssets.length);
    expect(
      await database.query.gameAsset.findFirst({
        where: eq(gameAsset.id, original.id),
      }),
    ).toEqual(saved);
  }, 120_000);

  it("allows concurrent local backfills without duplicate rows or overwriting saved designs", async () => {
    const database = await getTestDatabase();
    await Promise.all([seedCharacterAssets(database), seedCharacterAssets(database)]);
    expect(await listCharacterAssets(database)).toHaveLength(characterAssets.length);
    const steady = await recordQueries(() => seedCharacterAssets(database));
    expect(steady.result).toEqual({
      designs: characterAssets.length,
      inserted: 0,
      preserved: characterAssets.length,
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
      designs: characterAssets.length,
      expectedDesigns: characterAssets.length,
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
    const before = buildCharacterCatalog(
      unpackCharacterDesigns(
        await caller.getCharacterCatalog({ profiles: ["katana"] }),
      ),
    );
    expect(
      await loadCharacterSceneSources(
        await caller.getCharacterSceneCatalog({ profiles: ["katana"] }),
      ),
    ).toEqual(before);
    const saved = await caller.get({ id: "katana" });
    expect(saved.characterManifest).not.toBeNull();
    const config = structuredClone(saved!.characterConfig!);
    config.replacementSlots = ["shirt"];
    const result = await caller.update({
      id: "katana",
      data: gameAssetValidator.parse({ ...saved, characterConfig: config }),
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
    expect(library.length).toBe(characterAssets.length);
    expect(library.every((entry) => !("characterConfig" in entry))).toBe(true);
    const firstPage = await caller.getAll({ type: "CHARACTER", limit: 500 });
    expect(firstPage.data.assets).toHaveLength(64);
    expect(firstPage.nextCursor).toBe(1);
    const [secondPage, referencePage] = await Promise.all([
      caller.getAll({ type: "CHARACTER", limit: 500, cursor: 1 }),
      caller.getAll({ type: "CHARACTER", limit: 64, cursor: 1 }),
    ]);
    expect(secondPage.data.assets.map((row) => row.id)).toEqual(
      referencePage.data.assets.map((row) => row.id),
    );
    const initialSources = await recordQueries(() => caller.getCharacterSceneCatalog());
    expect(initialSources.statements).toHaveLength(1);
    expect(Object.keys(initialSources.result.catalog.entries)).toHaveLength(0);
    expect(initialSources.result.manifests.map((entry) => entry.id).sort()).toEqual(
      [...CHARACTER_CORE_PROFILES].sort(),
    );
    const initial = await loadCharacterSceneSources(initialSources.result);
    expect(Object.keys(initial.designs).sort()).toEqual(
      [...CHARACTER_CORE_PROFILES].sort(),
    );
    const selected = await loadCharacterSceneSources(
      await caller.getCharacterSceneCatalog({ profiles: ["katana"] }),
    );
    expect(Object.keys(selected.designs)).toEqual(["katana"]);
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
