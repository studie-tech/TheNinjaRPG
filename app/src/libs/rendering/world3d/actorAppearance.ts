import { capturedActorAppearance } from "@/libs/characterSprites/actor";
import {
  type WorldNpcOutfit,
  worldNpcAppearances,
} from "@/libs/rendering/world3d/npcAppearances";
import { bundledMediaKey, transformImageUrl } from "@/utils/image";
import type { SpriteAppearance } from "@/validators/characterSprites";

const proctor: SpriteAppearance = {
  version: 1,
  body: "male",
  layers: [
    { slot: "body", profile: "body", color: "light" },
    { slot: "head", profile: "head-hard", color: "light", eyes: "black" },
    { slot: "hair", profile: "hairstyle-8ce97878bc", color: "black" },
    { slot: "legs", profile: "pants", color: "black" },
    { slot: "feet", profile: "sandals", color: "black" },
    {
      slot: "CHEST",
      profile: "tunic-aad010a02b",
      color: "black",
      materialColors: {
        cloth: "black",
        secondary: "black",
        leather: "brown",
        metal: "gray",
        trim: "black",
        top: "black",
        wraps: "white",
      },
    },
    {
      slot: "NECKLACE",
      profile: "scarf",
      color: "green",
      materialColors: { cloth: "green", secondary: "green" },
    },
    {
      slot: "HAND",
      profile: "gloves",
      color: "black",
      materialColors: { cloth: "black", leather: "black", wraps: "white" },
    },
    {
      slot: "HEAD",
      profile: "headband",
      color: "black",
      materialColors: { cloth: "black", secondary: "silver" },
    },
    { slot: "BELT", profile: "belt", color: "brown" },
  ],
};

const trainingDummy: SpriteAppearance = {
  version: 1,
  body: "male",
  layers: [{ slot: "body", profile: "training-dummy", color: "brown" }],
};

export const npcPortraitOutfits: WorldNpcOutfit[] = [
  {
    appearance: proctor,
    files: [
      "ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-main-fcbea1b32546.webp",
      "ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-thumbnail-b6b3f4d1f36b.png",
    ],
  },
  {
    appearance: trainingDummy,
    files: [
      "ai-sprite-20261018-ICXb49Z0Jle3GyJ-rosTi-main-5ef5c0a7c909.webp",
      "ai-sprite-20261018-ICXb49Z0Jle3GyJ-rosTi-thumbnail-be6944d77933.png",
      "ai-sprite-20261018-tra93opw09262024jut5ufa8f-main-5ef5c0a7c909.webp",
      "ai-sprite-20261018-tra93opw09262024jut5ufa8f-thumbnail-be6944d77933.png",
    ],
  },
  ...worldNpcAppearances,
];

const byImage = new Map<string, WorldNpcOutfit>(
  npcPortraitOutfits.flatMap((outfit) =>
    outfit.files.map(
      // Full origins identify artwork outside the game CDN without rewriting its delivery host.
      (file) =>
        [new URL(file, "https://uploadthing.b-cdn.net/f/").href, outfit] as const,
    ),
  ),
);

/** Resolve only artwork registered for this NPC, including its fitted inventory slots. */
export const resolveNpcOutfit = (user: {
  avatar?: string | null;
  avatarLight?: string | null;
}) => {
  const image = user.avatar || user.avatarLight;
  return image ? byImage.get(bundledMediaKey(transformImageUrl(image))) : undefined;
};

/**
 * Keep viewer-safe player looks and clone equipment intact. Authored NPC artwork selects
 * a fitted modular model only on an exact media identity, independent of names and IDs.
 */
export const resolveWorldActorAppearance = (user: {
  spriteAppearance?: SpriteAppearance;
  avatar?: string | null;
  avatarLight?: string | null;
  isNpc?: boolean;
  isAi?: boolean;
  isSummon?: boolean;
  isOriginal?: boolean;
}) => {
  const appearance = capturedActorAppearance(user);
  if (appearance) return appearance;
  if (!user.isNpc && !user.isAi) return undefined;
  return resolveNpcOutfit(user)?.appearance;
};
