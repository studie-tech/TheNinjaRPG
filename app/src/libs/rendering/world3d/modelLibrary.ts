import libraryReference from "@/drizzle/data/characterModels/library.json";
import { readCharacterMediaJson } from "@/libs/characterSprites/media";
import { readCharacterModelIndex } from "@/libs/rendering/world3d/modelProfile";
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
  return parsed;
};
