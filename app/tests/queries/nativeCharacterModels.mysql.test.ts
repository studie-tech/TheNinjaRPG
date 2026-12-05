import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { eq } from "drizzle-orm";
import { actionLog, gameAsset, userData } from "@/drizzle/schema";
import { selectCharacterLibrary } from "@/queries/asset";
import { gameAssetRouter } from "@/server/api/routers/asset";
import { invalidateCharacterSceneCatalog } from "@/server/utils/caches/characterSceneCatalog";
import { insertUsers } from "../setup/factories";
import { nativeCharacterModel } from "../setup/nativeCharacterModel";
import { rateLimitResponse } from "../setup/rateLimit";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

const staff = "native-asset-staff",
  originalFetch = globalThis.fetch;
const source = nativeCharacterModel();
source.presentation!.poster = "https://uploadthing.b-cdn.net/f/native-poster";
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
    await resetTables(actionLog, gameAsset, userData);
    await invalidateCharacterSceneCatalog();
    await insertUsers([
      { userId: staff, role: "CONTENT-ADMIN" },
      { userId: "native-player", role: "USER" },
    ]);
    await (await getTestDatabase()).insert(gameAsset).values(asset);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const limited = rateLimitResponse(init);
      if (limited) return limited;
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
  it("rejects a mismatched native digest before changing the saved design", async () => {
    const db = await getTestDatabase(),
      caller = callerForDatabase(gameAssetRouter, staff, db);
    const result = await caller.update({
      id: "shirt",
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
