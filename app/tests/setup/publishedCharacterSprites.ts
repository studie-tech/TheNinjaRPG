import { characterCatalogIndexValidator } from "@/validators/characterManifest";
import source from "../../drizzle/data/characterSprites/index.json";

const index = characterCatalogIndexValidator.parse(source);

/** Immutable sheet publications retained for applied-migration and decoder regressions. */
export const publishedCharacterSpriteAssets = () =>
  Object.entries(index.profiles).map(([id, profile]) => ({
    id,
    name: profile.name,
    type: "CHARACTER" as const,
    image: profile.image,
    hidden: profile.hidden,
    folder: "Characters",
    url: "",
    licenseDetails: "",
    characterConfig: null,
    characterManifest: profile.manifest,
  }));
