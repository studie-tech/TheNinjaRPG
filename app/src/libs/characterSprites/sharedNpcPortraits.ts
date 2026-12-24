import { IMG_AVATAR_DEFAULT } from "@/drizzle/constants";
import type { SpriteAppearance } from "@/validators/characterSprites";

const shipwright: SpriteAppearance = {
  version: 1,
  body: "male",
  layers: [
    { slot: "body", profile: "body", color: "light" },
    { slot: "head", profile: "head-hard", color: "light", eyes: "blue" },
    { slot: "hair", profile: "hair-short", color: "gray" },
    { slot: "beard", profile: "beard-full", color: "gray" },
    { slot: "legs", profile: "pants", color: "black" },
    { slot: "feet", profile: "boots", color: "black" },
    { slot: "CHEST", profile: "shirt", color: "black" },
    {
      slot: "SHOULDERS",
      profile: "field-shoulder-guards",
      color: "silver",
      materialColors: {
        metal: "silver",
        cloth: "black",
        trim: "brown",
        leather: "brown",
      },
    },
    {
      slot: "ARMS",
      profile: "armarmour",
      color: "silver",
      materialColors: {
        metal: "silver",
        cloth: "black",
        trim: "brown",
        leather: "brown",
      },
    },
    {
      slot: "HAND",
      profile: "gloves",
      color: "black",
      materialColors: { leather: "black", metal: "silver", cloth: "black" },
    },
  ],
};

const zombieVillager: SpriteAppearance = {
  version: 1,
  body: "male",
  layers: [
    { slot: "body", profile: "shadow-body", color: "shadow" },
    { slot: "head", profile: "skeletal-visage", color: "gray", eyes: "black" },
    {
      slot: "legs",
      profile: "trousers-bb15e97355",
      color: "black",
      materialColors: {
        trim: "brown",
        cloth: "black",
        metal: "black",
        leather: "brown",
        secondary: "black",
      },
    },
    { slot: "feet", profile: "open-toe-training-sandals", color: "black" },
    {
      slot: "CHEST",
      profile: "ragged-wrap-tunic",
      color: "purple",
      materialColors: {
        trim: "gray",
        cloth: "purple",
        leather: "brown",
        secondary: "black",
      },
    },
    { slot: "NECK", profile: "neck-wrap", color: "purple" },
    {
      slot: "ARMS",
      profile: "cloth-wrist-wraps",
      color: "gray",
      materialColors: { cloth: "gray", trim: "black" },
    },
    {
      slot: "WAIST",
      profile: "ragged-guard-sash",
      color: "purple",
      materialColors: {
        cloth: "purple",
        trim: "black",
        leather: "brown",
        secondary: "gray",
      },
    },
  ],
};

/** These portraits need an identifying chest piece because the artwork is shared. */
export const sharedNpcPortraits = [
  {
    key: "shipwright",
    userId: "6_c1fpF8YXIjoaLX0mIRT",
    avatar: IMG_AVATAR_DEFAULT,
    avatarLight: IMG_AVATAR_DEFAULT,
    itemId: "foundry-work-apron",
    variantId: null,
    profile: "leather-work-apron",
    appearance: shipwright,
  },
  {
    key: "zombie-villager",
    userId: "nqL-uL-Z_7I0iuowlpBDx",
    avatar: "https://ui0arpl8sm.ufs.sh/f/content-AbxRv9TmvsTq-cAw2S86G.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-7UNXyc4Fbhrk6jVM6G_ge.png",
    itemId: "outfit-frayed-tunic",
    variantId: "outfit-frayed-tunic-duskworn",
    profile: "ragged-wrap-tunic",
    appearance: zombieVillager,
  },
] as const;
