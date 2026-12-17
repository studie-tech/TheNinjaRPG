import actorPortraits from "@/libs/rendering/world3d/actorPortraits.json";
import { bundledMediaKey, isBunnyCdnUrl, textureImageUrl } from "@/utils/image";

// Match individual NPC portraits without trusting the source host for other uploads.
// The copies are pre-sized for WebGL so the browser can read them without forced optimization.
const portraitCopies = new Map(Object.entries(actorPortraits));

/** Combat warmup and the rendered billboard must request the same CDN rendition. */
export const worldPortraitUrl = (url: string) => {
  const portrait = portraitCopies.get(bundledMediaKey(url)) ?? url;
  const resolved = textureImageUrl(portrait, 256);
  return isBunnyCdnUrl(resolved) ? resolved : undefined;
};
