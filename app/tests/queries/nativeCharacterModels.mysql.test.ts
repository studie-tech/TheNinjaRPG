import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { eq, inArray } from "drizzle-orm";
import {
  actionLog,
  contentProposal,
  contentProposalBasis,
  contentProposalChange,
  contentProposalMedia,
  gameAsset,
  item,
  itemVariant,
  userCosmeticSlot,
  userData,
} from "@/drizzle/schema";
import { selectCharacterLibrary } from "@/queries/asset";
import { gameAssetRouter } from "@/server/api/routers/asset";
import { contentReviewRouter } from "@/server/api/routers/contentReview";
import { invalidateCharacterSceneCatalog } from "@/server/utils/caches/characterSceneCatalog";
import {
  type CharacterManifestReference,
  characterManifestReferenceValidator,
} from "@/validators/characterManifest";
import { customCharacterConfig } from "../setup/customCharacters";
import { insertUsers } from "../setup/factories";
import { nativeCharacterModel } from "../setup/nativeCharacterModel";
import { rateLimitResponse } from "../setup/rateLimit";
import { beforeStatements } from "../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
  runRawSql,
} from "../setup/testDatabase";
import modelPublicationFixtures from "./fixtures/nativeCharacterEquipmentPublication.json";

const modelPublications = modelPublicationFixtures.map((row) => ({
  ...row,
  previous: characterManifestReferenceValidator.parse(row.previous),
  next: characterManifestReferenceValidator.parse(row.next),
}));

const staff = "native-asset-staff",
  originalFetch = globalThis.fetch;
const source = nativeCharacterModel();
source.presentation!.poster = "https://uploadthing.b-cdn.net/f/native-poster";
const posterless = gzipSync(JSON.stringify(nativeCharacterModel()));
const saved = gzipSync(JSON.stringify(source)),
  revised = gzipSync(
    JSON.stringify({
      ...source,
      metadata: { ...source.metadata, defaultColor: "blue" },
    }),
  );
const reference = (bytes: Buffer, key: string) => ({
  format: "model" as const,
  category: "equipment" as const,
  url: `https://uploadthing.b-cdn.net/f/${key}`,
  sha256: createHash("sha256").update(bytes).digest("hex"),
  bytes: bytes.length,
});
const asset = {
  id: "shirt",
  name: "Shirt",
  type: "CHARACTER" as const,
  image: source.presentation!.poster,
  frames: 1,
  speed: 1,
  licenseDetails: "",
  url: "",
  onInitialBattleField: false,
  characterConfig: null,
  characterManifest: reference(saved, "native-saved"),
};
describeWithDatabase("native character model persistence", () => {
  beforeEach(async () => {
    await resetTables(
      actionLog,
      gameAsset,
      userData,
      contentProposal,
      contentProposalBasis,
      contentProposalChange,
      contentProposalMedia,
    );
    await invalidateCharacterSceneCatalog();
    await insertUsers([
      { userId: staff, role: "CONTENT-ADMIN" },
      { userId: "native-player", role: "USER" },
    ]);
    await (await getTestDatabase()).insert(gameAsset).values(asset);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const limited = rateLimitResponse(init);
      if (limited) return limited;
      if (String(input) === "https://uploadthing.b-cdn.net/f/native-posterless")
        return new Response(posterless);
      if (String(input) === asset.characterManifest.url) return new Response(saved);
      if (String(input) === "https://uploadthing.b-cdn.net/f/native-revised")
        return new Response(revised);
      return originalFetch(input, init);
    });
  });
  afterEach(() => vi.restoreAllMocks());
  it("saves verified native definitions with no inline sheet data and exposes them through the shared directory", async () => {
    const db = await getTestDatabase(),
      caller = callerForDatabase(gameAssetRouter, staff, db),
      next = reference(revised, "native-revised");
    expect((await caller.get({ id: "shirt" })).characterConfig).toBeNull();
    const result = await caller.update({
      id: "shirt",
      expectedManifestSha256: asset.characterManifest.sha256,
      data: { ...asset, characterConfig: undefined, characterManifest: next },
    });
    expect(result.success, result.message).toBe(true);
    const row = await db.query.gameAsset.findFirst({
      where: eq(gameAsset.id, "shirt"),
    });
    expect(row?.characterConfig).toBeNull();
    expect(row?.characterManifest).toEqual(next);
    expect(row?.image).toBe(source.presentation!.poster);
    expect((await selectCharacterLibrary(db))[0]?.characterManifest).toEqual(next);
  });
  it("keeps the catalog image on a direct save without a verified poster", async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(gameAssetRouter, staff, db);
    const input = {
      id: asset.id,
      expectedManifestSha256: asset.characterManifest.sha256,
      data: {
        ...asset,
        image: "https://example.com/forged",
        characterManifest: reference(posterless, "native-posterless"),
      },
      modelReview: { restoreImage: "https://example.com/forged" },
    };
    const result = await caller.update(input);
    expect(result.success, result.message).toBe(true);
    expect((await caller.get({ id: asset.id })).image).toBe(asset.image);
  });
  it.each(["revert", "edit", "race", "rollback"] as const)(
    "guards the independent catalog image of a posterless model during %s",
    async (scenario) => {
      const db = await getTestDatabase();
      const original = {
        image: "https://uploadthing.b-cdn.net/f/catalog-image",
        characterManifest: reference(posterless, "native-posterless"),
      };
      await db.update(gameAsset).set(original).where(eq(gameAsset.id, asset.id));
      const read = () =>
        db.query.gameAsset.findFirst({ where: eq(gameAsset.id, asset.id) });
      const review = callerForDatabase(contentReviewRouter, staff, db);
      const submitted = await review.create({
        entityType: "GAME_ASSET",
        entityId: asset.id,
        category: "GRAMMAR",
        title: "Replace the shirt model",
        rationale: "Use the fitted shirt design.",
        data: { characterManifest: asset.characterManifest },
      });
      expect(submitted.success, submitted.message).toBe(true);
      const { id } = (await db.query.contentProposal.findFirst())!;
      if (scenario === "rollback") {
        const failed = beforeStatements(db, contentProposalChange, [
          () => {
            throw new Error("Cannot record approval");
          },
        ]);
        await expect(
          callerForDatabase(contentReviewRouter, staff, failed).approve({ id }),
        ).rejects.toThrow("Cannot record approval");
        expect((await db.query.contentProposal.findFirst())?.status).toBe("PENDING");
      } else {
        const approval = await review.approve({ id });
        expect(approval.success, approval.message).toBe(true);
        expect(await read()).toMatchObject({
          image: asset.image,
          characterManifest: asset.characterManifest,
        });
        if (scenario === "edit" || scenario === "race") {
          const image = asset.image.replace("poster", "Poster");
          const edit = () =>
            db.update(gameAsset).set({ image }).where(eq(gameAsset.id, asset.id));
          if (scenario === "edit") await edit();
          const client =
            scenario === "race" ? beforeStatements(db, gameAsset, [edit]) : db;
          const result = await callerForDatabase(
            contentReviewRouter,
            staff,
            client,
          ).revert({ id });
          expect(result.success).toBe(false);
          expect(await read()).toMatchObject({
            image,
            characterManifest: asset.characterManifest,
          });
          return;
        }
        const revert = await review.revert({ id });
        expect(revert.success, revert.message).toBe(true);
      }
      expect(await read()).toMatchObject(original);
    },
  );
  it.each(["before", "during"] as const)(
    "rejects a stale rename when a different model is published %s validation",
    async (timing) => {
      const db = await getTestDatabase(),
        next = reference(revised, "native-revised");
      const publish = () =>
        db
          .update(gameAsset)
          .set({ characterManifest: next })
          .where(eq(gameAsset.id, asset.id));
      if (timing === "before") await publish();
      const client =
        timing === "before" ? db : beforeStatements(db, gameAsset, [publish]);
      const caller = callerForDatabase(gameAssetRouter, staff, client);
      const result = await caller.update({
        id: asset.id,
        expectedManifestSha256: asset.characterManifest.sha256,
        data: { ...asset, name: "Renamed shirt" },
      });
      expect(result.success).toBe(false);
      expect(result.message).toContain("Reload");
      expect(await caller.get({ id: asset.id })).toMatchObject({
        name: asset.name,
        characterManifest: next,
      });
      expect(await db.query.actionLog.findFirst()).toBeUndefined();
    },
  );
  it.each(["before", "during"] as const)(
    "rejects a sheet edit when a model is saved %s validation",
    async (timing) => {
      const db = await getTestDatabase();
      const characterConfig = customCharacterConfig("shirt");
      if (timing === "during")
        await db
          .update(gameAsset)
          .set({ characterConfig, characterManifest: null })
          .where(eq(gameAsset.id, asset.id));
      const client =
        timing === "before"
          ? db
          : beforeStatements(db, gameAsset, [
              () =>
                db
                  .update(gameAsset)
                  .set({
                    characterConfig: null,
                    characterManifest: asset.characterManifest,
                  })
                  .where(eq(gameAsset.id, asset.id)),
            ]);
      const caller = callerForDatabase(gameAssetRouter, staff, client);
      const result = await caller.update({
        id: asset.id,
        data: { ...asset, characterConfig, characterManifest: null },
      });
      expect(result.success).toBe(false);
      expect(result.message).toContain(
        timing === "before" ? "native character model" : "Reload",
      );
      expect((await caller.get({ id: asset.id })).characterManifest).toEqual(
        asset.characterManifest,
      );
      expect(await db.query.actionLog.findFirst()).toBeUndefined();
    },
  );
  it("rejects a mismatched native digest before changing the saved design", async () => {
    const db = await getTestDatabase(),
      caller = callerForDatabase(gameAssetRouter, staff, db);
    const result = await caller.update({
      id: "shirt",
      expectedManifestSha256: asset.characterManifest.sha256,
      data: {
        ...asset,
        characterManifest: {
          ...reference(revised, "native-revised"),
          sha256: "f".repeat(64),
        },
      },
    });
    expect(result.success).toBe(false);
    expect((await caller.get({ id: "shirt" })).characterManifest).toEqual(
      asset.characterManifest,
    );
  });
  it("rejects a definition whose surface controls do not match its saved geometry", async () => {
    const db = await getTestDatabase(),
      caller = callerForDatabase(gameAssetRouter, staff, db);
    const model = structuredClone(source);
    model.presentation!.surfaces.male = { materials: ["gem"], regions: [] };
    const packed = gzipSync(JSON.stringify(model)),
      manifest = reference(packed, "native-forged");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const limited = rateLimitResponse(init);
      if (limited) return limited;
      if (String(input) === manifest.url) return new Response(packed);
      if (String(input) === asset.characterManifest.url) return new Response(saved);
      return originalFetch(input, init);
    });
    const result = await caller.update({
      id: "shirt",
      expectedManifestSha256: asset.characterManifest.sha256,
      data: { ...asset, characterManifest: manifest },
    });
    expect(result.success).toBe(false);
    expect(result.message).toContain("surface controls");
    expect((await caller.get({ id: "shirt" })).characterManifest).toEqual(
      asset.characterManifest,
    );
  });
  it("keeps model preparation behind content permissions and binds definitions to their asset identity", async () => {
    const db = await getTestDatabase(),
      player = callerForDatabase(gameAssetRouter, "native-player", db),
      caller = callerForDatabase(gameAssetRouter, staff, db);
    expect(
      (await player.prepareCharacterModel({ id: "shirt", model: source })).success,
    ).toBe(false);
    expect(
      (
        await caller.prepareCharacterModel({
          id: "shirt",
          model: { ...source, profile: "another" },
        })
      ).success,
    ).toBe(false);
  });
});

