import {
  insertCharacterSeedAsset,
  selectCharacterSeedIdentities,
} from "@/queries/asset";
import type { DrizzleClient } from "@/server/db";
import { invalidateCharacterSceneCatalog } from "@/server/utils/caches/characterSceneCatalog";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { chunkArray } from "@/utils/array";
import { characterModelSeedAssets } from "../data/characterModels/seed";

/** Import published character designs without uploading files or replacing staff edits. */
export const seedCharacterAssets = async (client: DrizzleClient) => {
  const assets = await characterModelSeedAssets();
  const existing = await selectCharacterSeedIdentities(
    client,
    assets.map((asset) => asset.id),
  );
  const collision = existing.find((asset) => asset && asset.type !== "CHARACTER");
  if (collision)
    throw new Error(
      `GameAsset ID ${collision.id} belongs to another media type; character sync stopped.`,
    );
  const existingIds = new Set(existing.map((asset) => asset.id));
  const missing = assets.filter((asset) => !existingIds.has(asset.id));
  // Bounded batches keep the seed usable over the HTTP database driver.
  for (const batch of chunkArray(missing, 10))
    await Promise.all(
      batch.map((asset) =>
        retryOnDeadlock(() => insertCharacterSeedAsset(client, asset)),
      ),
    );
  if (missing.length > 0) await invalidateCharacterSceneCatalog();
  return {
    designs: assets.length,
    inserted: missing.length,
    preserved: existing.length,
  };
};
