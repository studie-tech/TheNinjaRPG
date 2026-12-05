import libraryReference from "@/drizzle/data/characterModels/library.json";
import { readCharacterMediaJson } from "@/libs/characterSprites/media";
import {
  acquireCharacterModelProfile,
  readCharacterModelIndex,
} from "@/libs/rendering/world3d/modelProfile";
import type { CharacterManifestReference } from "@/validators/characterManifest";
import type { CharacterModelProfile } from "@/validators/characterModel";
import { characterModelLibraryValidator } from "@/validators/characterModel";

/** Validate native discovery against the scene publication before offering palettes or equipment. */
export const readCharacterModelLibrary = async (signal: AbortSignal) => {
  const [index, raw] = await Promise.all([
    readCharacterModelIndex(),
    readCharacterMediaJson(libraryReference.url, signal, libraryReference),
  ]);
  const parsed = characterModelLibraryValidator.parse(raw);
  if (
    parsed.modelRevision !== index.revision ||
    Object.keys(parsed.designs).length !== Object.keys(index.profiles).length ||
    Object.keys(index.profiles).some((id) => !parsed.designs[id])
  )
    throw new Error("Character library does not match the model publication.");
  return { ...parsed, references: index.profiles };
};

/** Derive staff controls from the same profile used by actors; artwork is independent of selected dyes. */
export const characterModelDesign = (profile: CharacterModelProfile) => {
  const presentation = profile.presentation;
  if (!presentation)
    throw new Error("This model needs published thumbnails and surface metadata.");
  return {
    ...profile.metadata,
    format: "model" as const,
    identity: Object.fromEntries(
      Object.entries(profile.identity).map(([key, colors]) => [
        key,
        Object.keys(colors),
      ]),
    ),
    surfaces: presentation.surfaces,
    thumbnails: presentation.thumbnails,
    held: ["male", "female"].every((body) =>
      profile.variants[body as "male" | "female"].main.some(
        (part) => part.attachments.length,
      ),
    ),
  };
};

/** Read only revised native definitions; unchanged designs share the compact deployment library. */
export const readCharacterModelDesign = async (
  id: string,
  reference: CharacterManifestReference | null | undefined,
  baseline: Awaited<ReturnType<typeof readCharacterModelLibrary>>,
) => {
  if (
    reference?.format !== "model" ||
    reference.sha256 === baseline.references[id]?.manifest.sha256
  )
    return baseline.designs[id];
  const lease = acquireCharacterModelProfile(id, reference);
  try {
    return characterModelDesign(await lease.resource);
  } finally {
    lease.release();
  }
};