/** Exercise the complete catalog statement against real JSON columns and repeat/concurrency guards. */
describeWithDatabase("native character catalog migration", () => {
  beforeEach(async () => {
    await resetTables(gameAsset, item, itemVariant, userCosmeticSlot, userData);
    await invalidateCharacterSceneCatalog();
  });
  it("preserves edited sheets and inline designs even when their digest matches", async () => {
    const db = await getTestDatabase();
    const { migration, designs } = await readNativeMigration();
    const changed = designs.slice(0, 6).map(({ id, previous }, i) => ({
      ...asset,
      id: i === 2 ? id.toUpperCase() : id,
      type: i === 1 ? ("STATIC" as const) : ("CHARACTER" as const),
      characterConfig: i === 3 ? customCharacterConfig("shirt") : null,
      characterManifest: {
        ...previous,
        sha256: i === 0 ? "f".repeat(64) : previous.sha256,
        url: i === 4 ? previous.url.replace("/Hz", "/hz") : previous.url,
        bytes: i === 5 ? previous.bytes + 1 : previous.bytes,
      },
    }));
    await db.insert(gameAsset).values(changed);
    const select = () =>
      db.query.gameAsset.findMany({
        where: inArray(
          gameAsset.id,
          changed.map((entry) => entry.id),
        ),
        orderBy: gameAsset.id,
      });
    const before = await select();
    expect(before).toHaveLength(changed.length);
    await runRawSql(migration);
    expect(await select()).toEqual(before);
  });

  it("converts matching designs and preserves independent posters, links and credits", async () => {
    const db = await getTestDatabase();
    const { migration, designs } = await readNativeMigration();
    expect(designs).toHaveLength(220);
    expect(new Set(designs.map((row) => row.id)).size).toBe(designs.length);
    const sourceRows = designs.map(({ id, previous, sourceImage }, index) => ({
      ...asset,
      id,
      name: `Saved ${id}`,
      hidden: true,
      url: "https://example.com/staff",
      licenseDetails: "Staff credit",
      image: index === 0 ? "" : (sourceImage ?? asset.image),
      characterManifest: previous,
    }));
    const customPoster = sourceRows.find((row) => row.image.includes("/Hz"));
    if (!customPoster) throw new Error("Missing published poster");
    customPoster.image = customPoster.image.replace("/Hz", "/hz");
    for (let start = 0; start < sourceRows.length; start += 100)
      await db.insert(gameAsset).values(sourceRows.slice(start, start + 100));
    // A sheet outside the native catalog must stay available in its original format.
    const sheetId = "accessory-22b8bbae47";
    await db.insert(gameAsset).values({
      ...asset,
      id: sheetId,
      characterManifest: {
        ...asset.characterManifest,
        format: undefined,
        sha256: "af5135cfa9421f024fa2861ffba67ea9a3db112d6a4fe6d3185f7644c3e5dc4b",
      },
    });
    const sheet = await db.query.gameAsset.findFirst({
      where: eq(gameAsset.id, sheetId),
    });
    expect(sheet).toBeDefined();
    const animationTable = /JSON_TABLE\(\s*'(\[[\s\S]*?\])', '\$\[\*\]'/.exec(
      migration,
    )?.[1];
    if (!animationTable) throw new Error("Media migration requires its source table");
    const [animationId, frames, sourceImage, targetImage] = JSON.parse(
      animationTable,
    )[0] as [string, number, string, string];
    await db.insert(gameAsset).values({
      ...asset,
      id: animationId,
      type: "ANIMATION",
      image: sourceImage,
      frames,
      characterManifest: null,
    });
    await runRawSql(migration);
    const actual = await db.query.gameAsset.findMany(),
      byId = new Map(actual.map((row) => [row.id, row]));
    expect(byId.get(sheetId)).toEqual(sheet);
    expect(await selectCharacterLibrary(db, [sheetId])).toEqual([
      expect.objectContaining({ id: sheetId, characterManifest: null }),
    ]);
    for (const [index, { id, next, sourceImage, poster }] of designs.entries()) {
      const row = byId.get(id);
      const savedDesign = sourceRows[index]!;
      expect(row?.name).toBe(`Saved ${id}`);
      expect(row?.hidden).toBe(true);
      expect(row?.url).toBe(savedDesign.url);
      expect(row?.licenseDetails).toBe(savedDesign.licenseDetails);
      expect(row?.characterManifest).toEqual(
        modelPublications.find((publication) => publication.id === id)?.next ?? next,
      );
      expect(row?.characterConfig).toBeNull();
      expect(row?.image).toBe(
        !savedDesign.image || savedDesign.image === sourceImage
          ? poster
          : savedDesign.image,
      );
    }
    expect(byId.get(animationId)?.image).toBe(targetImage);
    const dummy = byId.get("training-dummy");
    expect(dummy?.hidden).toBe(true);
    expect(dummy?.characterConfig).toBeNull();
    expect(dummy?.characterManifest).toMatchObject({
      format: "model",
      category: "body",
    });
    for (const [id, name] of [
      ["elemental-staff", "Elemental staff"],
      ["great-katana", "Great katana"],
      ["neck-wrap", "Neck wrap"],
      ["back-polearm", "Back-mounted polearm"],
      ["wind-mantle", "Spiral mantle"],
      ["wind-robe", "Spiral robe"],
      ["ceremonial-wrap", "Ceremonial wrap"],
      ["crimson-aura", "Crimson aura"],
      ["court-coat", "Court coat"],
      ["jewel-staff", "Jewelled staff"],
      ["tactical-cuirass", "Tactical armour"],
      ["tide-robe", "Tide robe"],
      ["scribe-kit", "Scribe Kit"],
      ["tide-trident", "Tide trident"],
      ["bell-hammer", "Bell Hammer"],
      ["resonance-fork", "Resonance Fork"],
      ["reed-coat", "Reed coat"],
      ["bamboo-flute", "Bamboo flute"],
      ["hip-gourd", "Hip gourd"],
      ["cinder-mail", "Cinder armour"],
      ["cinder-sabre", "Cinder sabre"],
      ["ember-raiment", "Ember mantle"],
      ["ember-cleaver", "Ember cleaver"],
      ["guard-cowl", "Guard cowl"],
      ["round-spectacles", "Round spectacles"],
      ["student-wrap-top", "Wrap training top"],
      ["training-wrap-trousers", "Wrapped training trousers"],
      ["open-toe-training-sandals", "Open-toe training sandals"],
      ["field-wrap-top", "Field wrap tunic"],
      ["field-wrap-trousers", "Field trousers"],
      ["field-sash-pouch", "Field sash and pouch"],
      ["fingerless-gloves", "Fingerless gloves"],
      ["hip-sheathed-knife", "Hip-sheathed knife"],
      ["river-wrap-tunic", "River wrap tunic"],
      ["river-wrap-trousers", "River trousers"],
      ["ragged-wrap-tunic", "Ragged wrap tunic"],
      ["marsh-wrap-tunic", "Patterned wrap tunic"],
      ["marsh-wrap-trousers", "Patterned wrap trousers"],
      ["crewneck-shirt", "Crewneck shirt"],
      ["cloth-wrist-wraps", "Cloth wrist wraps"],
      ["smooth-face-mask", "Smooth face mask"],
      ["segmented-field-vest", "Segmented field vest"],
      ["field-armguards", "Field armguards"],
      ["leaf-spear", "Leaf spear"],
      ["field-shoulder-guards", "Field shoulder guards"],
      ["brawler-wrap-tunic", "Brawler wrap"],
      ["flame-fists", "Hand flames"],
      ["notched-field-blade", "Notched field blade"],
      ["split-field-coat", "Split field coat"],
      ["edged-field-coat", "Edged field coat"],
      ["loose-field-trousers", "Loose field trousers"],
      ["long-field-scarf", "Long scarf tails"],
      ["close-segmented-armour", "Segmented armour"],
      ["lapped-hip-guards", "Lapped hip guards"],
      ["spiral-scout-wrap", "Spiral wrap tunic"],
      ["long-sleeved-field-wrap", "Long-sleeved field wrap"],
      ["long-sleeved-field-coat", "Long-sleeved field coat"],
      ["left-lapped-pauldron", "Left lapped pauldron"],
      ["low-neck-wrap", "Low neck wrap"],
      ["studded-war-club", "Studded war club"],
      ["bound-shin-guards", "Wrapped shin guards"],
      ["wrapped-forearm-plates", "Wrapped forearm plates"],
      ["plain-travel-cloak", "Plain travel cloak"],
      ["panelled-field-trousers", "Panelled field trousers"],
      ["sleeved-segmented-cuirass", "Sleeved segmented cuirass"],
      ["padded-forearm-plates", "Padded forearm plates"],
      ["draped-field-tabard", "Draped field tabard"],
      ["streamered-leaf-spear", "Streamered leaf spear"],
      ["frost-crescent-cleaver", "Frost crescent cleaver"],
      ["frayed-shoulder-mantle", "Frayed shoulder mantle"],
      ["ridged-guard-visor", "Ridged guard visor"],
      ["lapped-guard-cuirass", "Lapped guard cuirass"],
      ["rounded-knee-greaves", "Rounded knee greaves"],
      ["ragged-guard-sash", "Ragged guard sash"],
      ["gem-rim-roundshield", "Gem-rim round shield"],
      ["scaled-serpent-cuirass", "Scaled serpent cuirass"],
      ["paired-serpent-pauldrons", "Serpent crest pauldrons"],
      ["scaled-serpent-tassets", "Scaled serpent tassets"],
      ["ragged-serpent-cloak", "Ragged serpent cloak"],
      ["serpent-broadsword", "Serpent broadsword"],
      ["riveted-roundshield", "Riveted round shield"],
      ["patrol-leaf-spear", "Patrol leaf spear"],
      ["water-wrap-tunic", "Water wrap tunic"],
      ["tidebound-travel-coat", "Tidebound travel coat"],
      ["oathkeeper-lantern-kit", "Lantern and knife"],
      ["wayfinder-compass-spike-kit", "Compass and waymark spike"],
      ["crossed-training-tunic", "Crossed training tunic"],
      ["loose-training-trousers", "Loose training trousers"],
      ["open-travel-kimono", "Open-front travel wrap"],
      ["single-hand-flames", "Single-hand flames"],
      ["radiant-wheel", "Radiant wheel"],
      ["ceremonial-lantern", "Ceremonial lantern"],
      ["field-archer-bow", "Field archer bow"],
      ["archer-quiver", "Archer quiver"],
      ["seal-card-fan", "Paper seal fan"],
      ["crystal-guardian-armor", "Crystal guardian armour"],
      ["caged-crystal-staff", "Caged crystal staff"],
      ["inspection-canister", "Inspection canister"],
      ["foundry-crucible", "Foundry crucible"],
      ["ampoule-toolcase", "Twin ampoule toolcase"],
      ["industrial-tank-pack", "Industrial twin tank pack"],
      ["leather-work-apron", "Leather work apron"],
    ] as const)
      expect(byId.get(id)).toMatchObject({
        name,
        hidden: false,
        characterConfig: null,
        characterManifest: { format: "model", category: "equipment" },
      });
    for (const [id, category, hidden] of [
      ["flame-aura", "equipment", false],
      ["glowing-eyes", "accessory", false],
      ["shadow-body", "body", true],
      ["shadow-head", "head", true],
      ["pact-horns", "headgear", false],
      ["plated-headband", "headgear", false],
      ["hair-flowing", "hair", false],
      ["hair-windswept", "hair", false],
      ["hair-low-spikes", "hair", false],
      ["river-braid", "hair", false],
      ["hair-low-knot", "hair", false],
      ["court-tricorn", "headgear", false],
      ["conical-travel-hat", "headgear", false],
      ["rounded-hood", "headgear", false],
      ["jester-cap", "headgear", false],
      ["crystal-visage", "head", false],
      ["skeletal-visage", "head", false],
      ["scaled-serpent-hood", "headgear", false],
      ["scaled-guard-hood", "headgear", false],
      ["tide-aureole", "headgear", false],
      ["tide-beard", "beard", false],
      ["cinder-cowl", "headgear", false],
      ["ember-body", "body", true],
      ["magma-body", "body", true],
      ["guard-body", "body", true],
      ["guard-head", "head", true],
      ["probe-dummy", "body", true],
      ["blacksteel-medic", "body", true],
      ["unkei-no-kami", "body", true],
      ["thornelure", "body", true],
      ["duneguard-spears", "equipment", true],
      ["eclipse-mace", "equipment", true],
      ["iron-resonator", "body", true],
      ["scarlet-web-parasol", "equipment", true],
      ["sunbird-flames", "equipment", true],
      ["sunfire-greatblade", "equipment", true],
      ["drowned-gatekeeper", "body", true],
      ["tide-anchor", "equipment", true],
      ["shuten-doji", "body", true],
      ["crimson-sake-cup", "equipment", true],
      ["garden-sentinel", "body", true],
      ["sentinel-leaves", "equipment", true],
      ["sand-golem", "body", true],
      ["enrai-no-oni", "body", true],
      ["shigekai", "body", true],
      ["demon-of-tsuki", "body", true],
      ["titanic-destruction", "body", true],
      ["inferno-edge", "equipment", true],
      ["kinmokuzai", "body", true],
      ["terriator-siege-mode", "body", true],
      ["rock-golem", "body", true],
      ["ava-unmelting-terror", "body", true],
      ["ava-jolly-terror", "body", true],
      ["terriator-god-mode", "body", true],
      ["somen-shoko", "body", true],
      ["yasei-no-seirei", "body", true],
      ["blackgate-reaver", "body", true],
      ["tsukihana", "body", true],
      ["shimo-no-seirei", "body", true],
      ["starfall-scepter", "equipment", true],
      ["tetsuboku-no-mamori", "body", true],
      ["seichin-no-mamori", "body", true],
      ["kori-no-seirei", "body", true],
      ["frost-chime", "equipment", true],
      ["sabaku-no-yurei", "body", true],
      ["sayo", "body", true],
      ["ethereal-spirit", "body", true],
      ["spirit-wisps", "equipment", true],
      ["the-silence", "body", true],
      ["glasshade", "body", true],
      ["jelly-chakra-beast", "body", true],
      ["ashen-wisp", "body", true],
      ["thalmyr", "body", true],
      ["veylan", "body", true],
      ["blazdrift", "body", true],
      ["spintret", "body", true],
      ["warped-taka", "body", true],
      ["vinny-drumstick", "body", true],
      ["jellyfish", "body", true],
      ["undyne", "body", true],
      ["brassel", "body", true],
      ["byakuho", "body", true],
      ["nyxara", "body", true],
      ["aery", "body", true],
      ["azir", "body", true],
      ["kaeruun", "body", true],
      ["pyrrakai", "body", true],
      ["varkesh", "body", true],
      ["baby-diamond", "body", true],
      ["baby-emerald", "body", true],
      ["toto-baby-dragon", "body", true],
      ["monster-of-the-moon", "body", true],
      ["cinderclaw-prowler", "body", true],
      ["red-fox", "body", true],
      ["mutated-spider", "body", true],
      ["jurogumo", "body", true],
      ["sandstalker", "body", true],
      ["ember-fox", "body", true],
      ["red-deer", "body", true],
      ["sin-of-envy-prime", "body", true],
      ["tundra-reindeer", "body", true],
      ["sad-puppy", "body", true],
      ["mega-triceranuggy", "body", true],
      ["bristleback-boar", "body", true],
      ["ice-bear", "body", true],
      ["dune-camel", "body", true],
      ["kugatsunagi", "body", true],
      ["shaper", "body", true],
      ["shaper-staff", "equipment", true],
      ["sotek-staff", "equipment", true],
      ["glimmermoth", "body", true],
      ["moonprowler", "body", true],
      ["triceranuggy", "body", true],
      ["rust-ferret", "body", true],
      ["owlcat", "body", true],
      ["moss-wolf", "body", true],
      ["larry", "body", true],
      ["cryverin", "body", true],
      ["uramaru", "body", true],
      ["ancient-wood-golem", "body", true],
      ["shrine-guardian", "body", true],
      ["sandling", "body", true],
      ["isonade", "body", true],
      ["mommy-shark", "body", true],
      ["poison-salamander", "body", true],
      ["komodo-dragon", "body", true],
      ["reptile-king", "body", true],
      ["white-christmas-tree", "body", true],
      ["cindermaw-hound", "body", true],
      ["hellfire-hound", "body", true],
      ["nuee", "body", true],
      ["iron-aberration", "body", true],
      ["white-wolf", "body", true],
      ["chakra-rift", "body", true],
      ["feathered-enforcer", "body", true],
      ["gobblefather", "body", true],
      ["sunlit-corn", "equipment", true],
      ["don-giblet", "body", true],
      ["gilded-ledger", "equipment", true],
      ["feathered-accountant", "body", true],
      ["counting-kit", "equipment", true],
      ["corn-collector", "body", true],
      ["harvest-cob", "equipment", true],
      ["baby-wocky", "body", true],
      ["hoard-mimic", "body", true],
      ["lord-pengu", "body", true],
      ["shaman-knight", "body", true],
      ["tony-drumstick", "body", true],
      ["crisp-drumstick", "equipment", true],
      ["mr-waddles", "body", true],
      ["kappa-creature", "body", true],
      ["luzzel", "body", true],
      ["meadow-rabbit", "body", true],
      ["goodius-boyicus", "body", true],
      ["titanboa", "body", true],
      ["golden-tortoise", "body", true],
      ["wild-boar", "body", true],
      ["core-horror", "body", true],
      ["badgertle", "body", true],
      ["diamond-dragon", "body", true],
      ["subaku-demon", "body", true],
      ["amaterasu-totem", "body", true],
      ["core-canister", "body", true],
      ["daikokuten-totem", "body", true],
      ["tsukuyomi-totem", "body", true],
      ["watatsumi-totem", "body", true],
      ["underworld-gate", "body", true],
      ["candelabra-wraith", "body", true],
      ["kajioka", "body", true],
      ["fujin-totem", "body", true],
      ["okami-totem", "body", true],
      ["seal-charge", "body", true],
      ["ember-crown", "headgear", false],
      ["watch-coif", "headgear", false],
    ] as const)
      expect(byId.get(id)).toMatchObject({
        hidden,
        characterConfig: null,
        characterManifest: { format: "model", category },
      });
    await runRawSql(migration);
    expect(await db.query.gameAsset.findMany()).toEqual(actual);
  });

  it("preserves staff edits to existing authored designs", async () => {
    const db = await getTestDatabase(),
      migration = await readFile(
        new URL(
          "../../drizzle/migrations/0235_heavy_supreme_intelligence.sql",
          import.meta.url,
        ),
        "utf8",
      );
    await db.insert(gameAsset).values([
      { ...asset, id: "training-dummy", name: "Custom dummy" },
      { ...asset, id: "probe-dummy", name: "Custom target figure" },
      { ...asset, id: "blacksteel-medic", name: "Custom blacksteel-medic" },
      { ...asset, id: "unkei-no-kami", name: "Custom unkei-no-kami" },
      { ...asset, id: "thornelure", name: "Custom thornelure" },
      { ...asset, id: "duneguard-spears", name: "Custom duneguard-spears" },
      { ...asset, id: "eclipse-mace", name: "Custom eclipse-mace" },
      { ...asset, id: "iron-resonator", name: "Custom iron-resonator" },
      { ...asset, id: "scarlet-web-parasol", name: "Custom scarlet-web-parasol" },
      { ...asset, id: "sunbird-flames", name: "Custom sunbird-flames" },
      { ...asset, id: "sunfire-greatblade", name: "Custom sunfire-greatblade" },
      { ...asset, id: "drowned-gatekeeper", name: "Custom drowned-gatekeeper" },
      { ...asset, id: "tide-anchor", name: "Custom tide-anchor" },
      { ...asset, id: "shuten-doji", name: "Custom shuten-doji" },
      { ...asset, id: "crimson-sake-cup", name: "Custom crimson-sake-cup" },
      { ...asset, id: "garden-sentinel", name: "Custom garden-sentinel" },
      { ...asset, id: "sentinel-leaves", name: "Custom sentinel-leaves" },
      { ...asset, id: "sand-golem", name: "Custom sand-golem" },
      { ...asset, id: "enrai-no-oni", name: "Custom enrai-no-oni" },
      { ...asset, id: "shigekai", name: "Custom shigekai" },
      { ...asset, id: "demon-of-tsuki", name: "Custom demon-of-tsuki" },
      { ...asset, id: "titanic-destruction", name: "Custom titanic-destruction" },
      { ...asset, id: "inferno-edge", name: "Custom inferno-edge" },
      { ...asset, id: "kinmokuzai", name: "Custom kinmokuzai" },
      { ...asset, id: "terriator-siege-mode", name: "Custom terriator-siege-mode" },
      { ...asset, id: "rock-golem", name: "Custom rock-golem" },
      { ...asset, id: "ava-unmelting-terror", name: "Custom ava-unmelting-terror" },
      { ...asset, id: "ava-jolly-terror", name: "Custom ava-jolly-terror" },
      { ...asset, id: "terriator-god-mode", name: "Custom terriator-god-mode" },
      { ...asset, id: "somen-shoko", name: "Custom somen-shoko" },
      { ...asset, id: "yasei-no-seirei", name: "Custom yasei-no-seirei" },
      { ...asset, id: "blackgate-reaver", name: "Custom blackgate-reaver" },
      { ...asset, id: "tsukihana", name: "Custom tsukihana" },
      { ...asset, id: "shimo-no-seirei", name: "Custom shimo-no-seirei" },
      { ...asset, id: "starfall-scepter", name: "Custom starfall-scepter" },
      { ...asset, id: "tetsuboku-no-mamori", name: "Custom tetsuboku-no-mamori" },
      { ...asset, id: "seichin-no-mamori", name: "Custom seichin-no-mamori" },
      { ...asset, id: "kori-no-seirei", name: "Custom kori-no-seirei" },
      { ...asset, id: "frost-chime", name: "Custom frost-chime" },
      { ...asset, id: "sabaku-no-yurei", name: "Custom sabaku-no-yurei" },
      { ...asset, id: "sayo", name: "Custom sayo" },
      { ...asset, id: "ethereal-spirit", name: "Custom ethereal-spirit" },
      { ...asset, id: "spirit-wisps", name: "Custom spirit-wisps" },
      { ...asset, id: "the-silence", name: "Custom the-silence" },
      { ...asset, id: "glasshade", name: "Custom glasshade" },
      { ...asset, id: "jelly-chakra-beast", name: "Custom jelly-chakra-beast" },
      { ...asset, id: "ashen-wisp", name: "Custom ashen-wisp" },
      { ...asset, id: "thalmyr", name: "Custom thalmyr" },
      { ...asset, id: "veylan", name: "Custom veylan" },
      { ...asset, id: "blazdrift", name: "Custom blazdrift" },
      { ...asset, id: "spintret", name: "Custom spintret" },
      { ...asset, id: "warped-taka", name: "Custom warped-taka" },
      { ...asset, id: "vinny-drumstick", name: "Custom vinny-drumstick" },
      { ...asset, id: "jellyfish", name: "Custom jellyfish" },
      { ...asset, id: "undyne", name: "Custom undyne" },
      { ...asset, id: "brassel", name: "Custom brassel" },
      { ...asset, id: "byakuho", name: "Custom byakuho" },
      { ...asset, id: "nyxara", name: "Custom nyxara" },
      { ...asset, id: "aery", name: "Custom aery" },
      { ...asset, id: "azir", name: "Custom azir" },
      { ...asset, id: "kaeruun", name: "Custom kaeruun" },
      { ...asset, id: "pyrrakai", name: "Custom pyrrakai" },
      { ...asset, id: "varkesh", name: "Custom varkesh" },
      { ...asset, id: "baby-diamond", name: "Custom baby-diamond" },
      { ...asset, id: "baby-emerald", name: "Custom baby-emerald" },
      { ...asset, id: "toto-baby-dragon", name: "Custom toto-baby-dragon" },
      { ...asset, id: "monster-of-the-moon", name: "Custom monster-of-the-moon" },
      { ...asset, id: "cinderclaw-prowler", name: "Custom cinderclaw-prowler" },
      { ...asset, id: "red-fox", name: "Custom red-fox" },
      { ...asset, id: "mutated-spider", name: "Custom mutated-spider" },
      { ...asset, id: "jurogumo", name: "Custom jurogumo" },
      { ...asset, id: "sandstalker", name: "Custom sandstalker" },
      { ...asset, id: "ember-fox", name: "Custom ember-fox" },
      { ...asset, id: "red-deer", name: "Custom red-deer" },
      { ...asset, id: "sin-of-envy-prime", name: "Custom sin-of-envy-prime" },
      { ...asset, id: "tundra-reindeer", name: "Custom tundra-reindeer" },
      { ...asset, id: "sad-puppy", name: "Custom sad-puppy" },
      { ...asset, id: "mega-triceranuggy", name: "Custom mega-triceranuggy" },
      { ...asset, id: "bristleback-boar", name: "Custom bristleback-boar" },
      { ...asset, id: "ice-bear", name: "Custom ice-bear" },
      { ...asset, id: "dune-camel", name: "Custom dune-camel" },
      { ...asset, id: "kugatsunagi", name: "Custom kugatsunagi" },
      { ...asset, id: "shaper", name: "Custom shaper" },
      { ...asset, id: "shaper-staff", name: "Custom shaper-staff" },
      { ...asset, id: "sotek-staff", name: "Custom sotek-staff" },
      { ...asset, id: "glimmermoth", name: "Custom glimmermoth" },
      { ...asset, id: "moonprowler", name: "Custom moonprowler" },
      { ...asset, id: "triceranuggy", name: "Custom triceranuggy" },
      { ...asset, id: "rust-ferret", name: "Custom rust-ferret" },
      { ...asset, id: "owlcat", name: "Custom owlcat" },
      { ...asset, id: "moss-wolf", name: "Custom moss-wolf" },
      { ...asset, id: "larry", name: "Custom larry" },
      { ...asset, id: "cryverin", name: "Custom cryverin" },
      { ...asset, id: "uramaru", name: "Custom uramaru" },
      { ...asset, id: "ancient-wood-golem", name: "Custom ancient-wood-golem" },
      { ...asset, id: "shrine-guardian", name: "Custom shrine-guardian" },
      { ...asset, id: "sandling", name: "Custom sandling" },
      { ...asset, id: "isonade", name: "Custom isonade" },
      { ...asset, id: "mommy-shark", name: "Custom mommy-shark" },
      { ...asset, id: "poison-salamander", name: "Custom poison-salamander" },
      { ...asset, id: "komodo-dragon", name: "Custom komodo-dragon" },
      { ...asset, id: "reptile-king", name: "Custom reptile-king" },
      { ...asset, id: "white-christmas-tree", name: "Custom white-christmas-tree" },
      { ...asset, id: "cindermaw-hound", name: "Custom cindermaw-hound" },
      { ...asset, id: "hellfire-hound", name: "Custom hellfire-hound" },
      { ...asset, id: "nuee", name: "Custom nuee" },
      { ...asset, id: "iron-aberration", name: "Custom iron-aberration" },
      { ...asset, id: "white-wolf", name: "Custom white-wolf" },
      { ...asset, id: "chakra-rift", name: "Custom chakra-rift" },
      { ...asset, id: "feathered-enforcer", name: "Custom feathered-enforcer" },
      { ...asset, id: "gobblefather", name: "Custom gobblefather" },
      { ...asset, id: "sunlit-corn", name: "Custom sunlit-corn" },
      { ...asset, id: "don-giblet", name: "Custom don-giblet" },
      { ...asset, id: "gilded-ledger", name: "Custom gilded-ledger" },
      { ...asset, id: "feathered-accountant", name: "Custom feathered-accountant" },
      { ...asset, id: "counting-kit", name: "Custom counting-kit" },
      { ...asset, id: "corn-collector", name: "Custom corn-collector" },
      { ...asset, id: "harvest-cob", name: "Custom harvest-cob" },
      { ...asset, id: "baby-wocky", name: "Custom baby-wocky" },
      { ...asset, id: "hoard-mimic", name: "Custom hoard-mimic" },
      { ...asset, id: "lord-pengu", name: "Custom lord-pengu" },
      { ...asset, id: "shaman-knight", name: "Custom shaman-knight" },
      { ...asset, id: "tony-drumstick", name: "Custom tony-drumstick" },
      { ...asset, id: "crisp-drumstick", name: "Custom crisp-drumstick" },
      { ...asset, id: "mr-waddles", name: "Custom mr-waddles" },
      { ...asset, id: "kappa-creature", name: "Custom kappa-creature" },
      { ...asset, id: "luzzel", name: "Custom luzzel" },
      { ...asset, id: "meadow-rabbit", name: "Custom meadow-rabbit" },
      { ...asset, id: "goodius-boyicus", name: "Custom goodius-boyicus" },
      { ...asset, id: "titanboa", name: "Custom titanboa" },
      { ...asset, id: "golden-tortoise", name: "Custom golden-tortoise" },
      { ...asset, id: "wild-boar", name: "Custom wild-boar" },
      { ...asset, id: "core-horror", name: "Custom core-horror" },
      { ...asset, id: "badgertle", name: "Custom badgertle" },
      { ...asset, id: "diamond-dragon", name: "Custom diamond-dragon" },
      { ...asset, id: "subaku-demon", name: "Custom subaku-demon" },
      { ...asset, id: "amaterasu-totem", name: "Custom amaterasu-totem" },
      { ...asset, id: "core-canister", name: "Custom core-canister" },
      { ...asset, id: "daikokuten-totem", name: "Custom daikokuten-totem" },
      { ...asset, id: "tsukuyomi-totem", name: "Custom tsukuyomi-totem" },
      { ...asset, id: "watatsumi-totem", name: "Custom watatsumi-totem" },
      { ...asset, id: "underworld-gate", name: "Custom underworld-gate" },
      { ...asset, id: "candelabra-wraith", name: "Custom candelabra-wraith" },
      { ...asset, id: "kajioka", name: "Custom kajioka" },
      { ...asset, id: "fujin-totem", name: "Custom fujin-totem" },
      { ...asset, id: "okami-totem", name: "Custom okami-totem" },
      { ...asset, id: "seal-charge", name: "Custom seal-charge" },
      { ...asset, id: "round-spectacles", name: "Custom spectacles" },
      { ...asset, id: "student-wrap-top", name: "Custom training top" },
      { ...asset, id: "training-wrap-trousers", name: "Custom training trousers" },
      { ...asset, id: "open-toe-training-sandals", name: "Custom training sandals" },
      { ...asset, id: "field-wrap-top", name: "Custom field tunic" },
      { ...asset, id: "field-wrap-trousers", name: "Custom field trousers" },
      { ...asset, id: "field-sash-pouch", name: "Custom field pouch" },
      { ...asset, id: "fingerless-gloves", name: "Custom fingerless gloves" },
      { ...asset, id: "hair-low-spikes", name: "Custom low spikes" },
      { ...asset, id: "hip-sheathed-knife", name: "Custom hip sheath" },
      { ...asset, id: "river-wrap-tunic", name: "Custom river tunic" },
      { ...asset, id: "river-wrap-trousers", name: "Custom river trousers" },
      { ...asset, id: "river-braid", name: "Custom side braid" },
      { ...asset, id: "ragged-wrap-tunic", name: "Custom ragged tunic" },
      { ...asset, id: "marsh-wrap-tunic", name: "Custom patterned tunic" },
      { ...asset, id: "marsh-wrap-trousers", name: "Custom patterned trousers" },
      { ...asset, id: "hair-low-knot", name: "Custom tied hair" },
      { ...asset, id: "conical-travel-hat", name: "Custom travel hat" },
      { ...asset, id: "crewneck-shirt", name: "Custom crewneck shirt" },
      { ...asset, id: "cloth-wrist-wraps", name: "Custom wrist wraps" },
      { ...asset, id: "smooth-face-mask", name: "Custom face mask" },
      { ...asset, id: "rounded-hood", name: "Custom rounded hood" },
      { ...asset, id: "segmented-field-vest", name: "Custom field vest" },
      { ...asset, id: "field-armguards", name: "Custom armguards" },
      { ...asset, id: "leaf-spear", name: "Custom spear" },
      { ...asset, id: "field-shoulder-guards", name: "Custom shoulder guards" },
      { ...asset, id: "brawler-wrap-tunic", name: "Custom martial top" },
      { ...asset, id: "flame-fists", name: "Custom hand effect" },
      { ...asset, id: "notched-field-blade", name: "Custom notched blade" },
      { ...asset, id: "split-field-coat", name: "Custom field coat" },
      { ...asset, id: "edged-field-coat", name: "Custom edged coat" },
      { ...asset, id: "loose-field-trousers", name: "Custom loose trousers" },
      { ...asset, id: "long-field-scarf", name: "Custom scarf tails" },
      { ...asset, id: "frost-crescent-cleaver", name: "Custom crescent cleaver" },
      { ...asset, id: "frayed-shoulder-mantle", name: "Custom shoulder mantle" },
      { ...asset, id: "ridged-guard-visor", name: "Custom guard visor" },
      { ...asset, id: "lapped-guard-cuirass", name: "Custom guard cuirass" },
      { ...asset, id: "rounded-knee-greaves", name: "Custom knee greaves" },
      { ...asset, id: "ragged-guard-sash", name: "Custom guard sash" },
      { ...asset, id: "gem-rim-roundshield", name: "Custom round shield" },
      { ...asset, id: "scaled-serpent-hood", name: "Custom serpent hood" },
      { ...asset, id: "scaled-serpent-cuirass", name: "Custom scale armour" },
      { ...asset, id: "paired-serpent-pauldrons", name: "Custom crested pauldrons" },
      { ...asset, id: "scaled-serpent-tassets", name: "Custom scaled tassets" },
      { ...asset, id: "ragged-serpent-cloak", name: "Custom ragged cloak" },
      { ...asset, id: "serpent-broadsword", name: "Custom broadsword" },
      { ...asset, id: "scaled-guard-hood", name: "Custom pointed hood" },
      { ...asset, id: "riveted-roundshield", name: "Custom riveted shield" },
      { ...asset, id: "patrol-leaf-spear", name: "Custom patrol spear" },
      { ...asset, id: "water-wrap-tunic", name: "Custom water wrap" },
      { ...asset, id: "tidebound-travel-coat", name: "Custom travel coat" },
      { ...asset, id: "oathkeeper-lantern-kit", name: "Custom lantern kit" },
      { ...asset, id: "wayfinder-compass-spike-kit", name: "Custom compass kit" },
      { ...asset, id: "crossed-training-tunic", name: "Custom crossed tunic" },
      { ...asset, id: "loose-training-trousers", name: "Custom loose trousers" },
      { ...asset, id: "open-travel-kimono", name: "Custom travel wrap" },
      { ...asset, id: "single-hand-flames", name: "Custom single-hand effect" },
      { ...asset, id: "radiant-wheel", name: "Custom ceremonial headpiece" },
      { ...asset, id: "ceremonial-lantern", name: "Custom handheld lantern" },
      { ...asset, id: "field-archer-bow", name: "Custom field archer bow" },
      { ...asset, id: "archer-quiver", name: "Custom archer quiver" },
      { ...asset, id: "seal-card-fan", name: "Custom paper seal fan" },
      { ...asset, id: "jester-cap", name: "Custom jester cap" },
      { ...asset, id: "crystal-visage", name: "Custom crystal visage" },
      {
        ...asset,
        id: "crystal-guardian-armor",
        name: "Custom crystal guardian armour",
      },
      { ...asset, id: "caged-crystal-staff", name: "Custom crystal staff" },
      { ...asset, id: "inspection-canister", name: "Custom inspection canister" },
      { ...asset, id: "foundry-crucible", name: "Custom crucible" },
      { ...asset, id: "ampoule-toolcase", name: "Custom ampoule case" },
      { ...asset, id: "industrial-tank-pack", name: "Custom tank pack" },
      { ...asset, id: "leather-work-apron", name: "Custom work apron" },
      { ...asset, id: "skeletal-visage", name: "Custom skeletal visage" },
      { ...asset, id: "plated-headband", name: "Custom plated headband" },
      { ...asset, id: "close-segmented-armour", name: "Custom segmented armour" },
      { ...asset, id: "lapped-hip-guards", name: "Custom hip guards" },
      { ...asset, id: "hair-windswept", name: "Custom swept hair" },
      { ...asset, id: "spiral-scout-wrap", name: "Custom spiral wrap" },
      { ...asset, id: "long-sleeved-field-wrap", name: "Custom long wrap" },
      { ...asset, id: "long-sleeved-field-coat", name: "Custom long coat" },
      { ...asset, id: "left-lapped-pauldron", name: "Custom left pauldron" },
      { ...asset, id: "low-neck-wrap", name: "Custom low neck wrap" },
      { ...asset, id: "studded-war-club", name: "Custom club" },
      { ...asset, id: "bound-shin-guards", name: "Custom shin guards" },
      { ...asset, id: "wrapped-forearm-plates", name: "Custom forearm plates" },
      { ...asset, id: "plain-travel-cloak", name: "Custom travel cloak" },
      { ...asset, id: "panelled-field-trousers", name: "Custom panelled trousers" },
      { ...asset, id: "sleeved-segmented-cuirass", name: "Custom sleeved cuirass" },
      { ...asset, id: "padded-forearm-plates", name: "Custom padded arms" },
      { ...asset, id: "draped-field-tabard", name: "Custom field tabard" },
      { ...asset, id: "streamered-leaf-spear", name: "Custom streamered spear" },
      { ...asset, id: "elemental-staff", name: "Custom staff" },
      { ...asset, id: "great-katana", name: "Custom blade" },
      { ...asset, id: "neck-wrap", name: "Custom collar" },
      { ...asset, id: "back-polearm", name: "Custom back attachment" },
      { ...asset, id: "flame-aura", name: "Custom aura" },
      { ...asset, id: "glowing-eyes", name: "Custom glowing eyes" },
      { ...asset, id: "shadow-body", name: "Custom silhouette" },
      { ...asset, id: "shadow-head", name: "Custom featureless head" },
      { ...asset, id: "wind-mantle", name: "Custom mantle" },
      { ...asset, id: "wind-robe", name: "Custom robe" },
      { ...asset, id: "ceremonial-wrap", name: "Custom wrap" },
      { ...asset, id: "pact-horns", name: "Custom horns" },
      { ...asset, id: "crimson-aura", name: "Custom energy effect" },
      { ...asset, id: "hair-flowing", name: "Custom flowing hair" },
      { ...asset, id: "court-coat", name: "Custom court coat" },
      { ...asset, id: "court-tricorn", name: "Custom court hat" },
      { ...asset, id: "jewel-staff", name: "Custom jewelled staff" },
      { ...asset, id: "tactical-cuirass", name: "Custom armour" },
      { ...asset, id: "tide-robe", name: "Custom tide robe" },
      { ...asset, id: "tide-aureole", name: "Custom tide headpiece" },
      { ...asset, id: "tide-beard", name: "Custom elder beard" },
      { ...asset, id: "tide-trident", name: "Custom trident" },
      { ...asset, id: "reed-coat", name: "Custom reed coat" },
      { ...asset, id: "bamboo-flute", name: "Custom flute" },
      { ...asset, id: "hip-gourd", name: "Custom hip gourd" },
      { ...asset, id: "hair-messy", name: "Custom messy hair" },
      { ...asset, id: "cinder-mail", name: "Custom cinder armour" },
      { ...asset, id: "cinder-cowl", name: "Custom cinder hood" },
      { ...asset, id: "cinder-sabre", name: "Custom cinder sabre" },
      { ...asset, id: "ember-body", name: "Custom ember body" },
      { ...asset, id: "magma-body", name: "Custom molten body" },
      { ...asset, id: "guard-body", name: "Custom guard body" },
      { ...asset, id: "guard-head", name: "Custom guard head" },
      { ...asset, id: "guard-cowl", name: "Custom guard cape" },
      { ...asset, id: "ember-crown", name: "Custom ember crown" },
      { ...asset, id: "ember-raiment", name: "Custom ember mantle" },
      { ...asset, id: "ember-cleaver", name: "Custom ember blade" },
    ]);
    const before = await db.query.gameAsset.findMany();
    await runRawSql(migration);
    expect(
      await db.query.gameAsset.findMany({
        where: inArray(
          gameAsset.id,
          before.map((row) => row.id),
        ),
      }),
    ).toEqual(before);
  });

  it("advances exact model publications without changing staff metadata and is repeatable", async () => {
    const db = await getTestDatabase(),
      migration = await readFile(
        new URL(
          "../../drizzle/migrations/0235_heavy_supreme_intelligence.sql",
          import.meta.url,
        ),
        "utf8",
      );
    const savedDesigns = modelPublications.map((row) => ({
      ...asset,
      id: row.id,
      name: `Staff ${row.id}`,
      hidden: true,
      characterManifest: row.previous,
      updatedAt: new Date("2000-01-01T00:00:00.000Z"),
    }));
    await db.insert(gameAsset).values(savedDesigns);
    const ids = modelPublications.map((row) => row.id),
      before = await db.query.gameAsset.findMany({
        where: inArray(gameAsset.id, ids),
        orderBy: gameAsset.id,
      });
    await runRawSql(migration);
    const after = await db.query.gameAsset.findMany({
      where: inArray(gameAsset.id, ids),
      orderBy: gameAsset.id,
    });
    for (const [index, saved] of after.entries()) {
      const previous = before[index]!;
      expect(saved).toEqual({
        ...previous,
        characterManifest: modelPublications.find((row) => row.id === saved.id)!.next,
        updatedAt: expect.any(Date),
      });
      expect(saved.updatedAt.getTime()).toBeGreaterThan(previous.updatedAt.getTime());
    }
    expect(after).toHaveLength(modelPublications.length);
    await runRawSql(migration);
    expect(
      await db.query.gameAsset.findMany({
        where: inArray(gameAsset.id, ids),
        orderBy: gameAsset.id,
      }),
    ).toEqual(after);
  });

  it("preserves edited model URLs, inline designs, other asset types and differently cased IDs", async () => {
    const db = await getTestDatabase(),
      migration = await readFile(
        new URL(
          "../../drizzle/migrations/0235_heavy_supreme_intelligence.sql",
          import.meta.url,
        ),
        "utf8",
      );
    const savedDesigns = modelPublications.map((row, index) => ({
      ...asset,
      id: index % 4 === 3 ? row.id.toUpperCase() : row.id,
      characterManifest:
        index % 4 === 0
          ? {
              ...row.previous,
              url: "https://uploadthing.b-cdn.net/f/staff-equipment-definition.gz",
            }
          : row.previous,
      characterConfig: index % 4 === 1 ? customCharacterConfig("shirt") : null,
      type: index % 4 === 2 ? ("STATIC" as const) : ("CHARACTER" as const),
    }));
    await db.insert(gameAsset).values(savedDesigns);
    const before = await db.query.gameAsset.findMany({ orderBy: gameAsset.id }),
      ids = before.map((row) => row.id);
    await runRawSql(migration);
    expect(
      await db.query.gameAsset.findMany({
        where: inArray(gameAsset.id, ids),
        orderBy: gameAsset.id,
      }),
    ).toEqual(before);
  });

  it("repairs unchanged fitted definitions while keeping custom posters and names", async () => {
    const db = await getTestDatabase(),
      migration = await readFile(
        new URL(
          "../../drizzle/migrations/0235_heavy_supreme_intelligence.sql",
          import.meta.url,
        ),
        "utf8",
      );
    const revisions = [
      [
        "hair-messy",
        "5762ff2a53a79211c85c3f2fb99596d099927fd102cd52e77993431741f302cc",
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmIucjnHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap",
        1109,
        "hair",
        "7afec6970a51173da2805b18d8cba38b5c59acfaf9bfea32f60ed0352756fc9b",
      ],
      [
        "ceremonial-wrap",
        "ac8efeff0b7ef59023f404f7de4bad25c93bf95dd3bb1bd1f419dfbbdc91df84",
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEKDYooLfKL5D7TAFe29bymSaPCIQ846MdzGg",
        1796,
        "equipment",
        "1a3e019008f5447512f34e253289962cf49ac6e00227408abbc1fa15b05f593c",
      ],
      [
        "pact-horns",
        "846c432c4340e836bff42472ae93ef412b234541b696547d20601793089d460d",
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8QJ5GVkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q",
        1175,
        "headgear",
        "62d481fe166f81a976c719dc933d3ad904effaa5af5600360bf8bce380842da9",
      ],
      [
        "hair-long",
        "0e71d6f077c247cb4dc1c77037faac9bfd9a6eff6aee372546b4d76ace2637d8",
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbsZtfgAtYUndMi56GkX19q0A4PzyeIloBrEa",
        1299,
        "hair",
        "43eb35ae2cec9ad4f7b1ee5622e05447e1e665ebebb86f034b58b841691d8de3",
      ],
      [
        "mask",
        "732f08206274200415290aec68505bffe7828ec229247d50ce43a115c0e04f01",
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJG37LjuRfoVrha0LP4mAS5KM7wtiZbUNXJxdC",
        1469,
        "equipment",
        "79a8d7f3eaf365614339a40a11a8ec426ed5b46177ef34d8aeee4fe4029b48ab",
      ],
    ] as const;
    const originals = revisions.map(([id, sha256, url, bytes, category]) => ({
      ...asset,
      id,
      name: `Custom ${id}`,
      characterManifest: { format: "model" as const, sha256, url, bytes, category },
    }));
    await db.insert(gameAsset).values(
      originals.map((entry) => ({
        ...entry,
        characterConfig:
          entry.id === "ceremonial-wrap" || entry.id === "pact-horns"
            ? customCharacterConfig("shirt")
            : null,
        characterManifest:
          entry.id.startsWith("hair-") || entry.id === "mask"
            ? {
                ...entry.characterManifest,
                url: entry.characterManifest.url.replace("/Hz", "/hz"),
              }
            : entry.characterManifest,
      })),
    );
    const edited = await db.query.gameAsset.findMany({ orderBy: gameAsset.id });
    await runRawSql(migration);
    expect(
      await db.query.gameAsset.findMany({
        where: inArray(
          gameAsset.id,
          originals.map((entry) => entry.id),
        ),
        orderBy: gameAsset.id,
      }),
    ).toEqual(edited);
    for (const entry of originals)
      await db
        .update(gameAsset)
        .set({
          characterConfig: null,
          characterManifest: entry.characterManifest,
        })
        .where(eq(gameAsset.id, entry.id));
    await runRawSql(migration);
    const rows = await db.query.gameAsset.findMany();
    for (const [id, , , , , sha256] of revisions)
      expect(rows.find((row) => row.id === id)).toMatchObject({
        name: `Custom ${id}`,
        image: asset.image,
        characterManifest: {
          sha256:
            modelPublications.find((publication) => publication.id === id)?.next
              .sha256 ?? sha256,
        },
      });
    await runRawSql(migration);
    expect(await db.query.gameAsset.findMany()).toEqual(rows);
  });
});

const readNativeMigration = async () => {
  const migration = await readFile(
    new URL(
      "../../drizzle/migrations/0235_heavy_supreme_intelligence.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const native = migration.slice(migration.indexOf("-- Native character definitions"));
  const payload = /JSON_TABLE\(\s*'(\[[\s\S]*?\])', '\$\[\*\]'/.exec(native)?.[1];
  if (!payload)
    throw new Error("Native catalog migration requires its bounded source table");
  const rows = JSON.parse(payload) as [
    id: string,
    previousSha: string,
    url: string,
    sha256: string,
    bytes: number,
    category: CharacterManifestReference["category"],
    poster: string,
    sourceKey: string,
    sourceBytes: number,
    sourcePosterKey: string | null,
  ][];
  const cdn = "https://uploadthing.b-cdn.net/f/";
  const designs = rows.map(
    ([
      id,
      previousSha,
      url,
      sha256,
      bytes,
      category,
      poster,
      sourceKey,
      sourceBytes,
      sourcePosterKey,
    ]) => ({
      id,
      poster,
      sourceImage: sourcePosterKey ? cdn + sourcePosterKey : null,
      previous: {
        url: cdn + sourceKey,
        sha256: previousSha,
        bytes: sourceBytes,
        category,
      },
      next: { format: "model" as const, url, sha256, bytes, category },
    }),
  );
  return { migration, designs };
};
