import {
  type CharacterCatalog,
  mergeCharacterCatalogs,
} from "@/libs/characterSprites/catalog";
import { missingCharacterFeatureFallback } from "@/libs/characterSprites/features";
import { chunkArray } from "@/utils/array";

/** Shared uncovered parts keep the first scene small regardless of the equipment library's size. */
export const CHARACTER_CORE_PROFILES = [
  "body",
  "head-hard",
  "head-soft",
  "hair-short",
  "shirt",
  "pants",
  "sandals",
] as const;

/** Append selected immutable definitions without changing layout indices already held by actors. */
export const createCharacterSceneLibrary = (
  initial: CharacterCatalog,
  fetchProfiles: (profiles: string[]) => Promise<CharacterCatalog>,
): CharacterCatalog => {
  const catalog = mergeCharacterCatalogs([initial]);
  const pending = new Map<
    string,
    { promise: Promise<void>; resolve: () => void; reject: (error: unknown) => void }
  >();
  const queued = new Set<string>();
  let scheduled = false;
  const flush = () => {
    scheduled = false;
    const profiles = [...queued];
    queued.clear();
    const settle = (batch: string[], success: boolean, error?: unknown) => {
      for (const profile of batch) {
        const request = pending.get(profile)!;
        pending.delete(profile);
        if (success) request.resolve();
        else request.reject(error);
      }
    };
    for (const batch of chunkArray(profiles, 16)) {
      void Promise.resolve()
        .then(() => fetchProfiles(batch))
        .then(async (selected) => {
          const absent = batch.filter((profile) => !selected.designs[profile]);
          const unavailable = absent.filter(
            (profile) => missingCharacterFeatureFallback(profile) === undefined,
          );
          if (unavailable.length)
            throw new Error(`Character designs unavailable: ${unavailable.join(", ")}`);
          Object.assign(catalog, mergeCharacterCatalogs([catalog, selected]));
          // Aliases belong to this scene snapshot only; publication and staff-authored rows stay authoritative.
          for (const profile of absent) {
            const fallback = missingCharacterFeatureFallback(profile);
            if (fallback) {
              await ensureProfiles([fallback]);
              const published = catalog.designs[fallback];
              if (!published)
                throw new Error(`Character design unavailable: ${fallback}`);
              const { preview: _preview, map: _map, ...design } = published;
              catalog.designs[profile] = design;
              for (const [key, sheets] of Object.entries(catalog.entries))
                if (key.startsWith(`${fallback}/`))
                  catalog.entries[`${profile}/${key.slice(fallback.length + 1)}`] =
                    sheets;
            } else {
              catalog.designs[profile] = {
                category:
                  profile === "scar" || profile === "tattoo" ? "equipment" : "beard",
                replacementSlots: [],
                defaultColor: "gray",
                defaultEyes: "blue",
              };
              for (const body of ["male", "female"])
                catalog.entries[`${profile}/${body}/gray/blue`] = [];
            }
          }
        })
        .then(
          () => settle(batch, true),
          (error: unknown) => settle(batch, false, error),
        );
    }
  };
  const ensureProfiles = async (profiles: readonly string[]) => {
    const missing = [...new Set(profiles)].filter(
      (profile) => !catalog.designs[profile],
    );
    if (!missing.length) return;
    const waiting = missing.map((profile) => {
      let request = pending.get(profile);
      if (!request) {
        let resolve!: () => void;
        let reject!: (error: unknown) => void;
        const promise = new Promise<void>((complete, fail) => {
          resolve = complete;
          reject = fail;
        });
        request = { promise, resolve, reject };
        pending.set(profile, request);
        queued.add(profile);
      }
      return request.promise;
    });
    if (queued.size && !scheduled) {
      scheduled = true;
      // Characters mounted together share bounded requests rather than fetching each outfit separately.
      queueMicrotask(flush);
    }
    await Promise.all(waiting);
  };
  Object.defineProperty(catalog, "ensureProfiles", { value: ensureProfiles });
  return catalog;
};
