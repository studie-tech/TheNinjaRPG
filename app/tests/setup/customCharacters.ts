import {
  type CharacterCatalog,
  expandCharacterDesignVariants,
} from "@/libs/characterSprites/catalog";
import { characterConfigValidator } from "@/validators/characterAsset";
import source from "./customCharacterCatalog.json";

/** Fixed authoring timelines exercise non-depth imports without depending on bundled artwork. */
export const customCharacterCatalog = source as unknown as CharacterCatalog;

/** Inert media references keep colour and recipe regression fixtures independent of atlas releases. */
export const customCharacterConfig = (id: string) => {
  const metadata = customCharacterCatalog.designs[id];
  if (!metadata) throw new Error("Unknown custom character fixture");
  return characterConfigValidator.parse({
    version: 2,
    ...metadata,
    variants: expandCharacterDesignVariants(customCharacterCatalog, id),
  });
};
