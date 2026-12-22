import type { api, RouterOutputs } from "@/app/_trpc/client";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";

const directories = new WeakMap<
  RouterOutputs["gameAsset"]["getCharacterLibrary"],
  Awaited<ReturnType<CharacterModelSources>>
>();

/** Always check query freshness, but index each shared library snapshot only once. */
export const fetchCharacterModelSources = async (
  utils: ReturnType<typeof api.useUtils>,
  refresh = false,
): ReturnType<CharacterModelSources> => {
  const rows = await utils.gameAsset.getCharacterLibrary.fetch(undefined, {
    staleTime: refresh ? 0 : 5 * 60 * 1000,
    trpc: { context: { skipBatch: true } },
  });
  const cached = directories.get(rows);
  if (cached) return cached;
  const directory = Object.fromEntries(
    rows.map((row) => [
      row.id,
      row.characterManifest?.format === "model" ? row.characterManifest : null,
    ]),
  );
  directories.set(rows, directory);
  return directory;
};
