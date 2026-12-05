import type { SpriteAppearance } from "@/validators/characterSprites";

/** Native outfits bind only distinct authored NPC media; shared account avatars remain unclaimed. */
export const worldNpcAppearances: { appearance: SpriteAppearance; files: string[] }[] =
  [
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "brown" },
          { slot: "hair", profile: "hairstyle-8ce97878bc", color: "black" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { cloth: "black", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "tunic-aad010a02b",
            color: "black",
            materialColors: { cloth: "black", leather: "black", secondary: "black" },
          },
          {
            slot: "BACK",
            profile: "backwear-a82035900a",
            color: "black",
            materialColors: { cloth: "black", leather: "black", secondary: "black" },
          },
          { slot: "NECKLACE", profile: "scarf", color: "red" },
          {
            slot: "bandana",
            profile: "headband",
            color: "black",
            materialColors: { cloth: "black", secondary: "gray" },
          },
          { slot: "BELT", profile: "sash", color: "brown" },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: { metal: "silver", leather: "black", trim: "gray" },
          },
        ],
      },
      files: ["Hzww9EQvYURJ0ScE6E1grYldRWJcD6vE10SjNsXHeA9pVMfQ"],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-soft", color: "light", eyes: "brown" },
          { slot: "hair", profile: "hairstyle-17b4801af2", color: "black" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { cloth: "black", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "tunic-ef1ffdc9ab",
            color: "black",
            materialColors: { cloth: "black", leather: "black", secondary: "black" },
          },
          { slot: "NECKLACE", profile: "scarf", color: "black" },
          { slot: "BELT", profile: "sash", color: "black" },
          {
            slot: "BACK",
            profile: "backwear-a82035900a",
            color: "black",
            materialColors: { cloth: "black", leather: "black", secondary: "black" },
          },
        ],
      },
      files: ["Hzww9EQvYURJ2HlPwhynMXlcRpYmJ5do0zKw4Qx6PVEtBa9b"],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-soft", color: "light", eyes: "brown" },
          { slot: "hair", profile: "hair-short", color: "black" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { cloth: "black", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "tunic-aad010a02b",
            color: "black",
            materialColors: { cloth: "black", leather: "black", secondary: "black" },
          },
          { slot: "bandana", profile: "headwear-54ce832f68", color: "black" },
          { slot: "NECKLACE", profile: "scarf", color: "orange" },
          { slot: "BELT", profile: "sash", color: "brown" },
          {
            slot: "HAND_1",
            profile: "paired-katana",
            color: "silver",
            materialColors: { metal: "silver", leather: "black", trim: "gray" },
          },
          {
            slot: "bandana",
            profile: "headband",
            color: "black",
            materialColors: { cloth: "black", secondary: "gray" },
          },
        ],
      },
      files: [
        "Hzww9EQvYURJHzcxhkQvYURJhgs76VZtf9wxpMa13Cq0iOnr",
        "Hzww9EQvYURJtxxDnnmUYJDfpFXWm3nrcPluEtIZqyLkaSV1",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "brown" },
          { slot: "hair", profile: "hair-short", color: "black" },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
            materialColors: { cloth: "black", leather: "green", secondary: "black" },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "red",
            materialColors: { cloth: "red", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "tunic-aad010a02b",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "green",
              secondary: "green",
              wraps: "red",
            },
          },
          {
            slot: "bandana",
            profile: "headband",
            color: "red",
            materialColors: { cloth: "red", secondary: "gray" },
          },
          { slot: "BELT", profile: "sash", color: "red" },
          { slot: "FACE", profile: "mask", color: "green" },
        ],
      },
      files: ["Hzww9EQvYURJUTnubyILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
    },
  ];
