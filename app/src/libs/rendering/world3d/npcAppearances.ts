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
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "brown" },
          { slot: "hair", profile: "hair-ponytail", color: "black" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { cloth: "black", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "tunic-26461ceca3",
            color: "red",
            materialColors: {
              cloth: "red",
              metal: "red",
              leather: "red",
              secondary: "red",
              trim: "black",
            },
          },
          { slot: "FACE", profile: "mask", color: "black" },
          { slot: "BELT", profile: "sash", color: "black" },
          {
            slot: "HEAD",
            profile: "headband",
            color: "black",
            materialColors: { secondary: "silver" },
          },
        ],
      },
      files: [
        "Hzww9EQvYURJCmmHx0H26OYrIJuNP1pvSyz29edFtKbngjRc",
        "Hzww9EQvYURJHoa5isQvYURJhgs76VZtf9wxpMa13Cq0iOnr",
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
          { slot: "legs", profile: "pants", color: "blue" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { cloth: "black", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "tunic-43ca6c36b9",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              secondary: "black",
              wraps: "blue",
            },
          },
          { slot: "BELT", profile: "sash", color: "black" },
          { slot: "HAND", profile: "gloves", color: "black" },
        ],
      },
      files: ["Hzww9EQvYURJFz3mToG2iOewJtjGzvNcmEX3TBnoSfMDZPH4"],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-soft", color: "light", eyes: "brown" },
          { slot: "hair", profile: "hair-ponytail", color: "black" },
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
            color: "blue",
            materialColors: {
              cloth: "blue",
              metal: "blue",
              leather: "blue",
              secondary: "blue",
              trim: "black",
            },
          },
          { slot: "NECKLACE", profile: "scarf", color: "blue" },
          { slot: "BELT", profile: "sash", color: "black" },
          {
            slot: "HEAD",
            profile: "headband",
            color: "black",
            materialColors: { secondary: "silver" },
          },
        ],
      },
      files: ["Hzww9EQvYURJjrfOTQe4XzPI8f1v96qBot0Q3wsUp2nxu7SM"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "brown" },
          { slot: "hair", profile: "hairstyle-8ce97878bc", color: "brown" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { cloth: "black", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "tunic-43ca6c36b9",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              secondary: "black",
              trim: "black",
            },
          },
          { slot: "NECKLACE", profile: "scarf", color: "red" },
          { slot: "BELT", profile: "sash", color: "brown" },
          { slot: "HAND", profile: "gloves", color: "black" },
        ],
      },
      files: ["Hzww9EQvYURJOyy9xQVHevxIThUauQkGJEBY3D2cPqy8f5sp"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "brown" },
          { slot: "hair", profile: "hair-ponytail", color: "black" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { cloth: "black", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "tunic-322d8c739b",
            color: "green",
            materialColors: {
              cloth: "green",
              metal: "green",
              leather: "green",
              secondary: "green",
              trim: "black",
            },
          },
          { slot: "BELT", profile: "sash", color: "brown" },
          {
            slot: "HEAD",
            profile: "headband",
            color: "red",
            materialColors: { secondary: "black" },
          },
          {
            slot: "HAND_1",
            profile: "bow-recurve-01",
            color: "brown",
            materialColors: { wood: "brown", metal: "black", trim: "black" },
          },
        ],
      },
      files: ["Hzww9EQvYURJUWiiuGPILCIhwPniJ69VxpvAbTDWkOyGzS8r"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "brown" },
          { slot: "hair", profile: "hairstyle-fc1d81d2e1", color: "brown" },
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
            color: "red",
            materialColors: {
              cloth: "red",
              metal: "red",
              leather: "red",
              secondary: "red",
              trim: "black",
            },
          },
          { slot: "NECKLACE", profile: "scarf", color: "red" },
          { slot: "BELT", profile: "sash", color: "yellow" },
          { slot: "BACK", profile: "backwear-a82035900a", color: "red" },
        ],
      },
      files: ["Hzww9EQvYURJUWvGOYUILCIhwPniJ69VxpvAbTDWkOyGzS8r"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "brown" },
          { slot: "hair", profile: "hair-ponytail", color: "green" },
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
            color: "green",
            materialColors: {
              cloth: "green",
              metal: "green",
              leather: "green",
              secondary: "green",
              trim: "black",
            },
          },
          { slot: "BELT", profile: "sash", color: "green" },
          {
            slot: "BACK",
            profile: "backwear-0592743168",
            color: "red",
            materialColors: {
              cloth: "red",
              leather: "brown",
              metal: "black",
              secondary: "red",
              trim: "black",
            },
          },
        ],
      },
      files: ["Hzww9EQvYURJQDFel1jhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "brown" },
          { slot: "hair", profile: "hair-messy", color: "green" },
          { slot: "legs", profile: "pants", color: "white" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { cloth: "black", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "tunic-ef1ffdc9ab",
            color: "green",
            materialColors: {
              cloth: "green",
              metal: "green",
              leather: "green",
              secondary: "green",
              trim: "black",
            },
          },
          { slot: "NECKLACE", profile: "scarf", color: "white" },
          { slot: "BELT", profile: "sash", color: "green" },
        ],
      },
      files: ["Hzww9EQvYURJUWX1a0ILCIhwPniJ69VxpvAbTDWkOyGzS8rM"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "brown" },
          { slot: "hair", profile: "hair-short", color: "black" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { cloth: "black", leather: "black", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "tunic-aad010a02b",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "gray",
              leather: "black",
              secondary: "black",
              trim: "black",
            },
          },
          { slot: "HEAD", profile: "hood", color: "black" },
          { slot: "FACE", profile: "mask", color: "black" },
          { slot: "BELT", profile: "sash", color: "red" },
          { slot: "BACK", profile: "backwear-a82035900a", color: "black" },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: { metal: "silver", leather: "black", trim: "gray" },
          },
        ],
      },
      files: ["061acfd1-d3c6-4cf7-b055-46483e03b4c4-9b12xj.png"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "blue" },
          { slot: "hair", profile: "hairstyle-0f0698794a", color: "white" },
          { slot: "legs", profile: "trousers-2d0d87cf7a", color: "white" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { cloth: "black", leather: "black", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "tunic-7115ecdb31",
            color: "white",
            materialColors: {
              cloth: "white",
              metal: "gray",
              leather: "white",
              secondary: "white",
              trim: "black",
            },
          },
          { slot: "BELT", profile: "sash", color: "blue" },
          {
            slot: "HAND_1",
            profile: "weapon-428138924b",
            color: "silver",
            materialColors: {
              metal: "silver",
              wood: "brown",
              leather: "brown",
              trim: "gray",
              cloth: "blue",
            },
          },
        ],
      },
      files: ["Hzww9EQvYURJ6sTnvrDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "brown" },
          { slot: "hair", profile: "hair-short", color: "black" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { cloth: "black", leather: "black", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "tunic-26461ceca3",
            color: "gray",
            materialColors: {
              cloth: "gray",
              metal: "gray",
              leather: "gray",
              secondary: "gray",
              trim: "black",
            },
          },
          { slot: "HEAD", profile: "hood", color: "gray" },
          { slot: "FACE", profile: "mask", color: "gray" },
          { slot: "NECKLACE", profile: "scarf", color: "gray" },
          { slot: "BELT", profile: "sash", color: "black" },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "silver",
            materialColors: { metal: "silver", leather: "black", trim: "gray" },
          },
        ],
      },
      files: ["Hzww9EQvYURJG3ShUARfoVrha0LP4mAS5KM7wtiZbUNXJxdC"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "blue" },
          { slot: "hair", profile: "hairstyle-484f0b39fa", color: "gray" },
          { slot: "legs", profile: "trousers-ad6ea0e22b", color: "blue" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { cloth: "black", leather: "black", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "tunic-b1349c4030",
            color: "blue",
            materialColors: {
              cloth: "blue",
              metal: "gray",
              leather: "blue",
              secondary: "blue",
              trim: "black",
            },
          },
          { slot: "BELT", profile: "sash", color: "gray" },
          { slot: "HAND", profile: "gloves", color: "blue" },
        ],
      },
      files: ["Hzww9EQvYURJpHUDxtbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-soft", color: "light", eyes: "red" },
          { slot: "hair", profile: "hairstyle-0f0698794a", color: "white" },
          { slot: "legs", profile: "trousers-b7f297d1f5", color: "white" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { cloth: "black", leather: "black", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "tunic-7115ecdb31",
            color: "white",
            materialColors: {
              cloth: "white",
              metal: "gray",
              leather: "white",
              secondary: "white",
              trim: "black",
            },
          },
          { slot: "BELT", profile: "sash", color: "black" },
          {
            slot: "HAND_1",
            profile: "paired-katana",
            color: "silver",
            materialColors: { metal: "silver", leather: "black", trim: "gray" },
          },
        ],
      },
      files: ["Hzww9EQvYURJQNreYGjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "brown" },
          { slot: "hair", profile: "hairstyle-8ce97878bc", color: "black" },
          { slot: "legs", profile: "trousers-21e129b314", color: "brown" },
          {
            slot: "feet",
            profile: "sandals",
            color: "brown",
            materialColors: { cloth: "brown", leather: "brown", secondary: "brown" },
          },
          {
            slot: "CHEST",
            profile: "tunic-08a834ade5",
            color: "brown",
            materialColors: {
              cloth: "brown",
              metal: "gray",
              leather: "brown",
              secondary: "brown",
              trim: "black",
            },
          },
          { slot: "bandana", profile: "bandana", color: "green" },
          { slot: "BELT", profile: "sash", color: "brown" },
        ],
      },
      files: ["Hzww9EQvYURJv4LkhhEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "light",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "light",
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
          },
          {
            slot: "feet",
            profile: "sandals",
            color: "brown",
          },
          {
            slot: "CHEST",
            profile: "tunic-97a397650b",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              leather: "brown",
            },
          },
          {
            slot: "LEGS",
            profile: "trousers-71d114960b",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              leather: "brown",
            },
          },
          {
            slot: "FEET",
            profile: "shoes-253094259c",
            color: "gray",
            materialColors: {
              cloth: "gray",
              leather: "brown",
            },
          },
          {
            slot: "HAND",
            profile: "gloves-afa57ce331",
            color: "gray",
            materialColors: {
              cloth: "gray",
              leather: "brown",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-85d99e4047",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "gold",
            },
          },
          {
            slot: "HAND_1",
            profile: "flail",
            color: "gray",
            materialColors: {
              metal: "gray",
              secondary: "brown",
            },
          },
          {
            slot: "HAND_2",
            profile: "weapon-f6936f8769",
            color: "gray",
            mirror: true,
            materialColors: {
              cloth: "gray",
              metal: "gold",
              trim: "gold",
              leather: "brown",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "shoulders-7b45e90b73",
            color: "gray",
            materialColors: {
              cloth: "gray",
              leather: "gray",
            },
          },
          {
            slot: "MASK",
            profile: "mask",
            color: "gray",
          },
        ],
      },
      files: ["Hzww9EQvYURJQNsgUGjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "light",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "light",
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
          },
          {
            slot: "feet",
            profile: "sandals",
            color: "brown",
          },
          {
            slot: "CHEST",
            profile: "tunic-26461ceca3",
            color: "gray",
            materialColors: {
              cloth: "black",
              leather: "brown",
              secondary: "black",
            },
          },
          {
            slot: "LEGS",
            profile: "trousers-dc67cb83f6",
            color: "gray",
            materialColors: {
              cloth: "black",
              leather: "gold",
              secondary: "black",
            },
          },
          {
            slot: "FEET",
            profile: "shoes-eee79e3fc1",
            color: "gray",
            materialColors: {
              cloth: "black",
              leather: "gold",
              secondary: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-85d99e4047",
            color: "gray",
            materialColors: {
              metal: "black",
              trim: "gold",
            },
          },
          {
            slot: "NECKLACE",
            profile: "scarf",
            color: "purple",
            materialColors: {
              cloth: "purple",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {},
          },
          {
            slot: "HAND_1",
            profile: "paired-katana",
            color: "purple",
            materialColors: {
              metal: "purple",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "BELT",
            profile: "belt",
            color: "purple",
            materialColors: {
              cloth: "purple",
            },
          },
          {
            slot: "MASK",
            profile: "mask",
            color: "black",
          },
        ],
      },
      files: ["ai-sprite-20261018-gocAYWKP6NwO3YXFHfPV_-main-60ab311f15ee.webp"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "light",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "light",
            eyes: "red",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "robe",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "red",
              secondary: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-5c7f7cc8ec",
            color: "red",
            materialColors: {
              cloth: "black",
              secondary: "red",
              leather: "red",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "red",
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {},
          },
          {
            slot: "HAND_1",
            profile: "elemental-staff",
            color: "orange",
            materialColors: {
              wood: "brown",
              metal: "gold",
              cloth: "orange",
              secondary: "yellow",
            },
          },
          {
            slot: "FACE",
            profile: "hood-sack",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
        ],
      },
      files: [
        "Hzww9EQvYURJ2rVyuJnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8",
        "Hzww9EQvYURJYiZTrMOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d",
        "Hzww9EQvYURJzutuUjlemvaQu94EYJs8HpxVzofny6iPtbgC",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "light",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "light",
            eyes: "red",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
            },
          },
          {
            slot: "LEGS",
            profile: "trousers-2d0d87cf7a",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "red",
              secondary: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "tunic-ddb2c12959",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "red",
              secondary: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-1937fffde3",
            color: "red",
            materialColors: {
              cloth: "black",
              secondary: "red",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "red",
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {},
          },
          {
            slot: "HAND_1",
            profile: "elemental-staff",
            color: "orange",
            materialColors: {
              wood: "brown",
              metal: "gold",
              cloth: "orange",
              secondary: "yellow",
            },
          },
          {
            slot: "FACE",
            profile: "hood-sack",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
        ],
      },
      files: [
        "Hzww9EQvYURJeCmP948yV3OvUJQExAi0bGoIZDF74LqSnHRd",
        "Hzww9EQvYURJrJzcGqhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "light",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "light",
            eyes: "blue",
          },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
            materialColors: {},
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
            },
          },
          {
            slot: "hair",
            profile: "hairstyle-5e22ec20ef",
            color: "blue",
          },
          {
            slot: "CHEST",
            profile: "tunic-499b33e637",
            color: "blue",
            materialColors: {
              cloth: "blue",
              leather: "black",
              secondary: "blue",
            },
          },
          {
            slot: "LEGS",
            profile: "trousers-dc67cb83f6",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              leather: "white",
            },
          },
          {
            slot: "HAND",
            profile: "gloves-25562ed69d",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              leather: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "shoulders-41990342d7",
            color: "white",
            materialColors: {
              cloth: "white",
              leather: "black",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "gold",
            materialColors: {},
          },
        ],
      },
      files: ["Hzww9EQvYURJ8BzIa3Ykkp45TvAnoIBa0rtCf1lbyXYjVKQ2"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "light",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "light",
            eyes: "blue",
          },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
            materialColors: {},
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "tunic-499b33e637",
            color: "white",
            materialColors: {
              cloth: "blue",
              secondary: "white",
              leather: "blue",
            },
          },
          {
            slot: "LEGS",
            profile: "trousers-4469958937",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              leather: "blue",
            },
          },
          {
            slot: "FEET",
            profile: "shoes-9c8907d1e0",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "blue",
              leather: "blue",
            },
          },
          {
            slot: "HAND",
            profile: "gloves-25562ed69d",
            color: "white",
            materialColors: {
              cloth: "blue",
              secondary: "white",
              leather: "blue",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "shoulders-41990342d7",
            color: "white",
            materialColors: {
              cloth: "blue",
              leather: "blue",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-5eefabeac6",
            color: "white",
            materialColors: {
              metal: "white",
            },
          },
          {
            slot: "FACE",
            profile: "hood-sack",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "weapon-9e3394c8c1",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "blue",
              leather: "blue",
            },
          },
        ],
      },
      files: ["Hzww9EQvYURJhItWPDMfUBdnwAX5LTajlNc4mrgzi0RJtqpM"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "light",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "light",
            eyes: "red",
          },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
            materialColors: {},
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "tunic-499b33e637",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "red",
            },
          },
          {
            slot: "LEGS",
            profile: "trousers-dc67cb83f6",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
            },
          },
          {
            slot: "FEET",
            profile: "shoes-731f9d5ace",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "gloves-9c4435c2dd",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "shoulders-90ddb9d770",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "red",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-1477253d20",
            color: "black",
            materialColors: {
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "FACE",
            profile: "hood-sack",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "great-katana",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "BELT",
            profile: "belt",
            color: "black",
            materialColors: {
              cloth: "red",
            },
          },
        ],
      },
      files: ["Hzww9EQvYURJdwDwY0P62PI3ciLaYzgVX8FopBADxSrGmvQl"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "light",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "light",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hairstyle-4b31ae03a3",
            color: "brown",
          },
          {
            slot: "CHEST",
            profile: "tunic-7115ecdb31",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              leather: "brown",
            },
          },
          {
            slot: "LEGS",
            profile: "trousers-023b82a0ad",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              leather: "black",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "brown",
          },
        ],
      },
      files: ["Hzww9EQvYURJtxNzH9GUYJDfpFXWm3nrcPluEtIZqyLkaSV1"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "light",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "light",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hairstyle-8ce97878bc",
            color: "black",
          },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "gray",
            },
          },
          {
            slot: "CHEST",
            profile: "tunic-499b33e637",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
            },
          },
          {
            slot: "LEGS",
            profile: "trousers-dc67cb83f6",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "gloves-25562ed69d",
            color: "black",
            materialColors: {
              cloth: "gray",
              secondary: "black",
              leather: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "shoulders-41990342d7",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
            },
          },
          {
            slot: "FACE",
            profile: "facewear-17ed62eb8d",
            color: "white",
            materialColors: {
              cloth: "white",
              leather: "black",
              secondary: "black",
            },
          },
          {
            slot: "NECKLACE",
            profile: "neck-wrap",
            color: "wine",
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "black",
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
            },
          },
        ],
      },
      files: ["Hzww9EQvYURJVRemPkOF2veAXohUuE59nTQHRJIYjtiG18aF"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "light",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "light",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hairstyle-484f0b39fa",
            color: "brown",
          },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "tunic-499b33e637",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              leather: "black",
            },
          },
          {
            slot: "LEGS",
            profile: "trousers-8e1879c02a",
            color: "brown",
            materialColors: {
              cloth: "brown",
              leather: "black",
              secondary: "brown",
            },
          },
          {
            slot: "HAND",
            profile: "gloves-9c4435c2dd",
            color: "brown",
            materialColors: {
              leather: "brown",
              cloth: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "shoulders-4844969b1d",
            color: "brown",
            materialColors: {
              cloth: "brown",
              leather: "black",
              secondary: "brown",
            },
          },
          {
            slot: "bandana",
            profile: "headband",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "black",
            },
          },
          {
            slot: "BELT",
            profile: "belt",
            color: "brown",
            materialColors: {},
          },
          {
            slot: "beard",
            profile: "beard-stubble",
            color: "brown",
          },
          {
            slot: "BACK",
            profile: "back-polearm",
            color: "brown",
            materialColors: {
              metal: "brown",
              trim: "black",
            },
          },
        ],
      },
      files: ["Hzww9EQvYURJvWQ2jpEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "light",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "light",
            eyes: "red",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
            },
          },
          {
            slot: "LEGS",
            profile: "pants",
            color: "black",
            materialColors: {},
          },
          {
            slot: "CHEST",
            profile: "tunic-26461ceca3",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "red",
              secondary: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-43568c5d3f",
            color: "red",
            materialColors: {
              cloth: "black",
              secondary: "red",
              leather: "red",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "red",
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {},
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "black",
            materialColors: {
              metal: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "FACE",
            profile: "hood-sack",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
          {
            slot: "AURA",
            profile: "flame-aura",
            color: "orange",
            materialColors: {
              cloth: "orange",
              secondary: "yellow",
            },
          },
          {
            slot: "EYES",
            profile: "glowing-eyes",
            color: "red",
          },
        ],
      },
      files: ["Hzww9EQvYURJuJlo2UCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "shadow-body",
            color: "shadow",
          },
          {
            slot: "head",
            profile: "shadow-head",
            color: "shadow",
          },
          {
            slot: "AURA",
            profile: "flame-aura",
            color: "blue",
            materialColors: {
              cloth: "ice",
              secondary: "ice-core",
            },
          },
        ],
      },
      files: ["Hzww9EQvYURJnd9XELmojJ0EqeDCvBrNmZaXVdY97gSpOWiA"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "light",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "light",
            eyes: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "wind-robe",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "wind",
              secondary: "black",
              gem: "wind-mark",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-1937fffde3",
            color: "green",
            materialColors: {
              cloth: "green",
              secondary: "black",
            },
          },
          {
            slot: "MASK",
            profile: "mask",
            color: "black",
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "green",
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {},
          },
          {
            slot: "BACK",
            profile: "wind-mantle",
            color: "wind",
            materialColors: {
              cloth: "wind",
              secondary: "wind-mark",
              trim: "wind-edge",
            },
          },
        ],
      },
      files: ["Hzww9EQvYURJ73xeseXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "light",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "light",
            eyes: "red",
          },
          {
            slot: "feet",
            profile: "sandals",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "red",
              trim: "red",
            },
          },
          {
            slot: "HAIR",
            profile: "hair-flowing",
            color: "black",
          },
          {
            slot: "HORNS",
            profile: "pact-horns",
            color: "black",
            materialColors: {
              metal: "black",
              secondary: "red",
            },
          },
          {
            slot: "EYES",
            profile: "glowing-eyes",
            color: "red",
            materialColors: {
              gem: "red",
            },
          },
          {
            slot: "AURA",
            profile: "crimson-aura",
            color: "crimson",
            materialColors: {
              cloth: "crimson",
              secondary: "crimson-core",
            },
          },
        ],
      },
      files: ["Hzww9EQvYURJawRpwPYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "black" },
          { slot: "hair", profile: "hair-short", color: "black" },
          { slot: "legs", profile: "pants", color: "blue" },
          {
            slot: "feet",
            profile: "boots",
            color: "white",
            materialColors: { cloth: "white", secondary: "red" },
          },
          {
            slot: "HEAD",
            profile: "court-tricorn",
            color: "court-red",
            materialColors: { cloth: "court-red", secondary: "white", trim: "gold" },
          },
          { slot: "HAND", profile: "gloves", color: "white" },
          {
            slot: "STAFF",
            profile: "jewel-staff",
            color: "court-purple",
            materialColors: {
              wood: "court-purple",
              gem: "court-purple",
              metal: "gold",
              cloth: "court-blue",
            },
          },
          {
            slot: "CHEST",
            profile: "court-coat",
            color: "court-purple",
            materialColors: {
              cloth: "court-purple",
              secondary: "white",
              leather: "court-red",
              trim: "gold",
            },
          },
        ],
      },
      files: ["Hzww9EQvYURJ2HWlrxcnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b"],
    },
    ...[
      {
        file: "Hzww9EQvYURJQTnB4kjhzBPya1rwfCIqOTU0cV5xgsMeo3u2",
        cloth: "tide-blue",
        leather: "tide-dark",
      },
      {
        file: "6f97b680-fc1b-4e9d-b91d-21910e19ab02-j1ku28.webp",
        cloth: "tide-white",
        leather: "tide-blue",
      },
    ].map(({ file, cloth, leather }) => ({
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "blue" },
          { slot: "hair", profile: "hair-short", color: "white" },
          { slot: "feet", profile: "boots", color: "brown" },
          { slot: "beard", profile: "tide-beard", color: "white" },
          {
            slot: "HEAD",
            profile: "tide-aureole",
            color: "tide-blue",
            materialColors: {
              cloth: "tide-blue",
              secondary: "tide-light",
              trim: "tide-gold",
            },
          },
          {
            slot: "HAND_1",
            profile: "tide-trident",
            color: "tide-blue",
            materialColors: {
              wood: "tide-dark",
              metal: "silver",
              trim: "tide-gold",
              gem: "tide-light",
            },
          },
          {
            slot: "CHEST",
            profile: "tide-robe",
            color: cloth,
            materialColors: {
              cloth,
              secondary: "tide-light",
              trim: "tide-gold",
              leather,
            },
          },
        ],
      } satisfies SpriteAppearance,
      files: [file],
    })),
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "brown" },
          { slot: "hair", profile: "hair-messy", color: "black" },
          { slot: "legs", profile: "pants", color: "black" },
          { slot: "feet", profile: "boots", color: "black" },
          {
            slot: "CHEST",
            profile: "reed-coat",
            color: "reed",
            materialColors: {
              secondary: "reed-dark",
              trim: "reed-edge",
            },
          },
          {
            slot: "HAND_1",
            profile: "bamboo-flute",
            color: "bamboo",
            materialColors: {
              trim: "binding",
              secondary: "bore",
            },
          },
          {
            slot: "accessory-1",
            profile: "hip-gourd",
            color: "gourd",
            materialColors: {
              trim: "cord",
              cloth: "tassel",
            },
          },
        ],
      },
      files: ["Hzww9EQvYURJQPyaAVjhzBPya1rwfCIqOTU0cV5xgsMeo3u2"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "black" },
          { slot: "head", profile: "head-hard", color: "black", eyes: "red" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { leather: "black", secondary: "black", trim: "black" },
          },
          { slot: "HAND", profile: "gloves", color: "black" },
          {
            slot: "HEAD",
            profile: "cinder-cowl",
            color: "cinder",
            materialColors: { leather: "void", trim: "ember-edge", gem: "ember" },
          },
          {
            slot: "CHEST",
            profile: "cinder-mail",
            color: "cinder",
            materialColors: {
              metal: "cinder-iron",
              leather: "cinder",
              trim: "ember-edge",
              gem: "ember",
            },
          },
          {
            slot: "HAND_1",
            profile: "cinder-sabre",
            color: "cinder-iron",
            materialColors: { leather: "charcoal", trim: "cinder-iron", gem: "ember" },
          },
        ],
      },
      files: ["Hzww9EQvYURJ4pHKQYlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "ember-body", color: "ember-skin" },
          {
            slot: "HEAD",
            profile: "ember-crown",
            color: "ember-skin",
            materialColors: {
              metal: "ember-skin",
              cloth: "oxblood",
              trim: "ember-skin",
              gem: "flame",
              secondary: "flame-core",
              leather: "mane",
            },
          },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
            materialColors: { cloth: "black", secondary: "black", leather: "black" },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { leather: "black", trim: "black" },
          },
          {
            slot: "CHEST",
            profile: "ember-raiment",
            color: "oxblood",
            materialColors: { leather: "soot", trim: "oxblood", metal: "brass" },
          },
          {
            slot: "HAND_1",
            profile: "ember-cleaver",
            color: "silver",
            materialColors: { metal: "silver", leather: "black", trim: "gold" },
          },
        ],
      },
      files: ["Hzww9EQvYURJEl5yapLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "magma-body", color: "original" }],
      },
      files: ["184710dd-a52e-4a52-93d6-39dcab9c1012-3opsc9.webp"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "guard-body", color: "moss" },
          {
            slot: "head",
            profile: "guard-head",
            color: "moss",
            eyes: "yellow",
            materialColors: { trim: "ivory" },
          },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
            materialColors: { cloth: "black", leather: "brown", secondary: "black" },
          },
          ...(
            [
              ["CHEST", "plate"],
              ["ARMS", "armarmour"],
              ["LEGS", "legarmour"],
              ["feet", "footarmour"],
            ] as const
          ).map(([slot, profile]) => ({
            slot,
            profile,
            color: "black",
            materialColors: {
              metal: "black",
              leather: "brown",
              cloth: "black",
              trim: "black",
              gem: "black",
            },
          })),
          {
            slot: "BACK",
            profile: "guard-cowl",
            color: "umber",
            materialColors: { cloth: "umber", secondary: "lining" },
          },
        ],
      },
      files: ["Hzww9EQvYURJEVd7ueLfKL5D7TAFe29bymSaPCIQ846MdzGg"],
    },
  ];
