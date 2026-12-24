import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import {
  buildCharacterCatalog,
  type CharacterCatalog,
  expandCharacterDesignVariants,
} from "@/libs/characterSprites/catalog";
import { decodeCharacterManifest } from "@/libs/characterSprites/manifest";
import { chunkArray } from "@/utils/array";
import { canonicalJson } from "@/utils/canonicalJson";
import type { CharacterBody, SpriteLayer } from "@/validators/characterSprites";
import index from "../../drizzle/data/characterSprites/index.json";
import { publishedCharacterSpriteAssets } from "./publishedCharacterSprites";

const cache = join(homedir(), ".cache", "tnr", "character-manifests");
await mkdir(cache, { recursive: true });
const assets: ReturnType<typeof publishedCharacterSpriteAssets>[number][] =
  publishedCharacterSpriteAssets();
const definitions = new Map<string, ReturnType<typeof decodeCharacterManifest>>();
for (const batch of chunkArray(assets, 12)) {
  await Promise.all(
    batch.map(async (asset) => {
      const reference = asset.characterManifest;
      const path = join(cache, `${reference.sha256}.gz`);
      let bytes = await readFile(path).catch(() => undefined);
      const valid = (value: Buffer | undefined) =>
        value?.length === reference.bytes &&
        createHash("sha256").update(value).digest("hex") === reference.sha256;
      if (!valid(bytes)) {
        const response = await fetch(reference.url, {
          redirect: "error",
          signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok)
          throw new Error(`Could not load published character fixture ${asset.id}`);
        bytes = Buffer.from(await response.arrayBuffer());
        if (!valid(bytes))
          throw new Error(`Character fixture digest mismatch for ${asset.id}`);
        await writeFile(path, bytes);
      }
      const raw = JSON.parse(
        gunzipSync(bytes!, { maxOutputLength: 2 * 1024 * 1024 }).toString("utf8"),
      );
      definitions.set(asset.id, decodeCharacterManifest(asset.id, reference, raw));
    }),
  );
}

/** Verified publication metadata is cached outside the checkout; artwork remains on the CDN. */
export const characterAssets = assets.map((asset) => {
  const { metadata, catalog } = definitions.get(asset.id)!;
  return {
    ...asset,
    characterManifest: null,
    characterConfig: {
      ...metadata,
      variants: expandCharacterDesignVariants(catalog, asset.id),
    },
  };
});
export const characterCatalog = {
  ...buildCharacterCatalog(characterAssets),
  revision: index.revision,
};
export const characterSource = {
  ...characterCatalog,
  profiles: Object.fromEntries(
    characterAssets.map(({ id, name, image, hidden, characterConfig }) => [
      id,
      { name, image, hidden, ...characterConfig },
    ]),
  ),
};

/** Bind density variants to gameplay artwork independent of transport table and object-key order. */
export const characterArtworkFingerprint = (
  catalog: CharacterCatalog,
  profile: string,
) => {
  const { preview: _preview, map: _map, ...metadata } = catalog.designs[profile]!;
  const source = canonicalJson({
    metadata,
    variants: expandCharacterDesignVariants(catalog, profile),
  });
  return createHash("sha256").update(source).digest("hex");
};

/** Require an exact published variant for a saved appearance layer. */
export const publishedLayerSheets = (body: CharacterBody, layer: SpriteLayer) => {
  const { profile, color, eyes } = layer;
  const key = `${profile}/${body}/${color}/${eyes ?? characterCatalog.designs[profile]?.defaultEyes}`;
  const sheets = characterCatalog.entries[key];
  if (!sheets?.length) throw new Error(`Missing published variant ${key}`);
  return sheets;
};
