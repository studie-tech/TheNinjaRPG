import { expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import {
  buildCharacterCatalog,
  expandCharacterDesignVariants,
} from "@/libs/characterSprites/catalog";
import { decodeCharacterManifest } from "@/libs/characterSprites/manifest";
import { CHARACTER_CONFIG_MAX_BYTES } from "@/validators/characterAsset";
import { characterAssets } from "../setup/characterSprites";
import { publishedCharacterSpriteAssets } from "../setup/publishedCharacterSprites";

it("round-trips every verified publication without losing atlas, palette or hand metadata", async () => {
  const references = new Map(
    publishedCharacterSpriteAssets().map((asset) => [
      asset.id,
      asset.characterManifest,
    ]),
  );
  expect(characterAssets.map((asset) => asset.id).sort()).toEqual(
    [...references.keys()].sort(),
  );
  for (const asset of characterAssets) {
    const reference = references.get(asset.id)!;
    const bytes = await readFile(
      join(homedir(), ".cache", "tnr", "character-manifests", `${reference.sha256}.gz`),
    );
    expect(bytes.length).toBe(reference.bytes);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(reference.sha256);
    const raw = JSON.parse(
      gunzipSync(bytes, { maxOutputLength: CHARACTER_CONFIG_MAX_BYTES }).toString(
        "utf8",
      ),
    );
    const published = decodeCharacterManifest(asset.id, reference, raw);
    const rebuilt = buildCharacterCatalog([asset]);
    expect(rebuilt.designs).toEqual(published.catalog.designs);
    expect(expandCharacterDesignVariants(rebuilt, asset.id)).toEqual(
      expandCharacterDesignVariants(published.catalog, asset.id),
    );
    expect(asset.characterConfig.sourceRevision).toBe(
      published.metadata.sourceRevision,
    );
    expect(asset.url).toBe("");
    expect(asset.licenseDetails).toBe("");
    expect(asset.characterConfig).not.toHaveProperty("attributions");
    expect(asset.characterConfig).not.toHaveProperty("sourceUrl");
    expect(
      Buffer.byteLength(JSON.stringify(asset.characterConfig)),
    ).toBeLessThanOrEqual(CHARACTER_CONFIG_MAX_BYTES);
  }
}, 30_000);
