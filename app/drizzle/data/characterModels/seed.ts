import { readCharacterModelIndex } from "../../../src/libs/rendering/world3d/modelProfile";

/** Import native references and standalone thumbnails without requesting geometry or textures. */
export const characterModelSeedAssets = async () =>
  Object.entries((await readCharacterModelIndex()).profiles).map(([id, profile]) => ({
    id,
    name: profile.name,
    type: "CHARACTER" as const,
    image: profile.image,
    hidden: profile.hidden,
    folder: "Characters",
    url: "",
    licenseDetails: "",
    characterConfig: null,
    characterManifest: { ...profile.manifest, format: "model" as const },
  }));
