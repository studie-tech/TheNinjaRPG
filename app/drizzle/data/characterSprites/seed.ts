import { characterCatalogIndexValidator } from "../../../src/validators/characterManifest";
import source from "./index.json";

const index = characterCatalogIndexValidator.parse(source);

/** Local readiness needs only stable identities, never the complete library's pose tables. */
export const characterSeedIds = Object.keys(index.profiles);

/** Seed immutable CDN references without downloading or expanding any design. */
export const characterSeedAssets = () =>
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
