import type { ItemSlot } from "@/drizzle/constants";
import type { SpriteAppearance } from "@/validators/characterSprites";

/** Native outfits bind only distinct authored NPC media; shared account avatars remain unclaimed. */
export type WorldNpcOutfit = {
  files: string[];
  appearance: SpriteAppearance;
  equipmentSlots?: ItemSlot[];
};
const radiantOutfit = (divine: boolean): SpriteAppearance => ({
  version: 1,
  body: "female",
  layers: [
    {
      slot: "body",
      profile: "body",
      color: "ivory",
    },
    {
      slot: "head",
      profile: "head-soft",
      color: "ivory",
      eyes: "brown",
    },
    {
      slot: "hair",
      profile: "hair-wavy",
      color: "gray",
    },
    {
      slot: "legs",
      profile: "loose-training-trousers",
      color: "purple",
    },
    {
      slot: "feet",
      profile: "boots",
      color: "purple",
    },
    {
      slot: "CHEST",
      profile: "ceremonial-wrap",
      color: divine ? "white" : "purple",
      materialColors: {
        cloth: divine ? "white" : "purple",
        secondary: "white",
        trim: "gold",
        leather: "gold",
      },
    },
    {
      slot: "HEAD",
      profile: "radiant-wheel",
      color: "gold",
      materialColors: {
        metal: "gold",
        secondary: "purple",
      },
    },
    {
      slot: "HAND_2",
      profile: "ceremonial-lantern",
      color: "gold",
      mirror: true,
      materialColors: {
        metal: "gold",
        trim: "gold",
        gem: "purple",
      },
    },
  ],
});

const crownholdOutfit = (role: "sealbearer" | "herald" | "watch"): SpriteAppearance => {
  const herald = role === "herald";
  const sealbearer = role === "sealbearer";
  const appearance: SpriteAppearance = {
    version: 1,
    body: "male",
    layers: [
      { slot: "body", profile: "shadow-body", color: "shadow" },
      { slot: "head", profile: "shadow-head", color: "shadow", eyes: "blue" },
      {
        slot: "legs",
        profile: "loose-training-trousers",
        color: "black",
        materialColors: {
          cloth: "black",
          secondary: "black",
          trim: "black",
          leather: "black",
        },
      },
      {
        slot: "feet",
        profile: "boots",
        color: "black",
        materialColors: {
          cloth: "black",
          secondary: "black",
          trim: "black",
          leather: "black",
        },
      },
      { slot: "HAND", profile: "gloves", color: "black" },
      sealbearer
        ? {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "blue",
            materialColors: {
              cloth: "blue",
              metal: "gray",
              trim: "silver",
              secondary: "black",
              leather: "black",
            },
          }
        : {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "black",
              leather: "black",
              secondary: "black",
              gem: "black",
            },
          },
      { slot: "FACE", profile: "mask", color: "black" },
      {
        slot: "CHEST",
        profile: "sleeved-segmented-cuirass",
        color: "black",
        materialColors: {
          cloth: "black",
          secondary: "black",
          leather: "brown",
          metal: "brown",
          trim: "gold",
        },
      },
      {
        slot: "SASH",
        profile: "ragged-guard-sash",
        color: "blue",
        materialColors: {
          cloth: "blue",
          secondary: "blue",
          trim: "black",
          metal: "black",
          wood: "black",
          leather: "black",
        },
      },
      {
        slot: "NECKLACE",
        profile: "scarf",
        color: "blue",
        materialColors: { cloth: "blue", secondary: "black", trim: "blue" },
      },
      {
        slot: "FOREARMS",
        profile: "wrapped-forearm-plates",
        color: "black",
        materialColors: {
          cloth: "black",
          metal: "black",
          leather: "black",
          trim: "gray",
        },
      },
      {
        slot: "SHINS",
        profile: "bound-shin-guards",
        color: "black",
        materialColors: {
          cloth: "black",
          metal: "black",
          leather: "black",
          trim: "gray",
        },
      },
      herald
        ? { slot: "EYES", profile: "glowing-eyes", color: "yellow" }
        : {
            slot: "EYES",
            profile: "glowing-eyes",
            color: "blue",
            materialColors: { cloth: "blue" },
          },
    ],
  };
  if (herald)
    appearance.layers.push({
      slot: "BACK",
      profile: "ragged-serpent-cloak",
      color: "black",
      materialColors: { cloth: "black", secondary: "blue", trim: "gray" },
    });
  else
    appearance.layers.push(
      {
        slot: "SCARF",
        profile: "long-field-scarf",
        color: "blue",
        materialColors: {
          cloth: "blue",
          secondary: "blue",
          trim: "blue",
          leather: "blue",
        },
      },
      {
        slot: "SHOULDERS",
        profile: "left-lapped-pauldron",
        color: "blue",
        materialColors: {
          metal: "blue",
          trim: "silver",
          leather: "black",
          cloth: "black",
        },
      },
    );
  if (sealbearer)
    appearance.layers.push({
      slot: "HAND_2",
      profile: "seal-card-fan",
      color: "blue",
      materialColors: { cloth: "blue", trim: "silver", leather: "black" },
      mirror: true,
    });
  return appearance;
};

const spiralOutfit = (tone: "black" | "brown"): SpriteAppearance => ({
  version: 1,
  body: "male",
  layers: [
    { slot: "body", profile: "body", color: "light" },
    { slot: "head", profile: "head-hard", color: "light", eyes: "black" },
    {
      slot: "legs",
      profile: "loose-training-trousers",
      color: "black",
      materialColors: {
        cloth: "black",
        secondary: "black",
        trim: "black",
        leather: "black",
      },
    },
    {
      slot: "feet",
      profile: "open-toe-training-sandals",
      color: tone,
      materialColors: { cloth: "black", leather: tone, trim: "brown" },
    },
    { slot: "HAND", profile: "fingerless-gloves", color: "black" },
    {
      slot: "HEAD",
      profile: "rounded-hood",
      color: tone,
      materialColors: { cloth: tone, secondary: tone, trim: tone },
    },
    { slot: "FACE", profile: "mask", color: "black" },
    {
      slot: "CHEST",
      profile: "spiral-scout-wrap",
      color: "black",
      materialColors: {
        cloth: "black",
        secondary: "brown",
        trim: "black",
        leather: "brown",
        gem: "gold",
      },
    },
    {
      slot: "FOREARMS",
      profile: "wrapped-forearm-plates",
      color: "brown",
      materialColors: {
        cloth: "gray",
        metal: "brown",
        leather: "black",
        trim: "black",
      },
    },
    {
      slot: "SHINS",
      profile: "bound-shin-guards",
      color: tone,
      materialColors: { cloth: "black", metal: tone, leather: tone },
    },
    {
      slot: "NECKLACE",
      profile: "scarf",
      color: tone,
      materialColors: { cloth: tone, secondary: tone, trim: tone },
    },
  ],
});

const equippedNpcAppearances: WorldNpcOutfit[] = [
  {
    appearance: {
      version: 1,
      body: "male",
      layers: [
        { slot: "body", profile: "body", color: "light" },
        { slot: "head", profile: "head-hard", color: "light", eyes: "red" },
        { slot: "hair", profile: "hair-flowing", color: "white" },
        { slot: "legs", profile: "pants", color: "black" },
        {
          slot: "feet",
          profile: "boots",
          color: "black",
          materialColors: { trim: "gold", leather: "black" },
        },
        {
          slot: "CHEST",
          profile: "ceremonial-wrap",
          color: "black",
          materialColors: {
            cloth: "black",
            secondary: "black",
            trim: "gold",
            leather: "black",
          },
        },
        {
          slot: "FACE",
          profile: "smooth-face-mask",
          color: "white",
          materialColors: { cloth: "white", trim: "red", leather: "black", gem: "red" },
        },
        {
          slot: "HORNS",
          profile: "pact-horns",
          color: "red",
          materialColors: { metal: "red", secondary: "black" },
        },
        { slot: "NECKLACE", profile: "beads", color: "red" },
        {
          slot: "SHOULDERS",
          profile: "field-shoulder-guards",
          color: "black",
          materialColors: {
            metal: "black",
            trim: "gold",
            secondary: "red",
            cloth: "black",
            leather: "black",
          },
        },
        {
          slot: "HAND_1",
          profile: "caged-crystal-staff",
          color: "gold",
          materialColors: { metal: "gold", wood: "black", gem: "red" },
        },
        {
          slot: "WAIST",
          profile: "ragged-guard-sash",
          color: "red",
          materialColors: {
            cloth: "red",
            secondary: "black",
            leather: "red",
            trim: "gold",
          },
        },
      ],
    },
    files: [
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzWyyfGIFZQxhTPKCRS8zq7UrL0mGONAeDwiMv",
      "thumbnail-aE4r5vDvxBbeLpA3xwjzH.png",
    ],
    equipmentSlots: ["WAIST"],
  },
  {
    appearance: {
      version: 1,
      body: "male",
      layers: [
        { slot: "body", profile: "body", color: "light" },
        { slot: "head", profile: "head-hard", color: "light", eyes: "brown" },
        { slot: "hair", profile: "hair-short", color: "black" },
        { slot: "beard", profile: "beard-stubble", color: "black" },
        { slot: "legs", profile: "pants", color: "black" },
        {
          slot: "feet",
          profile: "boots",
          color: "brown",
          materialColors: { leather: "brown", metal: "gray", trim: "black" },
        },
        {
          slot: "CHEST",
          profile: "leather-work-apron",
          color: "black",
          materialColors: {
            cloth: "black",
            secondary: "black",
            leather: "brown",
            trim: "silver",
            gem: "brown",
          },
        },
        {
          slot: "SHOULDERS",
          profile: "left-lapped-pauldron",
          color: "gray",
          materialColors: {
            metal: "gray",
            cloth: "black",
            leather: "black",
            secondary: "black",
            trim: "silver",
          },
        },
        {
          slot: "ARMS",
          profile: "armarmour",
          color: "brown",
          materialColors: {
            cloth: "black",
            leather: "brown",
            metal: "brown",
            trim: "gray",
          },
        },
        { slot: "NECK", profile: "low-neck-wrap", color: "black" },
        {
          slot: "WAIST",
          profile: "sash",
          color: "brown",
          materialColors: {
            cloth: "brown",
            secondary: "black",
            leather: "brown",
            trim: "black",
          },
        },
      ],
    },
    files: [
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIz5ShLwG3k4sAT0ftkQShaR5EpVFJWLueXM6co",
      "thumbnail-9Vc74gDCmLZboby4BRje9.png",
    ],
    equipmentSlots: ["WAIST"],
  },
  {
    appearance: {
      version: 1,
      body: "male",
      layers: [
        { slot: "body", profile: "shadow-body", color: "shadow" },
        { slot: "head", profile: "shadow-head", color: "shadow", eyes: "blue" },
        { slot: "hair", profile: "hair-ponytail", color: "black" },
        {
          slot: "legs",
          profile: "panelled-field-trousers",
          color: "black",
          materialColors: {
            metal: "gray",
            cloth: "black",
            leather: "black",
            secondary: "black",
            trim: "silver",
          },
        },
        {
          slot: "feet",
          profile: "shoes-253094259c",
          color: "black",
          materialColors: {
            metal: "gray",
            cloth: "black",
            leather: "black",
            secondary: "black",
            trim: "silver",
          },
        },
        {
          slot: "CHEST",
          profile: "lapped-guard-cuirass",
          color: "gray",
          materialColors: {
            metal: "gray",
            cloth: "black",
            leather: "black",
            secondary: "black",
            trim: "silver",
          },
        },
        {
          slot: "SHOULDERS",
          profile: "field-shoulder-guards",
          color: "black",
          materialColors: { metal: "black", trim: "gray", cloth: "black" },
        },
        {
          slot: "ARMS",
          profile: "wrapped-forearm-plates",
          color: "gray",
          materialColors: {
            metal: "gray",
            cloth: "black",
            leather: "black",
            secondary: "black",
            trim: "silver",
          },
        },
        {
          slot: "HANDS",
          profile: "gloves-564c192a68",
          color: "black",
          materialColors: {
            metal: "gray",
            cloth: "black",
            leather: "black",
            secondary: "black",
            trim: "silver",
          },
        },
        { slot: "NECK", profile: "low-neck-wrap", color: "black" },
        {
          slot: "BACK",
          profile: "ragged-serpent-cloak",
          color: "black",
          materialColors: { cloth: "black", secondary: "red", trim: "red" },
        },
        {
          slot: "HEAD",
          profile: "ridged-guard-visor",
          color: "gray",
          materialColors: { metal: "gray", trim: "gold", cloth: "black", gem: "red" },
        },
        {
          slot: "WAIST",
          profile: "ragged-guard-sash",
          color: "black",
          materialColors: {
            cloth: "black",
            secondary: "red",
            leather: "red",
            trim: "gray",
          },
        },
      ],
    },
    files: [
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzPdc6U4YLO23pR7lfVXK58YSMqjdWDakGBhJA",
      "thumbnail-ZcnO756FBRnsTIQSimdLt.png",
    ],
    equipmentSlots: ["WAIST"],
  },
];
const maskedGuardOutfit = (
  role: "captain" | "guard" | "lord" | "abbot",
): SpriteAppearance => {
  const abbot = role === "abbot";
  const trim = abbot ? "gold" : "red";
  const sash = role === "guard" ? "black" : trim;
  const cloak = role === "lord" ? "red" : "black";
  const armor = {
    metal: "black",
    cloth: "black",
    leather: "black",
    secondary: "black",
    trim,
  };
  return {
    version: 1,
    body: "male",
    layers: [
      { slot: "body", profile: "shadow-body", color: "shadow" },
      { slot: "head", profile: "shadow-head", color: "shadow", eyes: "blue" },
      ...(abbot || role === "lord"
        ? [{ slot: "hair", profile: "hair-ponytail", color: abbot ? "gray" : "black" }]
        : []),
      {
        slot: "legs",
        profile: "panelled-field-trousers",
        color: "black",
        materialColors: armor,
      },
      {
        slot: "feet",
        profile: "shoes-253094259c",
        color: "black",
        materialColors: armor,
      },
      {
        slot: "CHEST",
        profile: "lapped-guard-cuirass",
        color: "black",
        materialColors: { ...armor, secondary: sash },
      },
      {
        slot: "SHOULDERS",
        profile: "field-shoulder-guards",
        color: "black",
        materialColors: { metal: "black", cloth: "black", trim },
      },
      {
        slot: "ARMS",
        profile: "wrapped-forearm-plates",
        color: "black",
        materialColors: armor,
      },
      {
        slot: "HANDS",
        profile: "gloves-564c192a68",
        color: "black",
        materialColors: armor,
      },
      { slot: "NECK", profile: "low-neck-wrap", color: "black" },
      {
        slot: role === "captain" || role === "guard" ? "WINGS" : "BACK",
        profile: "ragged-serpent-cloak",
        color: cloak,
        materialColors: {
          cloth: cloak,
          secondary: trim,
          trim: role === "guard" ? "red" : "gold",
        },
      },
      {
        slot: "FACE",
        profile: "ridged-guard-visor",
        color: "black",
        materialColors: { gem: trim, trim, cloth: "black", metal: "black" },
      },
      {
        slot: "WAIST",
        profile: "ragged-guard-sash",
        color: sash,
        materialColors: { trim, cloth: sash, leather: "black", secondary: "black" },
      },
      abbot
        ? {
            slot: "HEAD",
            profile: "crown",
            color: "gold",
            materialColors: { metal: "gold", trim: "gold", gem: "white" },
          }
        : { slot: "HEAD", profile: "pact-horns", color: sash },
    ],
  };
};

export const worldNpcAppearances: { appearance: SpriteAppearance; files: string[] }[] =
  [
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "iron-resonator", color: "brown" }],
      },
      files: [
        "content-uA3WLXrH9hNbHAnNkLD6Q.webp",
        "thumbnail-vq39U-L5zfzrJdSBt14js.png",
      ],
    },
    {
      files: ["https://uploadthing.b-cdn.net/f/content-NBVEXpYD8aRhwFof6jq45.webp"],
      appearance: {
        version: 1,
        body: "female",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-soft", color: "light", eyes: "brown" },
          { slot: "hair", profile: "hair-long", color: "purple" },
          {
            slot: "legs",
            profile: "panelled-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              secondary: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { cloth: "black", secondary: "gray" },
          },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "black",
            materialColors: {
              trim: "red",
              cloth: "black",
              leather: "black",
              secondary: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: { cloth: "black" },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              leather: "black",
              metal: "black",
              gem: "black",
              wraps: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              leather: "black",
              metal: "black",
              gem: "red",
              wraps: "red",
            },
          },
          {
            slot: "ITEM_1",
            profile: "field-shoulder-guards",
            color: "red",
            materialColors: { metal: "red", trim: "black" },
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/content-vbeLKbGzdqybYdzHXB43D.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-IBM5hfJqf25q2mkxeOIs1.png",
      ],
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "ivory" },
          { slot: "head", profile: "head-hard", color: "ivory", eyes: "brown" },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              trim: "black",
              cloth: "black",
              leather: "black",
              secondary: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "silver",
            materialColors: { trim: "blue", metal: "silver" },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "plate",
            color: "silver",
            materialColors: {
              metal: "silver",
              cloth: "black",
              gem: "blue",
              leather: "black",
              trim: "blue",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "silver",
            materialColors: {
              metal: "silver",
              cloth: "gray",
              leather: "gray",
              trim: "gold",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "silver",
            materialColors: {
              cloth: "silver",
              secondary: "silver",
              trim: "gold",
              leather: "black",
              metal: "gray",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "silver",
            materialColors: { metal: "silver", leather: "black", trim: "gold" },
          },
          {
            slot: "HEAD",
            profile: "headwear-6c7ff7217b",
            color: "silver",
            materialColors: { trim: "blue", cloth: "blue", metal: "silver" },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "silver",
              leather: "blue",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "silver",
            materialColors: {
              cloth: "silver",
              trim: "silver",
              leather: "black",
              gem: "blue",
            },
          },
          {
            slot: "HAND_1",
            profile: "bell-hammer",
            color: "silver",
            materialColors: {
              wood: "black",
              metal: "silver",
              trim: "gold",
              gem: "resonance",
            },
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/content-FXT177HCfitw5HcwRPNGs.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-XbcuO6HfiX-wEATHqyNJk.png",
      ],
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "olive" },
          { slot: "head", profile: "head-soft", color: "olive", eyes: "brown" },
          {
            slot: "HEAD",
            profile: "watch-coif",
            color: "black",
            materialColors: { cloth: "black", secondary: "black", trim: "gold" },
          },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
            materialColors: {
              trim: "black",
              cloth: "black",
              leather: "black",
              secondary: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              trim: "black",
              cloth: "black",
              leather: "black",
              secondary: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "court-coat",
            color: "black",
            materialColors: {
              trim: "gold",
              cloth: "black",
              leather: "black",
              secondary: "black",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "white",
            materialColors: {
              cloth: "white",
              trim: "gold",
              leather: "black",
              gem: "green",
            },
          },
          {
            slot: "HAND_1",
            profile: "resonance-fork",
            color: "silver",
            materialColors: {
              wood: "black",
              metal: "silver",
              trim: "gold",
              gem: "resonance",
            },
          },
        ],
      },
    },
    ...equippedNpcAppearances,
    {
      files: ["nhCBiKL9j_K2_a53BLpnL.png", "thumbnail-sFsXKkXBcfLmYY8Qfnl1z.png"],
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "ivory" },
          { slot: "head", profile: "head-round", color: "ivory", eyes: "green" },
          { slot: "hair", profile: "hair-pixie", color: "yellow" },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "brown",
            materialColors: {
              trim: "gold",
              cloth: "brown",
              leather: "black",
              secondary: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "brown",
            materialColors: { trim: "gold", cloth: "brown", leather: "brown" },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "brown",
            materialColors: { leather: "brown", cloth: "brown" },
          },
          {
            slot: "CHEST",
            profile: "court-coat",
            color: "brown",
            materialColors: {
              cloth: "brown",
              trim: "gold",
              leather: "brown",
              secondary: "red",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "red",
            materialColors: { cloth: "red" },
          },
          {
            slot: "glasses",
            profile: "glasses",
            color: "gold",
            materialColors: { metal: "gold" },
          },
          {
            slot: "HEAD",
            profile: "headwear-54ce832f68",
            color: "red",
            materialColors: { cloth: "red", secondary: "red" },
          },
        ],
      },
    },
    {
      appearance: maskedGuardOutfit("captain"),
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzI4NzwoWapNFT9HeqgUu06JYilDnsxAOzKyMP",
        "thumbnail-x1spkvyIiDRxzOWxCBoYP.png",
      ],
    },
    {
      appearance: maskedGuardOutfit("guard"),
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzYgvrUH2GHZw2YIqSyaCdpTEFhxRcj56gLfio",
        "thumbnail-SrvRcEVMH6svvTgIbjmym.png",
      ],
    },
    {
      appearance: maskedGuardOutfit("lord"),
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzUFrFaF4tgG54rhZmyW79QeA2jMJuavVRloUz",
        "thumbnail-gY-kUz6TYrD0FG-_djmz0.png",
      ],
    },
    {
      appearance: maskedGuardOutfit("abbot"),
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIztTu3cUzGhyvTwHIbs5xCj3PVfDMUm2z4pn6u",
        "thumbnail-Z1xeJ3ni0MwFemZSgh2ls.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "shadow-body", color: "shadow" },
          { slot: "head", profile: "shadow-head", color: "shadow", eyes: "blue" },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          { slot: "HAND", profile: "gloves", color: "black" },
          {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "gold",
              secondary: "black",
              leather: "black",
            },
          },
          { slot: "FACE", profile: "mask", color: "black" },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "black",
            materialColors: {
              trim: "gold",
              cloth: "black",
              metal: "black",
              leather: "black",
              secondary: "black",
            },
          },
          {
            slot: "WAIST",
            profile: "ragged-guard-sash",
            color: "gold",
            materialColors: {
              cloth: "gold",
              secondary: "black",
              trim: "gold",
              metal: "black",
              wood: "black",
              leather: "black",
            },
          },
          {
            slot: "NECKLACE",
            profile: "scarf",
            color: "gold",
            materialColors: { cloth: "gold", secondary: "black", trim: "gold" },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "EYES",
            profile: "glowing-eyes",
            color: "yellow",
            materialColors: { cloth: "yellow" },
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "left-lapped-pauldron",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gold",
              leather: "black",
              cloth: "black",
            },
          },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzSY3jFepB7yrNdheGvWMsw2EaIALx4VXF1g9i",
        "thumbnail-nDIJxU-jt2-Lk-TQTYvpQ.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "brown" },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: { cloth: "black", secondary: "black", trim: "gold" },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { cloth: "black", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-coat",
            color: "black",
            materialColors: { trim: "gold", cloth: "black", secondary: "black" },
          },
          { slot: "NECK", profile: "neck-wrap", color: "black" },
          { slot: "hair", profile: "hair-short", color: "black" },
          { slot: "beard", profile: "beard-stubble", color: "black" },
          {
            slot: "BELT",
            profile: "belt-double",
            color: "gold",
            materialColors: { cloth: "gold" },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gold",
              cloth: "black",
              leather: "black",
              secondary: "black",
            },
          },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIz5SCBhbNk4sAT0ftkQShaR5EpVFJWLueXM6co",
        "thumbnail-n_jm5C7aBj8zPKL7mLOdH.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "brown" },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: { cloth: "black", secondary: "black", trim: "gold" },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { cloth: "black", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-coat",
            color: "black",
            materialColors: { trim: "gold", cloth: "black", secondary: "gold" },
          },
          { slot: "NECK", profile: "neck-wrap", color: "gold" },
          { slot: "hair", profile: "hair-low-knot", color: "white" },
          { slot: "beard", profile: "beard-stubble", color: "gray" },
          {
            slot: "BELT",
            profile: "belt-double",
            color: "gold",
            materialColors: { cloth: "gold" },
          },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIz9qKCSKft6zkoaRDLdSZETu5XYg9icKxsqHCr",
        "thumbnail-1ZwX3xU41RATMOwqYpdjj.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "shadow-body", color: "shadow" },
          { slot: "head", profile: "shadow-head", color: "shadow", eyes: "blue" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "feet",
            profile: "shoes-253094259c",
            color: "black",
            materialColors: {
              trim: "gold",
              cloth: "black",
              metal: "black",
              leather: "black",
              secondary: "black",
            },
          },
          {
            slot: "BACK",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "gold",
              leather: "black",
              metal: "black",
              trim: "gold",
              gem: "gold",
            },
          },
          {
            slot: "NECK",
            profile: "low-neck-wrap",
            color: "black",
            materialColors: { cloth: "black" },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "black",
            materialColors: {
              trim: "gold",
              cloth: "black",
              secondary: "black",
              gem: "gold",
              metal: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "lapped-guard-cuirass",
            color: "black",
            materialColors: {
              gem: "gold",
              trim: "gold",
              cloth: "black",
              metal: "black",
              leather: "black",
              secondary: "gold",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              metal: "black",
              trim: "gold",
              leather: "black",
              gem: "gold",
            },
          },
          {
            slot: "ARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              metal: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "HANDS",
            profile: "gloves-564c192a68",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              metal: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "FACE",
            profile: "ridged-guard-visor",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gold",
              leather: "black",
              gem: "gold",
            },
          },
          {
            slot: "SHINS",
            profile: "rounded-knee-greaves",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "WAIST",
            profile: "ragged-guard-sash",
            color: "gold",
            materialColors: {
              trim: "gold",
              wood: "black",
              cloth: "gold",
              metal: "black",
              leather: "black",
              secondary: "black",
            },
          },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzkV6UXfgTEWCgRcq1QomvB3suLUXxZJ6AS4YV",
        "thumbnail-NZxdfg3dQsjke1VcB_WeO.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "red" },
          { slot: "hair", profile: "hair-flowing", color: "black" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { trim: "red", leather: "black" },
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "red",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "red",
              leather: "black",
              gem: "red",
            },
          },
          { slot: "HEAD", profile: "pact-horns", color: "red" },
          { slot: "NECKLACE", profile: "beads", color: "red" },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "red",
              secondary: "black",
              cloth: "black",
              leather: "black",
            },
          },
          {
            slot: "WAIST",
            profile: "ragged-guard-sash",
            color: "red",
            materialColors: {
              trim: "red",
              cloth: "red",
              leather: "black",
              secondary: "black",
            },
          },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzvJX2TOpNygIu7Th3qVZKAacOMpJ5F2wXEs9Y",
        "thumbnail-qe5Vw6kOfRRGWNQL2Cz_K.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "blue" },
          {
            slot: "legs",
            profile: "panelled-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "gray",
              leather: "black",
              secondary: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: { metal: "black", trim: "purple" },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: { metal: "black", trim: "purple" },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "black",
              gem: "blue",
              leather: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "headband-tied",
            color: "purple",
            materialColors: { cloth: "purple", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "plate",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              trim: "purple",
              leather: "black",
              gem: "purple",
            },
          },
          {
            slot: "WAIST",
            profile: "ragged-guard-sash",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "black",
              metal: "black",
              wood: "black",
              leather: "black",
              trim: "purple",
            },
          },
          {
            slot: "HAND_1",
            profile: "great-katana",
            color: "purple",
            materialColors: { metal: "purple", trim: "purple", leather: "black" },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ53hXBY797jl4ubX8xrRqTZasyMp2WA5eLGUP",
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2ME4mqukVH2MI5Lo4ehEfAXvZdcmtWqPg7r",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "blue" },
          {
            slot: "legs",
            profile: "panelled-field-trousers",
            color: "gray",
            materialColors: {
              cloth: "gray",
              metal: "silver",
              secondary: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "silver",
            materialColors: { metal: "silver", trim: "blue" },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "silver",
            materialColors: { metal: "silver", trim: "black" },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "black",
            materialColors: {
              cloth: "black",
              gem: "blue",
              trim: "silver",
              leather: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "headband-tied",
            color: "blue",
            materialColors: { cloth: "blue", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "plate",
            color: "silver",
            materialColors: {
              metal: "silver",
              cloth: "black",
              gem: "blue",
              leather: "black",
              trim: "blue",
            },
          },
          {
            slot: "ITEM_1",
            profile: "long-field-scarf",
            color: "blue",
            materialColors: { cloth: "blue", trim: "black" },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJh2nXBjMfUBdnwAX5LTajlNc4mrgzi0RJtqpM",
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJypy1jpukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "blue" },
          {
            slot: "legs",
            profile: "panelled-field-trousers",
            color: "gray",
            materialColors: {
              cloth: "gray",
              metal: "silver",
              secondary: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "blue",
            materialColors: { cloth: "blue", leather: "black" },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "silver",
            materialColors: { metal: "silver", trim: "black" },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "black",
            materialColors: {
              cloth: "black",
              gem: "blue",
              trim: "silver",
              leather: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "headband-tied",
            color: "blue",
            materialColors: { cloth: "blue", secondary: "black" },
          },
          {
            slot: "CHEST",
            profile: "field-wrap-top",
            color: "blue",
            materialColors: {
              cloth: "blue",
              trim: "white",
              secondary: "black",
              leather: "black",
              gem: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuPc3g1CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b",
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrtvrVLqhuJPmdY8zI2ptZXAoEj1c6BMKvrQO",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-soft", color: "light", eyes: "black" },
          { slot: "legs", profile: "pants", color: "white" },
          {
            slot: "feet",
            profile: "tabi",
            color: "red",
            materialColors: { cloth: "white", secondary: "red" },
          },
          {
            slot: "LEGS",
            profile: "skirt",
            color: "white",
            materialColors: { cloth: "white", secondary: "red", leather: "gold" },
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "red",
            materialColors: { cloth: "white", secondary: "red", trim: "red" },
          },
          {
            slot: "HEAD",
            profile: "daybreak-crown",
            color: "umber",
            materialColors: {
              cloth: "umber",
              metal: "gilt",
              trim: "rose",
              secondary: "chestnut",
            },
          },
          {
            slot: "WAIST",
            profile: "daybreak-train",
            color: "pearl",
            materialColors: {
              cloth: "pearl",
              secondary: "cream",
              metal: "gilt",
              trim: "rose",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-2ynvJXB7NSFaa-Ygyuy_c-main-3905dd4ba72b.webp",
        "ai-sprite-20261018-2ynvJXB7NSFaa-Ygyuy_c-thumbnail-1d4d1c113295.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-soft", color: "light", eyes: "black" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "red",
            materialColors: { cloth: "red", secondary: "black", trim: "red" },
          },
          {
            slot: "HEAD",
            profile: "thread-doll-mask",
            color: "umber",
            materialColors: {
              cloth: "umber",
              metal: "ink",
              trim: "wine",
              secondary: "chestnut",
            },
          },
          {
            slot: "WAIST",
            profile: "thread-streamers",
            color: "rose",
            materialColors: { cloth: "rose", secondary: "wine" },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-x8WbnaeJe4fkH-vCi4itG-main-e58bfa93e1e4.webp",
        "ai-sprite-20261018-x8WbnaeJe4fkH-vCi4itG-thumbnail-49f68c4f7a03.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-soft", color: "light", eyes: "red" },
          { slot: "legs", profile: "pants", color: "white" },
          {
            slot: "feet",
            profile: "tabi",
            color: "red",
            materialColors: { cloth: "white", secondary: "red" },
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "red",
            materialColors: { cloth: "white", secondary: "red", trim: "red" },
          },
          { slot: "WAIST", profile: "sash", color: "red" },
          {
            slot: "HEAD",
            profile: "peach-spirit",
            color: "plum",
            materialColors: {
              cloth: "plum",
              metal: "gilt",
              secondary: "sakura",
              trim: "rose",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261019-v3-kkRImVBXHpsbT5umRzTEo-main-e1ecfa3b3e99.webp",
        "ai-sprite-20261019-v3-kkRImVBXHpsbT5umRzTEo-thumbnail-16d46154826b.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "shadow-body", color: "shadow" },
          { slot: "head", profile: "skeletal-visage", color: "ivory", eyes: "black" },
          { slot: "hair", profile: "hair-flowing", color: "white" },
          { slot: "legs", profile: "pants", color: "black" },
          { slot: "feet", profile: "boots", color: "black" },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "gold",
              trim: "gold",
              leather: "brown",
            },
          },
          {
            slot: "HEAD",
            profile: "blossom-wheel",
            color: "plum",
            materialColors: { cloth: "plum", metal: "brass", trim: "blush" },
          },
          {
            slot: "HAND_1",
            profile: "caged-crystal-staff",
            color: "gold",
            materialColors: { metal: "gold", wood: "brown", trim: "gold", gem: "red" },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "gold",
            materialColors: {
              metal: "gold",
              trim: "purple",
              cloth: "purple",
              leather: "brown",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "purple",
            materialColors: { cloth: "purple", secondary: "purple", trim: "gold" },
          },
        ],
      },
      files: ["bn0WSLZhQDTiNPWveEtmy.webp", "thumbnail-1HyvJfydYtxpJALCz7DWC.png"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "shadow-body", color: "shadow" },
          { slot: "head", profile: "skeletal-visage", color: "ivory", eyes: "black" },
          { slot: "hair", profile: "hair-flowing", color: "gray" },
          { slot: "legs", profile: "pants", color: "black" },
          { slot: "feet", profile: "boots", color: "black" },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "purple",
            materialColors: {
              cloth: "purple",
              trim: "gold",
              secondary: "black",
              leather: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "blossom-wheel",
            color: "plum",
            materialColors: { cloth: "plum", metal: "brass", trim: "blush" },
          },
          {
            slot: "HAND_1",
            profile: "caged-crystal-staff",
            color: "gold",
            materialColors: { metal: "gold", wood: "brown", trim: "gold", gem: "red" },
          },
        ],
      },
      files: ["m-Dl27oHF1rtNlyAm-dv6.webp", "thumbnail-3HSEIuoWRX10JnUkvXvkT.png"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "blue" },
          { slot: "hair", profile: "hair-messy", color: "white" },
          { slot: "legs", profile: "pants", color: "black" },
          { slot: "feet", profile: "boots", color: "black" },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "gray",
            materialColors: {
              metal: "gray",
              cloth: "blue",
              secondary: "gray",
              trim: "silver",
              leather: "black",
            },
          },
          { slot: "FACE", profile: "mask", color: "black" },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "gray",
              trim: "white",
              leather: "gray",
            },
          },
          { slot: "HAND", profile: "gloves", color: "black" },
          {
            slot: "HEAD",
            profile: "icebranch-crown",
            color: "rime",
            materialColors: { cloth: "rime", metal: "silverice", trim: "silverice" },
          },
          {
            slot: "BACK",
            profile: "archer-quiver",
            color: "gray",
            materialColors: {
              leather: "gray",
              wood: "black",
              cloth: "white",
              trim: "silver",
            },
          },
          {
            slot: "HAND_1",
            profile: "field-archer-bow",
            color: "blue",
            materialColors: { wood: "blue", metal: "silver", cloth: "white" },
          },
        ],
      },
      files: ["jP9H2n07VZ7SmKj8-YfcK.webp", "thumbnail-78wldmETs4iaW1-pdme9B.png"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "olive" },
          { slot: "head", profile: "head-soft", color: "olive", eyes: "brown" },
          { slot: "legs", profile: "field-wrap-trousers", color: "brown" },
          { slot: "feet", profile: "open-toe-training-sandals", color: "brown" },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "traveller-teal",
            materialColors: {
              cloth: "traveller-teal",
              trim: "brown",
              secondary: "brown",
            },
          },
          { slot: "BELT", profile: "field-sash-pouch", color: "brown" },
          {
            slot: "HEAD",
            profile: "thatch-hat",
            color: "straw",
            materialColors: { cloth: "straw", metal: "reed", secondary: "black" },
          },
          {
            slot: "NECK",
            profile: "low-neck-wrap",
            color: "green",
            materialColors: { cloth: "green" },
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "green",
            materialColors: { cloth: "green", secondary: "green", trim: "brown" },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-z-5yOixqfgvxakGkP-2mE-main-b349f9771cb4.webp",
        "ai-sprite-20261018-z-5yOixqfgvxakGkP-2mE-thumbnail-97dba04fe7eb.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          { slot: "body", profile: "body", color: "ivory" },
          { slot: "head", profile: "head-soft", color: "ivory", eyes: "blue" },
          { slot: "hair", profile: "hair-flowing", color: "black" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { trim: "blue", leather: "black" },
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              trim: "blue",
              secondary: "blue",
            },
          },
          {
            slot: "HEAD",
            profile: "echo-fan",
            color: "ice",
            materialColors: {
              metal: "azure",
              cloth: "ice",
              trim: "frost",
              secondary: "ice",
            },
          },
          {
            slot: "WAIST",
            profile: "sash",
            color: "blue",
            materialColors: { cloth: "blue", trim: "silver", secondary: "white" },
          },
        ],
      },
      files: ["0Skp5PQiFhTfLt6UNO9a0.webp", "thumbnail-qyYzfYj0gCystRA9TpIgh.png"],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          { slot: "body", profile: "body", color: "ivory" },
          { slot: "head", profile: "head-soft", color: "ivory", eyes: "blue" },
          { slot: "hair", profile: "hair-flowing", color: "black" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { trim: "blue", leather: "black" },
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              trim: "blue",
              secondary: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "echo-fan",
            color: "ice",
            materialColors: {
              metal: "frame",
              cloth: "ice",
              trim: "frost",
              secondary: "midnight",
            },
          },
        ],
      },
      files: ["4Kd-UlQJzx1V62ibh0pc_.webp", "thumbnail-1-15q1XnneFeU_QdtXDkg.png"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "shadow-body", color: "shadow" },
          { slot: "head", profile: "shadow-head", color: "shadow", eyes: "blue" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { trim: "gold", leather: "black" },
          },
          {
            slot: "CHEST",
            profile: "robe",
            color: "blue",
            materialColors: { cloth: "blue", secondary: "black", leather: "red" },
          },
          {
            slot: "WAIST",
            profile: "ragged-guard-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "gold",
              leather: "brown",
              metal: "gold",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "paired-serpent-pauldrons",
            color: "red",
            materialColors: {
              metal: "gold",
              cloth: "red",
              trim: "gold",
              secondary: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: { metal: "silver", trim: "gold", leather: "red" },
          },
          {
            slot: "HEAD",
            profile: "hollow-sun-hood",
            color: "midnight",
            materialColors: {
              metal: "gilt",
              cloth: "midnight",
              trim: "rose",
              secondary: "slate",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-Zp0PnhIagkMf-2jyi5NbB-main-60e8e9dfeb26.webp",
        "ai-sprite-20261018-Zp0PnhIagkMf-2jyi5NbB-thumbnail-b27a67291358.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "shadow-body", color: "shadow" },
          { slot: "head", profile: "shadow-head", color: "shadow", eyes: "blue" },
          {
            slot: "legs",
            profile: "panelled-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gold",
              leather: "black",
              metal: "black",
              secondary: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { leather: "black", metal: "gold", trim: "gold" },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gold",
              cloth: "red",
              leather: "brown",
              secondary: "black",
              gem: "red",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gold",
              cloth: "black",
              leather: "brown",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gold",
              cloth: "red",
              leather: "brown",
              secondary: "black",
              gem: "red",
            },
          },
          {
            slot: "CHEST",
            profile: "votive-cuirass",
            color: "obsidian",
            materialColors: { metal: "obsidian", trim: "gilt", cloth: "rose" },
          },
          {
            slot: "HEAD",
            profile: "chapel-helm",
            color: "obsidian",
            materialColors: { metal: "obsidian", trim: "gilt" },
          },
          {
            slot: "WAIST",
            profile: "ragged-guard-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "black",
              leather: "brown",
              trim: "gold",
              metal: "gold",
            },
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "black",
            materialColors: { cloth: "black", trim: "gold", secondary: "red" },
          },
          {
            slot: "HAND_1",
            profile: "caged-crystal-staff",
            color: "gold",
            materialColors: { metal: "gold", wood: "brown", gem: "red", trim: "gold" },
          },
        ],
      },
      files: [
        "ai-sprite-20261019-v3-h51B5byN5pAWS3BOososr-main-335608aa1d58.webp",
        "ai-sprite-20261019-v3-h51B5byN5pAWS3BOososr-thumbnail-8d27b82e197a.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          {
            slot: "head",
            profile: "linen-visage",
            color: "linen",
            materialColors: { cloth: "linen", trim: "flax" },
          },
          {
            slot: "CHEST",
            profile: "linen-wrappings",
            color: "linen",
            materialColors: { cloth: "linen" },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-ne75niX4whUEkou0bYcTC-main-b8443238b426.webp",
        "ai-sprite-20261018-ne75niX4whUEkou0bYcTC-thumbnail-654bc172ecde.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          {
            slot: "head",
            profile: "cask-visage",
            color: "oak",
            materialColors: { metal: "hoops", wood: "oak", trim: "brass" },
          },
          {
            slot: "CHEST",
            profile: "cooper-regalia",
            color: "oak",
            materialColors: {
              cloth: "indigo",
              metal: "hoops",
              wood: "oak",
              trim: "brass",
              secondary: "crimson",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261019-v3-bkncKN-sTAXeXbcdbaqG_-main-fc89ab2aee37.webp",
        "ai-sprite-20261019-v3-bkncKN-sTAXeXbcdbaqG_-thumbnail-d5f926c5d488.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "shadow-body", color: "shadow" },
          { slot: "head", profile: "shadow-head", color: "shadow", eyes: "blue" },
          { slot: "hair", profile: "hair-flowing", color: "white" },
          { slot: "legs", profile: "pants", color: "white" },
          {
            slot: "feet",
            profile: "footarmour",
            color: "gold",
            materialColors: {
              metal: "gold",
              trim: "gold",
              leather: "brown",
              gem: "blue",
              cloth: "white",
              secondary: "white",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "gold",
            materialColors: {
              metal: "gold",
              trim: "gold",
              leather: "brown",
              gem: "blue",
              cloth: "white",
              secondary: "white",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "gold",
            materialColors: {
              metal: "gold",
              trim: "gold",
              leather: "brown",
              gem: "blue",
              cloth: "white",
              secondary: "white",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "gold",
            materialColors: {
              metal: "gold",
              trim: "gold",
              leather: "brown",
              gem: "blue",
              cloth: "white",
              secondary: "white",
            },
          },
          {
            slot: "CHEST",
            profile: "lapped-guard-cuirass",
            color: "gold",
            materialColors: {
              metal: "gold",
              trim: "brown",
              leather: "brown",
              secondary: "blue",
              cloth: "blue",
              gem: "blue",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "paired-serpent-pauldrons",
            color: "gold",
            materialColors: {
              metal: "gold",
              trim: "brown",
              leather: "brown",
              secondary: "white",
              cloth: "white",
              gem: "blue",
            },
          },
          {
            slot: "HEAD",
            profile: "crown",
            color: "gold",
            materialColors: {
              metal: "gold",
              trim: "gold",
              leather: "brown",
              gem: "blue",
              cloth: "white",
              secondary: "white",
            },
          },
          {
            slot: "FACE",
            profile: "ridged-guard-visor",
            color: "gold",
            materialColors: {
              metal: "gold",
              trim: "brown",
              leather: "black",
              gem: "blue",
            },
          },
          {
            slot: "WAIST",
            profile: "ragged-guard-sash",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "gold",
              trim: "gold",
              leather: "brown",
            },
          },
          {
            slot: "HAND_1",
            profile: "caged-crystal-staff",
            color: "gold",
            materialColors: { wood: "brown", metal: "gold", gem: "blue", trim: "gold" },
          },
          {
            slot: "EYES",
            profile: "glowing-eyes",
            color: "blue",
            materialColors: { cloth: "blue" },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-yWmaHQTYMsvqZpChkoqKz-main-f20427d3ec7c.webp",
        "ai-sprite-20261018-yWmaHQTYMsvqZpChkoqKz-thumbnail-a12930fa76db.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "shadow-body", color: "shadow" },
          { slot: "head", profile: "skeletal-visage", color: "gold", eyes: "black" },
          { slot: "legs", profile: "pants", color: "black" },
          { slot: "feet", profile: "boots", color: "black" },
          { slot: "HAND", profile: "gloves", color: "black" },
          {
            slot: "CHEST",
            profile: "cinder-mail",
            color: "cinder",
            materialColors: {
              cloth: "cinder",
              metal: "cinder-iron",
              leather: "black",
              trim: "ember",
              gem: "ember",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: { cloth: "black", trim: "red" },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
            materialColors: { cloth: "black", trim: "red", secondary: "black" },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              metal: "black",
              wood: "red",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "HAND_EFFECT",
            profile: "flame-fists",
            color: "flame",
            materialColors: { gem: "flame", secondary: "flame-core" },
          },
          {
            slot: "NECKLACE",
            profile: "neck-wrap",
            color: "red",
            materialColors: { cloth: "red" },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-Q1ufQB8unfxIqkoGmRjuj-main-b61bc6509ad7.webp",
        "ai-sprite-20261018-Q1ufQB8unfxIqkoGmRjuj-thumbnail-6a4d300bc936.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "ivory" },
          { slot: "head", profile: "skeletal-visage", color: "ivory", eyes: "black" },
          { slot: "hair", profile: "hair-windswept", color: "white" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { leather: "black", trim: "gold", cloth: "black" },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: { cloth: "black", leather: "black", trim: "gold" },
          },
          {
            slot: "CHEST",
            profile: "court-coat",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "red",
              leather: "black",
              metal: "gold",
              trim: "gold",
            },
          },
          {
            slot: "NECKLACE",
            profile: "neck-wrap",
            color: "red",
            materialColors: { cloth: "red", trim: "gold" },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-1zEgkU9zAeIyOpxu1GPto-main-27c9c15a089a.webp",
        "ai-sprite-20261018-1zEgkU9zAeIyOpxu1GPto-thumbnail-954de682b4ae.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "ivory" },
          { slot: "head", profile: "skeletal-visage", color: "gold", eyes: "black" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { leather: "black", trim: "gold", cloth: "black" },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: { cloth: "black", leather: "black", trim: "gold" },
          },
          {
            slot: "CHEST",
            profile: "court-coat",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "black",
              leather: "black",
              metal: "gold",
              trim: "gold",
            },
          },
          {
            slot: "NECKLACE",
            profile: "neck-wrap",
            color: "red",
            materialColors: { cloth: "red", trim: "gold" },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "gold",
            materialColors: { metal: "gold", trim: "gold", cloth: "red" },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-rd192n7iA32QKYWJD6o93-main-d45b635239f2.webp",
        "ai-sprite-20261018-rd192n7iA32QKYWJD6o93-thumbnail-78b892475f2e.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "shadow-body", color: "shadow" },
          { slot: "head", profile: "skeletal-visage", color: "gray", eyes: "black" },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: { leather: "black", trim: "gold", cloth: "black" },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: { cloth: "black", leather: "black", trim: "gold" },
          },
          {
            slot: "CHEST",
            profile: "leather-work-apron",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "black",
              leather: "brown",
              trim: "gold",
              gem: "brown",
            },
          },
          {
            slot: "NECKLACE",
            profile: "low-neck-wrap",
            color: "black",
            materialColors: { cloth: "black", trim: "black" },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "brown",
              metal: "black",
              trim: "gold",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-fHo_dn7STwHkDe4_4geXp-main-f5d76b7b932a.webp",
        "ai-sprite-20261018-fHo_dn7STwHkDe4_4geXp-thumbnail-0c033c0a6ef4.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-soft", color: "light", eyes: "brown" },
          { slot: "hair", profile: "hair-messy", color: "black" },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "brown",
            materialColors: {
              leather: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "field-wrap-top",
            color: "green",
            materialColors: {
              cloth: "green",
              secondary: "black",
              trim: "black",
              leather: "brown",
            },
          },
          {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "brown",
            materialColors: { cloth: "brown", trim: "gold", leather: "brown" },
          },
          {
            slot: "WAIST",
            profile: "field-sash-pouch",
            color: "brown",
            materialColors: {
              leather: "brown",
              trim: "brown",
            },
          },
          {
            slot: "BACK",
            profile: "industrial-tank-pack",
            color: "brown",
            materialColors: { leather: "brown", metal: "brown", trim: "black" },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-YjFWldMKZ3HrNYLJRYOBH-main-aa597564d23e.webp",
        "ai-sprite-20261018-YjFWldMKZ3HrNYLJRYOBH-thumbnail-149f874afb0e.png",
      ],
    },
    {
      appearance: crownholdOutfit("sealbearer"),
      files: ["NZKVM_yx5ZHfXSRvzYvX4.webp"],
    },
    { appearance: crownholdOutfit("herald"), files: ["VShwDbcrioVMHPyaxQXu-.webp"] },
    { appearance: crownholdOutfit("watch"), files: ["_UkBt5Mh77IUp6GOh-cUT.webp"] },
    {
      appearance: spiralOutfit("black"),
      files: [
        "ai-sprite-20261018-z-GRVaZZ6NG_FCig4UwhD-main-9230149bf0d5.webp",
        "ai-sprite-20261018-z-GRVaZZ6NG_FCig4UwhD-thumbnail-97d536b171b2.png",
      ],
    },
    {
      appearance: spiralOutfit("brown"),
      files: [
        "ai-sprite-20261019-v3-_YNqmh1xbL43c_aXS2ehP-main-a4e9eeeef4bb.webp",
        "ai-sprite-20261019-v3-_YNqmh1xbL43c_aXS2ehP-thumbnail-7461ed19aed9.png",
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
            eyes: "green",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "brown",
            materialColors: {
              cloth: "brown",
              leather: "brown",
              wraps: "brown",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "brown",
            materialColors: {
              cloth: "brown",
              leather: "brown",
              secondary: "brown",
            },
          },
          {
            slot: "HAND",
            profile: "cloth-wrist-wraps",
            color: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-spikes",
            color: "orange",
          },
          {
            slot: "CHEST",
            profile: "crossed-training-tunic",
            color: "brown",
            materialColors: {
              cloth: "ochre",
              secondary: "brown",
              trim: "brown",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-PtVQCFCZBk3SkhhYaDoHR-main-08bf51e412f4.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-PtVQCFCZBk3SkhhYaDoHR-thumbnail-5c4079c17311.png",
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
            color: "tide-ink",
            materialColors: {
              cloth: "tide-ink",
              leather: "tide-ink",
              secondary: "tide-ink",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "tide-ink",
            materialColors: {
              cloth: "tide-ink",
              secondary: "tide-leather",
            },
          },
          {
            slot: "CHEST",
            profile: "tidebound-travel-coat",
            color: "tide-ink",
            materialColors: {
              cloth: "tide-ink",
              secondary: "tide-leather",
              trim: "tide-leather",
              gem: "tide-azure",
              leather: "tide-ink",
            },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "tide-ink",
            materialColors: {
              secondary: "tide-ink",
              cloth: "tide-ink",
              trim: "tide-leather",
            },
          },
          {
            slot: "NECK",
            profile: "low-neck-wrap",
            color: "tide-ink",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "tide-ink",
          },
          {
            slot: "EYES",
            profile: "glowing-eyes",
            color: "tide-azure",
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "tide-ink",
          },
          {
            slot: "FOREARMS",
            profile: "padded-forearm-plates",
            color: "tide-steel",
            materialColors: {
              metal: "tide-steel",
              leather: "tide-leather",
              cloth: "tide-ink",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "tide-steel",
            materialColors: {
              metal: "tide-steel",
              leather: "tide-leather",
            },
          },
          {
            slot: "HAND_1",
            profile: "oathkeeper-lantern-kit",
            color: "tide-steel",
            materialColors: {
              metal: "tide-steel",
              trim: "tide-brass",
              gem: "tide-glow",
              secondary: "silver",
              leather: "tide-leather",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-0PZU_FvlbM3ErYGlD5r56-main-e3de85db0334.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-0PZU_FvlbM3ErYGlD5r56-thumbnail-8a9e517a1909.png",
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
            color: "tide-ink",
            materialColors: {
              cloth: "tide-ink",
              leather: "tide-ink",
              secondary: "tide-ink",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "tide-ink",
            materialColors: {
              cloth: "tide-ink",
              secondary: "tide-leather",
            },
          },
          {
            slot: "CHEST",
            profile: "tidebound-travel-coat",
            color: "tide-ink",
            materialColors: {
              cloth: "tide-ink",
              secondary: "tide-leather",
              trim: "tide-leather",
              gem: "tide-azure",
              leather: "tide-ink",
            },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "tide-ink",
            materialColors: {
              secondary: "tide-ink",
              cloth: "tide-ink",
              trim: "tide-leather",
            },
          },
          {
            slot: "NECK",
            profile: "low-neck-wrap",
            color: "tide-ink",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "tide-ink",
          },
          {
            slot: "EYES",
            profile: "glowing-eyes",
            color: "tide-azure",
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "tide-ink",
          },
          {
            slot: "FOREARMS",
            profile: "padded-forearm-plates",
            color: "tide-steel",
            materialColors: {
              metal: "tide-steel",
              leather: "tide-leather",
              cloth: "tide-ink",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "tide-steel",
            materialColors: {
              metal: "tide-steel",
              leather: "tide-leather",
            },
          },
          {
            slot: "HAND_1",
            profile: "wayfinder-compass-spike-kit",
            color: "wayfinder-iron",
            materialColors: {
              cloth: "silver",
              fur: "wayfinder-leather",
              metal: "wayfinder-iron",
              trim: "wayfinder-brass",
              secondary: "wayfinder-dial",
              gem: "wayfinder-blue",
              leather: "wayfinder-leather",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-v7T9_XdGMfP46em0dPuBc-main-84598d9f5e8a.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-v7T9_XdGMfP46em0dPuBc-thumbnail-1f08c23635b5.png",
        "https://uploadthing.b-cdn.net/f/thumbnail-8MCW9gZoRzC_oTI7nrWPK.png",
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
            eyes: "white",
          },
          {
            slot: "legs",
            profile: "pants",
            color: "water-deep",
            materialColors: {
              cloth: "water-deep",
              leather: "water-deep",
              secondary: "water-blue",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "water-blue",
            materialColors: {
              cloth: "water-blue",
              secondary: "water-white",
            },
          },
          {
            slot: "CHEST",
            profile: "water-wrap-tunic",
            color: "water-blue",
            materialColors: {
              cloth: "water-blue",
              secondary: "water-white",
              trim: "water-white",
              gem: "water-white",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "white",
              trim: "white",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "gold",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261019-v3-mOmvJ8_t5TKB4-37vb1-4-main-d5db3c80aea1.webp",
        "ai-sprite-20261019-v3-mOmvJ8_t5TKB4-37vb1-4-thumbnail-a491bce6d674.png",
        "ai-sprite-20261019-v3-HQV1GGNUAXRia4YAG37Vl-main-d5db3c80aea1.webp",
        "ai-sprite-20261019-v3-HQV1GGNUAXRia4YAG37Vl-thumbnail-a491bce6d674.png",
        "ai-sprite-20261019-v3-h41rnPPTe80DZ4FtIaTuR-main-d5db3c80aea1.webp",
        "ai-sprite-20261019-v3-h41rnPPTe80DZ4FtIaTuR-thumbnail-a491bce6d674.png",
        "ai-sprite-20261019-v3-f8F9ZRiwifvb5qkFVXW0W-main-d5db3c80aea1.webp",
        "ai-sprite-20261019-v3-f8F9ZRiwifvb5qkFVXW0W-thumbnail-a491bce6d674.png",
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
            eyes: "green",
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
            profile: "shoes-f30e45cd9d",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              secondary: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "scaled-guard-hood",
            color: "serpent-iron",
            materialColors: {
              cloth: "black",
              metal: "serpent-iron",
              trim: "green",
              secondary: "lining",
              leather: "black",
            },
          },
          {
            slot: "shirt",
            profile: "scaled-serpent-cuirass",
            color: "serpent-steel",
            materialColors: {
              cloth: "black",
              metal: "serpent-steel",
              trim: "scale-edge",
              secondary: "black",
              leather: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "WAIST",
            profile: "scaled-serpent-tassets",
            color: "serpent-steel",
            materialColors: {
              cloth: "black",
              metal: "serpent-steel",
              wood: "scale-edge",
              trim: "green",
              secondary: "lining",
              leather: "black",
              gem: "jade",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "lining",
              trim: "green",
            },
          },
          {
            slot: "FOREARMS",
            profile: "padded-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "rounded-knee-greaves",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "patrol-leaf-spear",
            color: "gray",
            materialColors: {
              metal: "green",
              wood: "black",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND_2",
            profile: "riveted-roundshield",
            mirror: true,
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
              secondary: "silver",
              wood: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "low-neck-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
          {
            slot: "HANDS",
            profile: "fingerless-gloves",
            color: "black",
            materialColors: {
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzphGdIHUCToatIj3q1EcUVmCM7KRrQ2d4ObS0",
        "thumbnail-VykZ_I33dlu2TwNm9aDiE.png",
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
            eyes: "green",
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
            profile: "shoes-f30e45cd9d",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              secondary: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "scaled-serpent-hood",
            color: "serpent-iron",
            materialColors: {
              cloth: "black",
              metal: "serpent-iron",
              wood: "fang",
              trim: "scale-edge",
              secondary: "lining",
              leather: "black",
              gem: "jade",
            },
          },
          {
            slot: "shirt",
            profile: "scaled-serpent-cuirass",
            color: "serpent-steel",
            materialColors: {
              cloth: "black",
              metal: "serpent-steel",
              trim: "scale-edge",
              secondary: "black",
              leather: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "paired-serpent-pauldrons",
            color: "serpent-steel",
            materialColors: {
              cloth: "black",
              metal: "serpent-steel",
              trim: "scale-edge",
              wood: "fang",
              gem: "jade",
              leather: "black",
            },
          },
          {
            slot: "WAIST",
            profile: "scaled-serpent-tassets",
            color: "serpent-steel",
            materialColors: {
              cloth: "black",
              metal: "serpent-steel",
              wood: "scale-edge",
              trim: "green",
              secondary: "lining",
              leather: "black",
              gem: "jade",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "lining",
              trim: "green",
            },
          },
          {
            slot: "FOREARMS",
            profile: "padded-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "rounded-knee-greaves",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "serpent-broadsword",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "gray",
              leather: "black",
              gem: "jade",
            },
          },
          {
            slot: "HAND_2",
            profile: "gem-rim-roundshield",
            mirror: true,
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
              gem: "green",
              wood: "black",
              leather: "black",
              secondary: "silver",
            },
          },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzlwDv3KMlzDgXyOdtPciChIBs0SK9ja2qJex5",
        "thumbnail-SLLwvCJ5VjM9qiGFs5s6m.png",
      ],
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
            eyes: "blue",
          },
          {
            slot: "legs",
            profile: "pants",
            color: "guard-blue",
            materialColors: {
              cloth: "guard-blue",
              secondary: "guard-blue",
              leather: "guard-blue",
            },
          },
          {
            slot: "feet",
            profile: "shoes-253094259c",
            color: "guard-blue",
            materialColors: {
              cloth: "guard-steel",
              secondary: "guard-steel",
              metal: "guard-steel",
              trim: "guard-bronze",
              leather: "guard-steel",
            },
          },
          {
            slot: "BACK",
            profile: "long-field-scarf",
            color: "guard-blue",
            materialColors: {
              cloth: "guard-blue",
              secondary: "guard-blue",
              leather: "guard-binding",
              metal: "guard-steel",
              trim: "guard-bronze",
              gem: "guard-steel",
            },
          },
          {
            slot: "NECK",
            profile: "low-neck-wrap",
            color: "guard-blue",
            materialColors: {
              cloth: "guard-blue",
            },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "guard-blue",
            materialColors: {
              cloth: "guard-blue",
              secondary: "guard-blue",
              leather: "guard-binding",
              metal: "guard-steel",
              trim: "guard-bronze",
              gem: "guard-steel",
            },
          },
          {
            slot: "CHEST",
            profile: "lapped-guard-cuirass",
            color: "guard-steel",
            materialColors: {
              gem: "guard-steel",
              cloth: "guard-blue",
              secondary: "guard-blue",
              metal: "guard-steel",
              trim: "guard-bronze",
              leather: "guard-binding",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "guard-steel",
            materialColors: {
              cloth: "guard-steel",
              secondary: "guard-steel",
              metal: "guard-steel",
              trim: "guard-bronze",
              leather: "guard-binding",
              gem: "guard-steel",
            },
          },
          {
            slot: "ARMS",
            profile: "wrapped-forearm-plates",
            color: "guard-steel",
            materialColors: {
              cloth: "guard-steel",
              secondary: "guard-steel",
              metal: "guard-steel",
              trim: "guard-bronze",
              leather: "guard-binding",
            },
          },
          {
            slot: "HANDS",
            profile: "gloves-564c192a68",
            color: "guard-steel",
            materialColors: {
              cloth: "guard-steel",
              secondary: "guard-steel",
              metal: "guard-steel",
              trim: "guard-bronze",
              leather: "guard-binding",
            },
          },
          {
            slot: "FACE",
            profile: "ridged-guard-visor",
            color: "guard-steel",
            materialColors: {
              metal: "guard-steel",
              trim: "guard-bronze",
              leather: "guard-binding",
              gem: "white",
            },
          },
          {
            slot: "SHINS",
            profile: "rounded-knee-greaves",
            color: "guard-steel",
            materialColors: {
              cloth: "guard-blue",
              metal: "guard-steel",
              trim: "guard-bronze",
              leather: "guard-binding",
            },
          },
          {
            slot: "WAIST",
            profile: "ragged-guard-sash",
            color: "guard-blue",
            materialColors: {
              cloth: "guard-blue",
              secondary: "guard-blue",
              trim: "guard-blue",
              metal: "guard-steel",
              wood: "guard-bronze",
              leather: "guard-binding",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-main-782112d1afca.webp",
        "thumbnail-_qoItl47G3PrNevcPsxw7.png",
        "ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-thumbnail-722e20ed5d0f.png",
      ],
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
            eyes: "blue",
          },
          {
            slot: "legs",
            profile: "panelled-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
              metal: "gray",
            },
          },
          {
            slot: "feet",
            profile: "shoes-9c8907d1e0",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "silver",
              leather: "black",
              metal: "silver",
            },
          },
          {
            slot: "ARMS",
            profile: "padded-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
              metal: "gray",
              trim: "gray",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
              metal: "gray",
              trim: "gray",
            },
          },
          {
            slot: "NECK",
            profile: "low-neck-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND_1",
            profile: "frost-crescent-cleaver",
            color: "ice",
            materialColors: {
              metal: "ice",
              trim: "frost",
              leather: "black",
              wood: "black",
            },
            mirror: false,
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              metal: "gray",
            },
          },
          {
            slot: "HANDS",
            profile: "gloves",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
            },
          },
          {
            slot: "EYES",
            profile: "glowing-eyes",
            color: "blue",
            materialColors: {
              cloth: "blue",
            },
          },
          {
            slot: "hair",
            profile: "hairstyle-fc1d81d2e1",
            color: "black",
          },
          {
            slot: "HAND_2",
            profile: "frost-crescent-cleaver",
            color: "ice",
            materialColors: {
              metal: "ice",
              trim: "frost",
              leather: "black",
              wood: "black",
            },
            mirror: true,
          },
          {
            slot: "WAIST",
            profile: "draped-field-tabard",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
              trim: "silver",
            },
          },
          {
            slot: "BACK",
            profile: "frayed-shoulder-mantle",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "scarf-edge",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261019-v3-d6g0mOM7RBSsYI1hrUVT9-main-ae7a2d4e4029.webp",
        "thumbnail-f-MlE21IKMvLC9fmH4aU5.png",
        "thumbnail-5SHaomx0z1qE9gQler2UN.png",
        "ai-sprite-20261019-v3-d6g0mOM7RBSsYI1hrUVT9-thumbnail-dca00cd102c1.png",
      ],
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
            eyes: "blue",
          },
          {
            slot: "legs",
            profile: "panelled-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
              metal: "brown",
            },
          },
          {
            slot: "feet",
            profile: "shoes-9c8907d1e0",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "brown",
              metal: "brown",
              trim: "gold",
            },
          },
          {
            slot: "ARMS",
            profile: "padded-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "blue",
              leather: "black",
              metal: "brown",
              secondary: "blue",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "brown",
              secondary: "black",
              trim: "gold",
            },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "blue",
              trim: "blue",
            },
          },
          {
            slot: "WAIST",
            profile: "draped-field-tabard",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "black",
              leather: "brown",
            },
          },
          {
            slot: "BACK",
            profile: "long-field-scarf",
            color: "blue",
            materialColors: {
              cloth: "blue",
              trim: "blue",
            },
          },
          {
            slot: "NECK",
            profile: "low-neck-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "streamered-leaf-spear",
            color: "gray",
            materialColors: {
              metal: "blue",
              wood: "brown",
              leather: "brown",
              trim: "gold",
              cloth: "blue",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              metal: "brown",
            },
          },
          {
            slot: "HANDS",
            profile: "gloves",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
            },
          },
          {
            slot: "EYES",
            profile: "glowing-eyes",
            color: "blue",
            materialColors: {
              cloth: "blue",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261019-v3-texZaFi42S3EvJZBwQ8cd-main-eded2d557ed1.webp",
        "thumbnail-xjpQJvQRDB7CkTLmaaqrq.png",
        "thumbnail-mz-uc5Zy0elVjdz4Gbwde.png",
        "thumbnail-lXCl09XLteY2z3VfDuV5s.png",
        "thumbnail-btITjmQEYbP12vCGSlPHX.png",
        "thumbnail-Ysn6Kq0NEmOtuIeKG5rut.png",
        "thumbnail-DNDLfPFFk-7W8jnmpP8UE.png",
        "ai-sprite-20261019-v3-texZaFi42S3EvJZBwQ8cd-thumbnail-165e9af90702.png",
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-spikes",
            color: "brown",
          },
          {
            slot: "legs",
            profile: "panelled-field-trousers",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              leather: "brown",
              metal: "gray",
            },
          },
          {
            slot: "feet",
            profile: "shoes-9c8907d1e0",
            color: "brown",
            materialColors: {
              cloth: "brown",
              leather: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "tunic-97a397650b",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "silver",
              leather: "brown",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "shoulders-4844969b1d",
            color: "silver",
            materialColors: {
              cloth: "silver",
              secondary: "brown",
              leather: "brown",
            },
          },
          {
            slot: "NECK",
            profile: "low-neck-wrap",
            color: "red",
            materialColors: {
              cloth: "red",
            },
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "red",
            materialColors: {
              cloth: "red",
              trim: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "sword-arming",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "brown",
              trim: "gold",
              wood: "brown",
            },
          },
          {
            slot: "beard",
            profile: "beard-stubble",
            color: "brown",
          },
        ],
      },
      files: [
        "ai-sprite-20261018-n8EP0t5NN3zhzxXiDdZIY-main-22e643ced031.webp",
        "ai-sprite-20261018-n8EP0t5NN3zhzxXiDdZIY-thumbnail-0fb88ce36df7.png",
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-spikes",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              secondary: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "fitted-tank-top",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "black",
              secondary: "black",
            },
          },
          {
            slot: "WRISTS",
            profile: "cloth-wrist-wraps",
            color: "black",
          },
          {
            slot: "NECK",
            profile: "necklace",
            color: "gold",
            materialColors: {
              metal: "gold",
            },
          },
          {
            slot: "WAIST",
            profile: "hanging-side-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              trim: "brown",
              secondary: "black",
            },
          },
          {
            slot: "facialHair",
            profile: "beard-full",
            color: "black",
          },
          {
            slot: "TATTOO",
            profile: "spiral-arm-ink",
            color: "black",
          },
        ],
      },
      files: [
        "ai-sprite-20261018-user_2ue4TutSeewDxpR7CqT4IhC7b-main-91bcad7dfc8a.webp",
        "ai-sprite-20261018-user_2ue4TutSeewDxpR7CqT4IhC7b-thumbnail-9dc6bff2bb18.png",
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "brown",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "single-shoulder-wrap",
            color: "orange",
            materialColors: {
              cloth: "orange",
              leather: "brown",
              secondary: "orange",
            },
          },
          {
            slot: "WRISTS",
            profile: "cloth-wrist-wraps",
            color: "brown",
            materialColors: {
              leather: "brown",
            },
          },
          {
            slot: "BACK",
            profile: "back-mounted-staff",
            color: "brown",
            materialColors: {
              wood: "brown",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-gTGZvqrKmImOlBFDV5BXu-main-40f58fb8aeb2.webp",
        "ai-sprite-20261018-gTGZvqrKmImOlBFDV5BXu-thumbnail-15af2fefe140.png",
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-high-spikes",
            color: "orange",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "red",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "gold",
            },
          },
          {
            slot: "CHEST",
            profile: "open-field-vest",
            color: "red",
            materialColors: {
              cloth: "red",
              leather: "gold",
              secondary: "black",
            },
          },
          {
            slot: "BELT",
            profile: "hanging-side-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              trim: "red",
            },
          },
          {
            slot: "WRISTS",
            profile: "cloth-wrist-wraps",
            color: "red",
            materialColors: {
              leather: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "flame-fists",
            color: "flame",
            materialColors: {
              gem: "flame",
              secondary: "flame-core",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-ZhpzON3NSg4ySyMdmDo2Z-main-5d605ceaaee4.webp",
        "ai-sprite-20261018-ZhpzON3NSg4ySyMdmDo2Z-thumbnail-62ad3e9f801c.png",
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
            color: "olive",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "olive",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
            },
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
            profile: "hair-low-spikes",
            color: "black",
          },
          {
            slot: "beard",
            profile: "beard-full",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "open-field-vest",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              secondary: "black",
            },
          },
          {
            slot: "BELT",
            profile: "obi",
            color: "red",
          },
          {
            slot: "HAND_1",
            profile: "crystal-fists",
            color: "original",
          },
        ],
      },
      files: [
        "ai-sprite-20261018-vSIyNIXT4Vbgq4WrwCaNQ-main-de6b31a02872.webp",
        "ai-sprite-20261018-vSIyNIXT4Vbgq4WrwCaNQ-thumbnail-09923a791e8b.png",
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
            color: "olive",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "olive",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "hair",
            profile: "hair-low-spikes",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "close-segmented-armour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "red",
            },
          },
          {
            slot: "HANDS",
            profile: "gloves",
            color: "gray",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "BELT",
            profile: "obi",
            color: "orange",
          },
          {
            slot: "BACK",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              trim: "red",
            },
          },
          {
            slot: "SHOULDER",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "gray",
              trim: "red",
            },
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
        ],
      },
      files: ["38zpjSGsFIuWvgfy3iyqk.webp", "thumbnail-8NBZUsk6S53MxKm6k0ak5.png"],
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
            },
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
            profile: "hair-bob",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-coat",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              gem: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "red",
          },
          {
            slot: "BELT",
            profile: "belt-double",
            color: "red",
          },
          {
            slot: "HANDS",
            profile: "fingerless-gloves",
            color: "black",
          },
        ],
      },
      files: [
        "content-AIIydZ6pbGGpU1JTXPNRP-0.webp",
        "thumbnail-adG0NzQWm_h2PD5PQdNls.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
            },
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
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-coat",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              gem: "black",
            },
          },
          {
            slot: "BELT",
            profile: "belt",
            color: "black",
          },
          {
            slot: "HANDS",
            profile: "fingerless-gloves",
            color: "black",
          },
        ],
      },
      files: [
        "content-L-g9faFE3GKLVRSs-LTid-0.webp",
        "thumbnail-Lx9kRwgV8kZZFQcG7AuyA.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gray",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "white",
          },
          {
            slot: "CHEST",
            profile: "close-segmented-armour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "gray",
              trim: "black",
              secondary: "black",
              leather: "black",
            },
          },
          {
            slot: "ARMS",
            profile: "field-armguards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "gray",
              leather: "black",
            },
          },
          {
            slot: "HANDS",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "SHOULDER",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "gray",
              trim: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
          },
          {
            slot: "LEGS",
            profile: "lapped-hip-guards",
            color: "black",
            materialColors: {
              metal: "gray",
              leather: "black",
              cloth: "black",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-CtJJwiyX3Vch5WcqBQGVF-main-20941ae16687.webp",
        "ai-sprite-20261018-CtJJwiyX3Vch5WcqBQGVF-thumbnail-4822b4dc6b8f.png",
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-low-spikes",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "edged-field-coat",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "field-linen",
              trim: "gray",
              fur: "black",
              gem: "field-linen",
            },
          },
          {
            slot: "SHOULDER",
            profile: "field-shoulder-guards",
            color: "gray",
            materialColors: {
              cloth: "black",
              metal: "gray",
              trim: "black",
            },
          },
          {
            slot: "ARMS",
            profile: "field-armguards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "gray",
              leather: "black",
            },
          },
          {
            slot: "HANDS",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "SCARF",
            profile: "scarf",
            color: "black",
          },
          {
            slot: "bandana",
            profile: "plated-headband",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              metal: "silver",
              trim: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "BELT",
            profile: "field-sash-pouch",
            color: "gray",
            materialColors: {
              cloth: "gray",
              leather: "black",
              secondary: "black",
              metal: "gray",
              trim: "brown",
            },
          },
          {
            slot: "BACK",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "scarf-edge",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-5uEZ5he_7epGbeS2OnZd--main-3a476fb4e895.webp",
        "ai-sprite-20261018-5uEZ5he_7epGbeS2OnZd--thumbnail-cae89ab5b2fc.png",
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "trousers-bb15e97355",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "gray",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-ponytail",
            color: "white",
          },
          {
            slot: "CHEST",
            profile: "split-field-coat",
            color: "field-ivory",
            materialColors: {
              cloth: "field-ivory",
              secondary: "field-ivory",
              fur: "field-ink",
              trim: "gray",
              gem: "field-wave",
            },
          },
          {
            slot: "BACK",
            profile: "wind-mantle",
            color: "gray",
            materialColors: {
              cloth: "blue",
              secondary: "white",
              trim: "black",
            },
          },
          {
            slot: "HANDS",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "SCARF",
            profile: "scarf",
            color: "gray",
          },
          {
            slot: "BELT",
            profile: "field-sash-pouch",
            color: "slate",
            materialColors: {
              cloth: "slate",
              leather: "black",
              secondary: "gray",
              metal: "silver",
              trim: "black",
            },
          },
          {
            slot: "SHOULDER",
            profile: "field-shoulder-guards",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
              cloth: "black",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-Z3vzT_0GsIgvRUfg9aNhQ-main-67c013c555e5.webp",
        "ai-sprite-20261018-Z3vzT_0GsIgvRUfg9aNhQ-thumbnail-89461a8a3b1e.png",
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "trousers-bb15e97355",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "brown",
              leather: "brown",
              metal: "black",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "ragged-wrap-tunic",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "brown",
              trim: "brown",
              leather: "brown",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "brown",
          },
          {
            slot: "BELT",
            profile: "field-sash-pouch",
            color: "brown",
            materialColors: {
              cloth: "black",
              leather: "brown",
              secondary: "brown",
              trim: "black",
              metal: "gray",
            },
          },
          {
            slot: "ARMS",
            profile: "cloth-wrist-wraps",
            color: "brown",
            materialColors: {
              cloth: "brown",
              trim: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "notched-field-blade",
            color: "gold",
            materialColors: {
              metal: "gold",
              trim: "brown",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
        ],
      },
      files: [
        "ai-sprite-20261019-v3-bCTTWqMLn_clRjR21aB2N-main-026fa96d4dcf.webp",
        "ai-sprite-20261019-v3-bCTTWqMLn_clRjR21aB2N-thumbnail-9f0e325d50e3.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "ember-body",
            color: "light",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "light",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "training-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-low-spikes",
            color: "red",
          },
          {
            slot: "CHEST",
            profile: "brawler-wrap-tunic",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "red",
              gem: "ink",
            },
          },
          {
            slot: "ARMS",
            profile: "cloth-wrist-wraps",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "flame-fists",
            color: "flame",
            materialColors: {
              gem: "flame",
              secondary: "flame-core",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-Pa4EvM_KWsTaKhnFjoSLo-main-5efcc27bdf94.webp",
        "ai-sprite-20261018-Pa4EvM_KWsTaKhnFjoSLo-thumbnail-71008d2dec18.png",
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-short",
            color: "gray",
          },
          {
            slot: "legs",
            profile: "training-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              secondary: "black",
              trim: "black",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "ragged-wrap-tunic",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "brown",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
          {
            slot: "ARMS",
            profile: "cloth-wrist-wraps",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "black",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-cmDVrDjtqNZx0-5drdUFg-main-a806a1211160.webp",
        "ai-sprite-20261018-cmDVrDjtqNZx0-5drdUFg-thumbnail-c3abd45a6376.png",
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "training-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              secondary: "black",
              trim: "black",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "field-wrap-top",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "black",
              trim: "black",
              leather: "brown",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
          {
            slot: "ARMS",
            profile: "cloth-wrist-wraps",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "black",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-UrAEVY5QvtQqKs-XB92PX-main-66ecba90b2d4.webp",
        "ai-sprite-20261018-UrAEVY5QvtQqKs-XB92PX-thumbnail-e6f338e601f6.png",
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-flowing",
            color: "black",
          },
          {
            slot: "legs",
            profile: "training-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              secondary: "black",
              trim: "black",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "ragged-wrap-tunic",
            color: "black",
            materialColors: {
              cloth: "charcoal",
              secondary: "black",
              trim: "black",
              leather: "brown",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "ARMS",
            profile: "cloth-wrist-wraps",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "black",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-wx3d7Kei4hg4oFdyC_RzA-main-6b13f590ed49.webp",
        "ai-sprite-20261018-wx3d7Kei4hg4oFdyC_RzA-thumbnail-fe753f05727b.png",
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hairstyle-8ce97878bc",
            color: "green",
          },
          {
            slot: "legs",
            profile: "training-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              secondary: "black",
              trim: "black",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "wind-robe",
            color: "green",
            materialColors: {
              cloth: "wind",
              secondary: "wind-mark",
              gem: "wind-mark",
              leather: "black",
            },
          },
          {
            slot: "BACK",
            profile: "wind-mantle",
            color: "green",
            materialColors: {
              cloth: "wind",
              secondary: "wind-mark",
              trim: "wind-edge",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-xGoYjB_ZkuHH8WPWRGapd-main-790ad439d27d.webp",
        "ai-sprite-20261018-xGoYjB_ZkuHH8WPWRGapd-thumbnail-f1cbbd4b876b.png",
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-spikes",
            color: "black",
          },
          {
            slot: "legs",
            profile: "training-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "brown",
              trim: "black",
              secondary: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "segmented-field-vest",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "gray",
              leather: "brown",
              trim: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "gray",
            materialColors: {
              cloth: "gray",
              trim: "gray",
              leather: "black",
              gem: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              leather: "brown",
              trim: "black",
            },
          },
          {
            slot: "LEGS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "brown",
            },
          },
          {
            slot: "HANDS",
            profile: "fingerless-gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "gray",
              leather: "black",
              trim: "brown",
            },
          },
          {
            slot: "ARMS",
            profile: "field-armguards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "brown",
            },
          },
          {
            slot: "BELT",
            profile: "field-sash-pouch",
            color: "brown",
            materialColors: {
              cloth: "black",
              leather: "brown",
              secondary: "brown",
              metal: "gray",
              trim: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "SHOULDER",
            profile: "field-shoulder-guards",
            color: "gray",
            materialColors: {
              cloth: "black",
              metal: "gray",
              trim: "black",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-SJs7nn-cUwy-VtLt_vMwC-main-1ce543afc1c1.webp",
        "ai-sprite-20261018-SJs7nn-cUwy-VtLt_vMwC-thumbnail-079d5f7ad07d.png",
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-spikes",
            color: "black",
          },
          {
            slot: "legs",
            profile: "training-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "brown",
              trim: "black",
              secondary: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "segmented-field-vest",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "gray",
            materialColors: {
              cloth: "gray",
              trim: "gray",
              leather: "black",
              gem: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              leather: "brown",
              trim: "black",
            },
          },
          {
            slot: "LEGS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "brown",
            },
          },
          {
            slot: "HANDS",
            profile: "fingerless-gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "gray",
              leather: "black",
              trim: "brown",
            },
          },
          {
            slot: "ARMS",
            profile: "field-armguards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "brown",
            },
          },
          {
            slot: "BELT",
            profile: "field-sash-pouch",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              secondary: "black",
              metal: "gray",
              trim: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "HAND_2",
            profile: "dagger",
            color: "silver",
            mirror: true,
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "SHOULDER",
            profile: "field-shoulder-guards",
            color: "gray",
            materialColors: {
              cloth: "black",
              metal: "gray",
              trim: "black",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-2ZF5jMvECgiNBgrr4icqk-main-bed7ec52b7fd.webp",
        "ai-sprite-20261018-2ZF5jMvECgiNBgrr4icqk-thumbnail-11412b99be5b.png",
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-spikes",
            color: "black",
          },
          {
            slot: "legs",
            profile: "training-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "brown",
              trim: "black",
              secondary: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "segmented-field-vest",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "brown",
              trim: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "gray",
            materialColors: {
              cloth: "gray",
              trim: "gray",
              leather: "black",
              gem: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              leather: "brown",
              trim: "black",
            },
          },
          {
            slot: "LEGS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "brown",
            },
          },
          {
            slot: "HAND_1",
            profile: "leaf-spear",
            color: "silver",
            materialColors: {
              metal: "silver",
              wood: "brown",
              leather: "black",
              trim: "gray",
            },
            mirror: false,
          },
          {
            slot: "HANDS",
            profile: "fingerless-gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "gray",
              leather: "black",
              trim: "brown",
            },
          },
          {
            slot: "ARMS",
            profile: "field-armguards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "brown",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-rKWmoT0Ez1q4r8jEqprWP-main-648922cea9c5.webp",
        "ai-sprite-20261018-rKWmoT0Ez1q4r8jEqprWP-thumbnail-ade046c3a5ce.png",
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-spikes",
            color: "black",
          },
          {
            slot: "legs",
            profile: "trousers-b7f297d1f5",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "crewneck-shirt",
            color: "green",
            materialColors: {
              cloth: "field-olive",
              trim: "field-olive",
              secondary: "field-olive",
            },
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
          {
            slot: "HAND",
            profile: "cloth-wrist-wraps",
            color: "black",
            materialColors: {
              leather: "black",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-TLtlZGcGRSNimPBmW8tWG-main-1e925a55691a.webp",
        "ai-sprite-20261018-TLtlZGcGRSNimPBmW8tWG-thumbnail-9a2d06bc81bc.png",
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
            profile: "head-soft",
            color: "light",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-tied",
            color: "blue",
          },
          {
            slot: "legs",
            profile: "river-wrap-trousers",
            color: "deep-indigo",
            materialColors: {
              cloth: "deep-indigo",
              secondary: "deep-indigo",
              trim: "black",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "river-wrap-tunic",
            color: "river-blue",
            materialColors: {
              cloth: "river-blue",
              secondary: "river-fold",
              trim: "river-fold",
              leather: "river-fold",
              gem: "wave-blue",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-Q4GyhaQHa24hx623r9c9J-main-27a7dbe0b0c7.webp",
        "ai-sprite-20261018-Q4GyhaQHa24hx623r9c9J-thumbnail-c56521fdb96b.png",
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-tied",
            color: "brown",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "brown",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
            materialColors: {
              cloth: "brown",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "ragged-wrap-tunic",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "brown",
              leather: "binding",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "brown",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
            materialColors: {
              leather: "black",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261019-v3-JBTjl1mvOWRfTPX0Igj03-main-d255a2fffa3a.webp",
        "ai-sprite-20261019-v3-JBTjl1mvOWRfTPX0Igj03-thumbnail-4db30c39b6e3.png",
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-spikes",
            color: "black",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "brown",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
            materialColors: {
              cloth: "brown",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "ragged-wrap-tunic",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "brown",
              leather: "binding",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
            },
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
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
            materialColors: {
              leather: "black",
            },
          },
          {
            slot: "NECKLACE",
            profile: "neck-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-I6bph15IwA0--iAwacxIn-main-1789ed5e0875.webp",
        "ai-sprite-20261018-I6bph15IwA0--iAwacxIn-thumbnail-d6de605cd022.png",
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "marsh-wrap-trousers",
            color: "marsh-trouser",
            materialColors: {
              cloth: "marsh-trouser",
              metal: "marsh-shadow",
              trim: "black",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "marsh-wrap-tunic",
            color: "marsh-olive",
            materialColors: {
              cloth: "marsh-olive",
              metal: "marsh-shadow",
              secondary: "charcoal",
              trim: "black",
              leather: "binding",
              gem: "water-blue",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-uHKd1WdCuaI9fkgjgiTwx-main-c5153e051a42.webp",
        "ai-sprite-20261018-uHKd1WdCuaI9fkgjgiTwx-thumbnail-cd2ea054fbe3.png",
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
            profile: "head-soft",
            color: "light",
            eyes: "blue",
          },
          {
            slot: "hair",
            profile: "river-braid",
            color: "blue",
          },
          {
            slot: "CHEST",
            profile: "river-wrap-tunic",
            color: "river-blue",
            materialColors: {
              cloth: "river-blue",
              secondary: "river-fold",
              trim: "river-fold",
              gem: "wave-blue",
              leather: "river-fold",
            },
          },
          {
            slot: "legs",
            profile: "river-wrap-trousers",
            color: "deep-indigo",
            materialColors: {
              cloth: "deep-indigo",
              secondary: "deep-indigo",
              trim: "black",
            },
          },
          {
            slot: "feet",
            profile: "sandals",
            color: "blue",
          },
        ],
      },
      files: [
        "ai-sprite-20261018-dyfMWA6XKYYW4hVkXVKIj-main-b924c89051a5.webp",
        "ai-sprite-20261018-dyfMWA6XKYYW4hVkXVKIj-thumbnail-371bb8ddf5c6.png",
      ],
    },
    {
      appearance: fieldNinjaAppearance({ sheath: true }),
      files: [
        "ai-sprite-20261018-k39_BaK1sl9v5XJtCSVE9-main-1f2ace64b05b.webp",
        "ai-sprite-20261018-k39_BaK1sl9v5XJtCSVE9-thumbnail-f1dce91d43bb.png",
      ],
    },
    {
      appearance: fieldNinjaAppearance({ shinWraps: "blue" }),
      files: [
        "ai-sprite-20261018--OLzmohHbypVgSE2uc2vk-main-894aae1672d4.webp",
        "ai-sprite-20261018--OLzmohHbypVgSE2uc2vk-thumbnail-d0a9048cd2aa.png",
      ],
    },
    {
      appearance: fieldNinjaAppearance({}),
      files: [
        "ai-sprite-20261018-1hWItxdiMIDC8IWOsDQ0d-main-498d624d99dc.webp",
        "ai-sprite-20261018-1hWItxdiMIDC8IWOsDQ0d-thumbnail-0df140741dff.png",
        "ai-sprite-20261018-USYQilNC5mu6XS6b2w22M-main-d505396d7bcc.webp",
        "ai-sprite-20261018-USYQilNC5mu6XS6b2w22M-thumbnail-d138b8a01989.png",
      ],
    },
    {
      appearance: fieldNinjaAppearance({ scarf: "blue", shinWraps: "blue" }),
      files: [
        "ai-sprite-20261018-4BtEg_Y_S6feRX2t0Hk5p-main-847e2c5f1525.webp",
        "ai-sprite-20261018-4BtEg_Y_S6feRX2t0Hk5p-thumbnail-7c984062b4ce.png",
        "ai-sprite-20261018-a0aW--enMMeCkrdtq9WBF-main-d343b5b3f241.webp",
        "ai-sprite-20261018-a0aW--enMMeCkrdtq9WBF-thumbnail-37dc6285aa89.png",
      ],
    },
    {
      appearance: fieldNinjaAppearance({ knife: true }),
      files: [
        "ai-sprite-20261018-DLo5FmA4_ApytoDvB1yKf-main-34ce4519e321.webp",
        "ai-sprite-20261018-DLo5FmA4_ApytoDvB1yKf-thumbnail-b9cc63272539.png",
        "ai-sprite-20261018-RNgpE8mdc6O-Sd2iH4Q00-main-d6f2f9ebc9ac.webp",
        "ai-sprite-20261018-RNgpE8mdc6O-Sd2iH4Q00-thumbnail-6a3237b7976a.png",
        "ai-sprite-20261018-RR6OfD7LM1qROoWCQq6hg-main-9e537af4b87a.webp",
        "ai-sprite-20261018-RR6OfD7LM1qROoWCQq6hg-thumbnail-2ba2faaef16a.png",
      ],
    },
    {
      appearance: fieldNinjaAppearance({ shinWraps: "blue", wristWraps: "blue" }),
      files: [
        "ai-sprite-20261018-J0qawUtTaCQ5VuX_LqWT_-main-a2c58e1ce993.webp",
        "ai-sprite-20261018-J0qawUtTaCQ5VuX_LqWT_-thumbnail-3326c542eb44.png",
      ],
    },
    {
      appearance: fieldNinjaAppearance({ knife: true, scarf: "black" }),
      files: [
        "ai-sprite-20261018-RDjBjfdMyxSGAeP_FomvB-main-83ade87802f4.webp",
        "ai-sprite-20261018-RDjBjfdMyxSGAeP_FomvB-thumbnail-3b78f8440c87.png",
      ],
    },
    {
      appearance: fieldNinjaAppearance({ shinWraps: "blue", top: "blue" }),
      files: [
        "ai-sprite-20261018-rH4BhUTsiQA2PjUqqjueY-main-f31b44f8385a.webp",
        "ai-sprite-20261018-rH4BhUTsiQA2PjUqqjueY-thumbnail-183eeb468936.png",
      ],
    },
    {
      appearance: fieldNinjaAppearance({ top: "blue" }),
      files: [
        "ai-sprite-20261018-SWSUdkqrTTBpDKGH1w2yq-main-e71ba5ce8a2e.webp",
        "ai-sprite-20261018-SWSUdkqrTTBpDKGH1w2yq-thumbnail-03d41ea05aa5.png",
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
            profile: "head-soft",
            color: "light",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-cowlick",
            color: "brown",
          },
          {
            slot: "FACE",
            profile: "round-spectacles",
            color: "black",
            materialColors: {
              metal: "black",
            },
          },
          {
            slot: "legs",
            profile: "training-wrap-trousers",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "blue",
            materialColors: {
              cloth: "blue",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "student-wrap-top",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "black",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "black",
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-CCxiEpGjKR-8vj92Q5uPP-main-b704895cdf3b.webp",
        "ai-sprite-20261018-CCxiEpGjKR-8vj92Q5uPP-thumbnail-120249a3b5f5.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "probe-dummy", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-rSKiAHdA6JYDzYjhsthAW-main-70c6f7159393.webp",
        "ai-sprite-20261018-rSKiAHdA6JYDzYjhsthAW-thumbnail-7d7bec3e91c9.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "blacksteel-medic", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-zBwc727cY8a8tggHngCRz-main-d4b6dd0270ff.webp",
        "ai-sprite-20261018-zBwc727cY8a8tggHngCRz-thumbnail-16113055eb74.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "unkei-no-kami", color: "brown" }],
      },
      files: [
        "ai-sprite-20261019-v3-6NVIZ4OQm9WFgHgXKqVIW-main-2d9263002e18.webp",
        "ai-sprite-20261019-v3-6NVIZ4OQm9WFgHgXKqVIW-thumbnail-56e7f95e9fe4.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "thornelure", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-eag7ofEvBUiO9nDfhuY1x-main-8c900bc0ebd4.webp",
        "ai-sprite-20261018-eag7ofEvBUiO9nDfhuY1x-thumbnail-abdf2cedb2da.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "drowned-gatekeeper", color: "brown" },
          { slot: "HAND_1", profile: "tide-anchor", color: "brown" },
        ],
      },
      files: ["YyxuQxc-OahHuIjbv7Iti.webp", "thumbnail-F52YANI5Bw_KSKqWrkimQ.png"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "shuten-doji", color: "brown" },
          { slot: "HAND_1", profile: "crimson-sake-cup", color: "brown" },
        ],
      },
      files: [
        "ai-sprite-20261018-JWdRhAsPRDODnXy0pfWVM-main-c3e3318d3aa5.webp",
        "ai-sprite-20261018-JWdRhAsPRDODnXy0pfWVM-thumbnail-27c59b216873.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "garden-sentinel", color: "brown" },
          { slot: "HAND_1", profile: "sentinel-leaves", color: "brown" },
        ],
      },
      files: [
        "ai-sprite-20261019-v3-_OluNOjftyWpMim3pKLrn-main-9890c06171f4.webp",
        "ai-sprite-20261019-v3-_OluNOjftyWpMim3pKLrn-thumbnail-4dcab3b9fc33.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "sand-golem", color: "brown" }],
      },
      files: [
        "ai-sprite-20261019-v3-yMWZ4urBoDnGmztJ6lCnH-main-89712109729d.webp",
        "ai-sprite-20261019-v3-yMWZ4urBoDnGmztJ6lCnH-thumbnail-37a739ac1d03.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "enrai-no-oni", color: "brown" }],
      },
      files: [
        "ai-sprite-20261019-v3-vfwx4WWKh6oIx_C_cN85D-main-a5e95521d796.webp",
        "ai-sprite-20261019-v3-vfwx4WWKh6oIx_C_cN85D-thumbnail-fef24e92adbd.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "shigekai", color: "brown" }],
      },
      files: [
        "ai-sprite-20261019-v3-PBuzkf3DOag-MxWqQ2d9H-main-8a5106812fde.webp",
        "ai-sprite-20261019-v3-PBuzkf3DOag-MxWqQ2d9H-thumbnail-b8e1df7b5e9b.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "demon-of-tsuki", color: "brown" },
          { slot: "HAND_1", profile: "eclipse-mace", color: "brown" },
        ],
      },
      files: [
        "ai-sprite-20261019-v3-kGvLf2fOt7AVSPumJGscA-main-f0547a4a7b14.webp",
        "ai-sprite-20261019-v3-kGvLf2fOt7AVSPumJGscA-thumbnail-c245cfe83161.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "titanic-destruction", color: "brown" },
          { slot: "HAND_1", profile: "inferno-edge", color: "brown" },
        ],
      },
      files: [
        "ai-sprite-20261018-Mzl0Xd5NeBqjsDYV__YVx-main-3f9e84e85d51.webp",
        "ai-sprite-20261018-Mzl0Xd5NeBqjsDYV__YVx-thumbnail-21b4c7b1bd58.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "kinmokuzai", color: "brown" }],
      },
      files: [
        "ai-sprite-20261019-v3-LIbrBQ9KR3AeHiIwZnGId-main-a025fce1a38b.webp",
        "ai-sprite-20261019-v3-LIbrBQ9KR3AeHiIwZnGId-thumbnail-35c79ef9b693.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "terriator-siege-mode", color: "brown" }],
      },
      files: [
        "Hzww9EQvYURJHX0sxpQvYURJhgs76VZtf9wxpMa13Cq0iOnr",
        "Hzww9EQvYURJvxjr0HEmSnXwslYEpV1yOeNL8gMtqhjPdf36",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "rock-golem", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-TVKloRX_SAakD6WBcQd1S-main-087f928c2f99.webp",
        "ai-sprite-20261018-TVKloRX_SAakD6WBcQd1S-thumbnail-33686e476e0a.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "ava-unmelting-terror", color: "brown" }],
      },
      files: ["YBzjUg34bvDAUCP6W7zX5.webp", "thumbnail-zPscbGCfOOh6jqoCVUcCX.png"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "ava-jolly-terror", color: "brown" }],
      },
      files: ["jq1lL9CqYjogDEUtUX3FC.webp", "thumbnail-_TAyOhNJdbXerBNhECDec.png"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "terriator-god-mode", color: "brown" },
          { slot: "HAND_1", profile: "sunfire-greatblade", color: "brown" },
        ],
      },
      files: [
        "Hzww9EQvYURJ7ywI7cXKPBOUWGyFuM4DlL1v5HNTZhkte0z6",
        "Hzww9EQvYURJITwHCjxfOewksxBoS1HQCihpL7c42Ky9uUFv",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "somen-shoko", color: "brown" }],
      },
      files: [
        "ai-sprite-20261019-v3-VvStGchROaGF7RBpdhIKP-main-65f52c97494c.webp",
        "ai-sprite-20261019-v3-VvStGchROaGF7RBpdhIKP-thumbnail-ce4e9b4ac743.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "yasei-no-seirei", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-PABaty97w16YWPOW65iT0-main-815013fbde9f.webp",
        "ai-sprite-20261018-PABaty97w16YWPOW65iT0-thumbnail-fdc87d63c36a.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "blackgate-reaver", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-EUi24F5GDK-8sY4WWQP2u-main-1c3d0400bfc6.webp",
        "ai-sprite-20261018-EUi24F5GDK-8sY4WWQP2u-thumbnail-c3709acfa516.png",
        "thumbnail-s02vq8dmbeZRLWVB_sFHv.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "tsukihana", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-0AWnoVjMebJo1-QzkaaOA-main-f0016bc3fe3d.webp",
        "ai-sprite-20261018-0AWnoVjMebJo1-QzkaaOA-thumbnail-3181c4aba39e.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "shimo-no-seirei", color: "brown" },
          { slot: "HAND_1", profile: "starfall-scepter", color: "brown" },
        ],
      },
      files: [
        "ai-sprite-20261018-nwdAs6QF4NG4huwhh5vmz-main-390f497021d8.webp",
        "ai-sprite-20261018-nwdAs6QF4NG4huwhh5vmz-thumbnail-d1d18d9e18aa.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "tetsuboku-no-mamori", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-e02hsRkt4zE-RsxhPrSJ8-main-a58d5e761d4f.webp",
        "ai-sprite-20261018-e02hsRkt4zE-RsxhPrSJ8-thumbnail-7d7fb0332253.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "seichin-no-mamori", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-OyR05D8xKtgJ99WJx905t-main-9dfd0e8e047a.webp",
        "ai-sprite-20261018-OyR05D8xKtgJ99WJx905t-thumbnail-88e1b8167454.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "kori-no-seirei", color: "brown" },
          { slot: "HAND_1", profile: "frost-chime", color: "brown" },
        ],
      },
      files: [
        "ai-sprite-20261019-v3-H9Ozvg5YEwdaLTBKaF7aP-main-7005b755358f.webp",
        "ai-sprite-20261019-v3-H9Ozvg5YEwdaLTBKaF7aP-thumbnail-92fdc866b6ff.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "sabaku-no-yurei", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-adfgg3B6xMCtw5mf2FTxA-main-3de71b7d6efb.webp",
        "ai-sprite-20261018-adfgg3B6xMCtw5mf2FTxA-thumbnail-f22e36c95168.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "sayo", color: "brown" }],
      },
      files: ["OLKd4WHp6L6sfKryD87dU.webp", "thumbnail-hz7JaKRMtOtxMPQm7G0zs.png"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "ethereal-spirit", color: "brown" },
          { slot: "HAND_1", profile: "spirit-wisps", color: "brown" },
        ],
      },
      files: [
        "ai-sprite-20261018-mMdDmmbqF3FPC4GsM_b4n-main-ebf381be4318.webp",
        "ai-sprite-20261018-mMdDmmbqF3FPC4GsM_b4n-thumbnail-46ec90a45115.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "the-silence", color: "brown" }],
      },
      files: [
        "che_pl5-gAh1TVUwE3g7w.webp",
        "thumbnail-eDc9Qb4YJDhNqPSPAgUQM.png",
        "thumbnail-mjQHTlNNMeIOjyNeMfEgD.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "glasshade", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-8q6pd_yZyYVcVPHUHVkoF-main-014a341b5ebd.webp",
        "ai-sprite-20261018-8q6pd_yZyYVcVPHUHVkoF-thumbnail-b1061290c833.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "jelly-chakra-beast", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-msKodzIJSH2J_BO-1FCIN-main-e70949e38b48.webp",
        "ai-sprite-20261018-msKodzIJSH2J_BO-1FCIN-thumbnail-20c93744c8ea.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "ashen-wisp", color: "brown" }],
      },
      files: ["fzjKW_Cmyx1Jg4StJYuoe.png", "thumbnail-E4oow8_Goh5iwZskuFQzT.png"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "thalmyr", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-0EnSqDfISrmyrSLM7HgLW-main-535331f82dec.webp",
        "ai-sprite-20261018-0EnSqDfISrmyrSLM7HgLW-thumbnail-768919b16688.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "veylan", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-3TsBQVWHGoIjvduoYNQlD-main-704c5e1aeee8.webp",
        "ai-sprite-20261018-3TsBQVWHGoIjvduoYNQlD-thumbnail-56c8b7a56b75.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "blazdrift", color: "brown" }],
      },
      files: [
        "ai-sprite-20261019-v3-QkeO3FM0wjewDRCcWzUFP-main-1f83d89a38be.webp",
        "ai-sprite-20261019-v3-QkeO3FM0wjewDRCcWzUFP-thumbnail-45fa4db76d77.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "spintret", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-T4iLiYblNMxBHmyCfVp3K-main-9a0021fec3b2.webp",
        "ai-sprite-20261018-T4iLiYblNMxBHmyCfVp3K-thumbnail-2e07ee811103.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "warped-taka", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-kPCr_dLz14u5Ky1WhjRAb-main-e54c32933f91.webp",
        "ai-sprite-20261018-kPCr_dLz14u5Ky1WhjRAb-thumbnail-23c0303d0739.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "vinny-drumstick", color: "brown" }],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIz9qP7GWEt6zkoaRDLdSZETu5XYg9icKxsqHCr",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "jellyfish", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-1WAgDucRwcwGZ_yQ9r0uN-main-d65185a35b24.webp",
        "ai-sprite-20261018-1WAgDucRwcwGZ_yQ9r0uN-thumbnail-a17ad2667b43.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "undyne", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-8KnFxOna86ig2ierNDRvN-main-fe8e96c7eaa3.webp",
        "ai-sprite-20261018-8KnFxOna86ig2ierNDRvN-thumbnail-c88e33dc1cc7.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "brassel", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-Fuu-PW-W30kuQOOlN_YEP-main-85dd08f728aa.webp",
        "ai-sprite-20261018-Fuu-PW-W30kuQOOlN_YEP-thumbnail-db7c60c0675a.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "byakuho", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-KB4S6xvKDDhv4wDvMuQuJ-main-8ed0034cf55f.webp",
        "ai-sprite-20261018-KB4S6xvKDDhv4wDvMuQuJ-thumbnail-68b8a19ddb9e.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "nyxara", color: "brown" }],
      },
      files: ["rOMXD5Vz5M6u7wWalTdDT.png", "thumbnail-3LbqumbhDTnnsEAZYIolN.png"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "aery", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-dpp9mShY4DbLT5Ae58SCf-main-a14c4122985c.webp",
        "ai-sprite-20261018-dpp9mShY4DbLT5Ae58SCf-thumbnail-1a59211e89f3.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "azir", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-oPeKAnZh2Gd57yX1IR9aM-main-23ada361e4ad.webp",
        "ai-sprite-20261018-oPeKAnZh2Gd57yX1IR9aM-thumbnail-ab1576429dd4.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "kaeruun", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018--DHFxpBupYMiCUxTOekGf-main-90889d0e393a.webp",
        "ai-sprite-20261018--DHFxpBupYMiCUxTOekGf-thumbnail-14e062983c2f.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "pyrrakai", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-S18oJw3ucXF3UaE4RWpIH-main-acb8b1fd80fc.webp",
        "ai-sprite-20261018-S18oJw3ucXF3UaE4RWpIH-thumbnail-44822ab3aa4c.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "varkesh", color: "brown" }],
      },
      files: ["3k_CqsA7p_0YgRNcE3UYr.png", "thumbnail-8Rje6p7rFKcniqrJJGcHA.png"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "baby-diamond", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-11NiR7_xqwK5N6yps12_k-main-e36d0c63a776.webp",
        "ai-sprite-20261018-11NiR7_xqwK5N6yps12_k-thumbnail-d56335274991.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "baby-emerald", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-XMlYJ6wB8XCd-iW2J9Mui-main-20f79d272835.webp",
        "ai-sprite-20261018-XMlYJ6wB8XCd-iW2J9Mui-thumbnail-642ad4edad2e.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "toto-baby-dragon", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-BuyM_4fl_NPR0BgF8oKAw-main-322317884a0d.webp",
        "ai-sprite-20261018-BuyM_4fl_NPR0BgF8oKAw-thumbnail-62b7bcebd749.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "monster-of-the-moon", color: "brown" }],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzkrBVT7gTEWCgRcq1QomvB3suLUXxZJ6AS4YV",
        "thumbnail-0Rx12R5DgXXvcqnOqNAUq.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "cinderclaw-prowler", color: "brown" }],
      },
      files: ["d6iSIL7riB5EKgzAt3QUX.png", "thumbnail-v6llZ-uxJbcMSvcwUcxJY.png"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "red-fox", color: "brown" }],
      },
      files: [
        "Hzww9EQvYURJ7doh07TXKPBOUWGyFuM4DlL1v5HNTZhkte0z",
        "Hzww9EQvYURJeEAnmJyV3OvUJQExAi0bGoIZDF74LqSnHRdp",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "mutated-spider", color: "brown" }],
      },
      files: ["ai-sprite-20261018-cljwj43ij000008ml4c2xho09-main-553094dd3b5c.webp"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "jurogumo", color: "brown" },
          { slot: "HAND_1", profile: "scarlet-web-parasol", color: "brown" },
        ],
      },
      files: [
        "ai-sprite-20261018-CJIymnUOxaIntPLmwABoz-main-da84a2869647.webp",
        "ai-sprite-20261018-CJIymnUOxaIntPLmwABoz-thumbnail-b68ddb0ab8c8.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "sandstalker", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-LIRaoHHoP0huRdr0vpsPm-main-bbad7f074162.webp",
        "ai-sprite-20261018-LIRaoHHoP0huRdr0vpsPm-thumbnail-50b865799c98.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "ember-fox", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-AFCsgwxOdlWwV5cwxEfN8-main-986c91c5976f.webp",
        "ai-sprite-20261018-AFCsgwxOdlWwV5cwxEfN8-thumbnail-e2b929e9f3d6.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "red-deer", color: "brown" }],
      },
      files: [
        "Hzww9EQvYURJ4WXu7AlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3",
        "Hzww9EQvYURJpmpakTbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "sin-of-envy-prime", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-8jH9KrbXQsckLCtzt2dYB-main-a367b8933701.webp",
        "ai-sprite-20261018-8jH9KrbXQsckLCtzt2dYB-thumbnail-65b87a0e3ea0.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "tundra-reindeer", color: "brown" }],
      },
      files: [
        "Hzww9EQvYURJQliNhS6jhzBPya1rwfCIqOTU0cV5xgsMeo3u",
        "Hzww9EQvYURJck9gMtSnxBpQqGNDcTHbLmYz8uXAl3oa54ti",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "sad-puppy", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-oY4j0GzdZ_VUQSU45lPKx-main-df6c29e810c1.webp",
        "ai-sprite-20261018-oY4j0GzdZ_VUQSU45lPKx-thumbnail-4f18e99f6aa5.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "mega-triceranuggy", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-o3f0Z2uojGwDelp3fFnxU-main-554948137db1.webp",
        "ai-sprite-20261018-o3f0Z2uojGwDelp3fFnxU-thumbnail-05fe355f75eb.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "bristleback-boar", color: "brown" }],
      },
      files: [
        "Hzww9EQvYURJ1zlgKAM6bo95WClq4K0wxZUmJcvThgdVenO3",
        "Hzww9EQvYURJZO9XkcGaYQrBIUTu69nkMxWmS4ah0O7LVCp8",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "ice-bear", color: "brown" }],
      },
      files: [
        "Hzww9EQvYURJdqXmGaP62PI3ciLaYzgVX8FopBADxSrGmvQl",
        "Hzww9EQvYURJzVSXEzemvaQu94EYJs8HpxVzofny6iPtbgCZ",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "dune-camel", color: "brown" }],
      },
      files: [
        "Hzww9EQvYURJnQltfp5mojJ0EqeDCvBrNmZaXVdY97gSpOWi",
        "Hzww9EQvYURJwR88llT2j854CWbaITZyegfXimvd7s16cO0h",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "kugatsunagi", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-87b1bO9k4SI81KBYNoM8M-main-902d7ba56063.webp",
        "ai-sprite-20261018-87b1bO9k4SI81KBYNoM8M-thumbnail-308d3f3b4bd3.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "shaper", color: "brown" },
          { slot: "HAND_1", profile: "sotek-staff", color: "brown" },
        ],
      },
      files: [
        "ai-sprite-20261018-uyFMFCdXQecgu8YaJZoC9-main-9fb6fda3abcf.webp",
        "ai-sprite-20261018-uyFMFCdXQecgu8YaJZoC9-thumbnail-cef0333bc431.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "shaper", color: "brown" },
          { slot: "HAND_1", profile: "shaper-staff", color: "brown" },
        ],
      },
      files: [
        "ai-sprite-20261018-xGwIYBJ_qB6iidL3GAhy8-main-2d9d7402c73f.webp",
        "ai-sprite-20261018-xGwIYBJ_qB6iidL3GAhy8-thumbnail-a6e940413610.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "glimmermoth", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-fPHbAdToPNequ4j99Cpxp-main-2b8dbba072bf.webp",
        "ai-sprite-20261018-fPHbAdToPNequ4j99Cpxp-thumbnail-8ae317aed292.png",
        "ai-sprite-20261018-lQ45KotWMFRZq26vC6uU6-main-d45a62281c70.webp",
        "ai-sprite-20261018-lQ45KotWMFRZq26vC6uU6-thumbnail-73008c234754.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "moonprowler", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-ld7Cd-yHU15NwRKyjToZs-main-712ba972678c.webp",
        "ai-sprite-20261018-ld7Cd-yHU15NwRKyjToZs-thumbnail-735d22a2c5e8.png",
        "ai-sprite-20261018-m5TczoVfGqq-Cd4w3S1_H-main-15e856d42bea.webp",
        "ai-sprite-20261018-m5TczoVfGqq-Cd4w3S1_H-thumbnail-c24a0e4d25c1.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "triceranuggy", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-TYhE00BWPfvZNpcLgf1xB-main-cbcfc46afad1.webp",
        "ai-sprite-20261018-TYhE00BWPfvZNpcLgf1xB-thumbnail-172e4ce4a3a3.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "rust-ferret", color: "brown" }],
      },
      files: [
        "ai-sprite-20261019-v3-R9JRTtK3cZubEWUMbEkfL-main-462575c801e7.webp",
        "ai-sprite-20261019-v3-R9JRTtK3cZubEWUMbEkfL-thumbnail-49b5180b96e1.png",
        "ai-sprite-20261019-v3-gtku8xki8WJ3K1xob5oG_-main-4de6b6a51c0d.webp",
        "ai-sprite-20261019-v3-gtku8xki8WJ3K1xob5oG_-thumbnail-b2bc4d8ec5b8.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "owlcat", color: "brown" }],
      },
      files: [
        "ai-sprite-20261019-v3-HS5pnbz_JDK43lNDBEoig-main-54ec6e702cf1.webp",
        "ai-sprite-20261019-v3-HS5pnbz_JDK43lNDBEoig-thumbnail-42c165fc69b3.png",
        "ai-sprite-20261019-v3-Y3P_iJ-9AyD-p77V0WxBv-main-c547fa9405e2.webp",
        "ai-sprite-20261019-v3-Y3P_iJ-9AyD-p77V0WxBv-thumbnail-5339c793abdc.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "moss-wolf", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-AkGY27OK7lNmxvGAcGtJr-main-021b7ed4985f.webp",
        "ai-sprite-20261018-AkGY27OK7lNmxvGAcGtJr-thumbnail-54656710f2f2.png",
        "ai-sprite-20261018-jl0lSpkKsqBYl0xjONEKd-main-8201b69b8e76.webp",
        "ai-sprite-20261018-jl0lSpkKsqBYl0xjONEKd-thumbnail-411303edd94e.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "larry", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-_-LABA3r7vwogsQ4O3ALq-main-32ffee104eae.webp",
        "ai-sprite-20261018-_-LABA3r7vwogsQ4O3ALq-thumbnail-c52bcd1f1e76.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "cryverin", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-d_rZiKu5QtovK1qQJKZEK-main-d6f0304bb8a7.webp",
        "ai-sprite-20261018-d_rZiKu5QtovK1qQJKZEK-thumbnail-65bdc77b48c7.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "uramaru", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-PqybaYn519lgLjF8SDp3O-main-1816d18ab8f8.webp",
        "ai-sprite-20261018-PqybaYn519lgLjF8SDp3O-thumbnail-149a44525ec0.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "ancient-wood-golem", color: "brown" }],
      },
      files: [
        "ai-sprite-20261019-v3-N9CRRwZYydlBAxxDlQ4-q-main-f13491a639d9.webp",
        "ai-sprite-20261019-v3-N9CRRwZYydlBAxxDlQ4-q-thumbnail-e8a7d87f4e6a.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "shrine-guardian", color: "brown" }],
      },
      files: [
        "ai-sprite-20261019-v3-MJMzOE67Cx2YP3NX8SAbh-main-62275f8e945c.webp",
        "ai-sprite-20261019-v3-MJMzOE67Cx2YP3NX8SAbh-thumbnail-59d692005017.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "sandling", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-G8RPruFGyWX818aSlmIwJ-main-516044048eb0.webp",
        "ai-sprite-20261018-G8RPruFGyWX818aSlmIwJ-thumbnail-1b903592f875.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "isonade", color: "brown" }],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzpFzeu2CToatIj3q1EcUVmCM7KRrQ2d4ObS0H",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "mommy-shark", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-4RhSfEUz7JERt9N8txxIi-main-0ca879ee5c75.webp",
        "ai-sprite-20261018-4RhSfEUz7JERt9N8txxIi-thumbnail-9589375d2d0b.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "poison-salamander", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-WsxviOuT_lkmv2TErd8L3-main-e96bb579be70.webp",
        "ai-sprite-20261018-WsxviOuT_lkmv2TErd8L3-thumbnail-7cfed3f5f284.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "komodo-dragon", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-sxx4aPbgm0p71fG8yP4wp-main-7b4705f89df6.webp",
        "ai-sprite-20261018-sxx4aPbgm0p71fG8yP4wp-thumbnail-a1cb7dadb83b.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "reptile-king", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-Bq8WA_8nIM_SYGnOblCDs-main-e2767456e3cd.webp",
        "ai-sprite-20261018-Bq8WA_8nIM_SYGnOblCDs-thumbnail-e4e337e34258.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "white-christmas-tree", color: "brown" }],
      },
      files: ["8rszGr5EN8qhMl8tFAttw.png"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "cindermaw-hound", color: "brown" }],
      },
      files: [
        "9O50ShzZITygntGh-0_RT.png",
        "ai-sprite-20261018-13YpZRD2NcUjfCzJsV9oW-thumbnail-85bc7d1ea48e.png",
        "thumbnail-Fd2RMe1VrcPdCbs3307Yo.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "hellfire-hound", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018--xF_-Uz5lF83yLGpQW2Z1-main-f45f00b90e65.webp",
        "ai-sprite-20261018--xF_-Uz5lF83yLGpQW2Z1-thumbnail-2917d7e0b82f.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "nuee", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-oqeo5ssoyR4XlfOEWENbp-main-53d044f23599.webp",
        "ai-sprite-20261018-oqeo5ssoyR4XlfOEWENbp-thumbnail-c23eeae0ca9e.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "iron-aberration", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-Rm9ejZjCEvWZD0JG3Slmm-main-9f54876023ff.webp",
        "ai-sprite-20261018-Rm9ejZjCEvWZD0JG3Slmm-thumbnail-e365d518ba96.png",
        "thumbnail-i-Gf9IhhVRQFhvfqcaFhL.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "white-wolf", color: "brown" }],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzZNjzN7OEvfCFMTLrpcik3uOxoG8maVq2nJR6",
        "thumbnail-DCycLZR736PJ9tEMEoMRl.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "chakra-rift", color: "brown" }],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzPdVceELO23pR7lfVXK58YSMqjdWDakGBhJAT",
        "thumbnail-64j0C2CO8glAONdcCVX4Z.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "feathered-enforcer", color: "brown" }],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIze7ZeAL9S8VReqhaitN7XMmEsl9YOz6rxW2kD",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "gobblefather", color: "brown" },
          { slot: "HAND_1", profile: "sunlit-corn", color: "brown" },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzUKZm0L4tgG54rhZmyW79QeA2jMJuavVRloUz",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "don-giblet", color: "brown" },
          { slot: "HAND_1", profile: "gilded-ledger", color: "brown" },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIz6g1tEQaB7NEUrDZFf5xPoqvmVXlzdJtb13hS",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "feathered-accountant", color: "brown" },
          { slot: "HAND_1", profile: "counting-kit", color: "brown" },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIz4XahL3ZAqlIcWXTdkU8Gpz39eEjMFSVxv7r6",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "corn-collector", color: "brown" },
          { slot: "HAND_1", profile: "harvest-cob", color: "brown" },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzMGhvHacLXcweuU7CfBRq2T3S1iWhVAz8GlbQ",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "baby-wocky", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-lrkoOwoDW2utSOeO_poNG-main-fc27ef0546ab.webp",
        "ai-sprite-20261018-lrkoOwoDW2utSOeO_poNG-thumbnail-84e0e68ed105.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "hoard-mimic", color: "brown" }],
      },
      files: ["YSiQ76pzX3Pn9VlGHwiJ9.png"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "lord-pengu", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-R_mDOir0ApMKBiui3aLiw-main-ed714b749625.webp",
        "ai-sprite-20261018-R_mDOir0ApMKBiui3aLiw-thumbnail-0083ae3b5c86.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "shaman-knight", color: "brown" },
          { slot: "HAND_1", profile: "sunbird-flames", color: "original" },
        ],
      },
      files: [
        "ai-sprite-20261018-jQQD9CqybpYq_XKRGblGe-main-c35385c3e527.webp",
        "ai-sprite-20261018-jQQD9CqybpYq_XKRGblGe-thumbnail-526529f1daf7.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "tony-drumstick", color: "brown" },
          { slot: "HAND_1", profile: "crisp-drumstick", color: "brown" },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzzPJaULqGCwEMtdvPNhSpnWyFZT4jsBmHgYIl",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "mr-waddles", color: "brown" }],
      },
      files: [
        "ai-sprite-20261019-v3-a0FYTNLNsLO50Ltl9X-A5-main-358b9c0da3cd.webp",
        "ai-sprite-20261019-v3-a0FYTNLNsLO50Ltl9X-A5-thumbnail-cab03610faf2.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "kappa-creature", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-9zteAgVlXWDTDzxSS4Jxm-main-f289124ddeeb.webp",
        "ai-sprite-20261018-9zteAgVlXWDTDzxSS4Jxm-thumbnail-0bdb6ce29d1a.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "luzzel", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-px11YTstH3oan7Bw3edRq-main-c5a3510a61b7.webp",
        "ai-sprite-20261018-px11YTstH3oan7Bw3edRq-thumbnail-da9614c0d1a9.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "meadow-rabbit", color: "brown" }],
      },
      files: [
        "Hzww9EQvYURJaRTOkIYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk",
        "Hzww9EQvYURJrbBd5thuJPmdY8zI2ptZXAoEj1c6BMKvrQOx",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "goodius-boyicus", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-W6ofbyqJ8sh2gwNh2BcEJ-main-3c6d9a5fc45c.webp",
        "ai-sprite-20261018-W6ofbyqJ8sh2gwNh2BcEJ-thumbnail-51db44bef39f.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "titanboa", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-Gvl__65z9lZRZtPZP_zQR-main-9ccdf820b920.webp",
        "ai-sprite-20261018-Gvl__65z9lZRZtPZP_zQR-thumbnail-7b89377c39e7.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "golden-tortoise", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-y07BRyFf73zFzoEJIWwNY-main-7837a8ef1bf5.webp",
        "ai-sprite-20261018-y07BRyFf73zFzoEJIWwNY-thumbnail-e5fc3bf3a795.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "wild-boar", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-clik9wzuy000109l650ds0x6x-main-e0f3959556ff.webp",
        "ai-sprite-20261018-clik9wzuy000109l650ds0x6x-thumbnail-e055a59497f6.png",
        "thumbnail-v1lrQObdYCqespC7DJwmn.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "core-horror", color: "brown" }],
      },
      files: [
        "ai-sprite-20261019-v3-AQi-bHJ-5tHXtxrnc0P9E-main-c26f9dc4befc.webp",
        "ai-sprite-20261019-v3-AQi-bHJ-5tHXtxrnc0P9E-thumbnail-7076d3c1e93c.png",
        "thumbnail-y-10Peykohds9ae1I3n3L.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "badgertle", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-g3H-6AdPLopNL92v6ig66-main-9f002cb62884.webp",
        "ai-sprite-20261018-gHPiwKQMYdf5-M1kfdom_-main-9f002cb62884.webp",
        "ai-sprite-20261018-g3H-6AdPLopNL92v6ig66-thumbnail-3f02ba87ed94.png",
        "ai-sprite-20261018-gHPiwKQMYdf5-M1kfdom_-thumbnail-3f02ba87ed94.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "diamond-dragon", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-KluiFx_j3tHNZ1AMKaP8G-main-ac8a8197aa50.webp",
        "ai-sprite-20261018-ptmGFL_TzA0UdwCmfhKkB-main-ac8a8197aa50.webp",
        "ai-sprite-20261018-KluiFx_j3tHNZ1AMKaP8G-thumbnail-5f79d99a39c1.png",
        "ai-sprite-20261018-ptmGFL_TzA0UdwCmfhKkB-thumbnail-5f79d99a39c1.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "subaku-demon", color: "brown" },
          { slot: "HAND_1", profile: "duneguard-spears", color: "brown" },
        ],
      },
      files: [
        "ai-sprite-20261018-zNKfCfR5EoZfF5Ulf0fLC-main-c8c30a858625.webp",
        "ai-sprite-20261018-zNKfCfR5EoZfF5Ulf0fLC-thumbnail-179ae2e7becb.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "amaterasu-totem", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-q5f2tkQmAGPp_9ey8n2aP-main-5dec5d234ae0.webp",
        "ai-sprite-20261018-q5f2tkQmAGPp_9ey8n2aP-thumbnail-8d4e7c639ff5.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "core-canister", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-frc9LTxqQlM7mncG4VZGK-main-6011ef9feb19.webp",
        "ai-sprite-20261018-frc9LTxqQlM7mncG4VZGK-thumbnail-1fc56ae66e53.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "daikokuten-totem", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-L1oiR2oDJGmkLSSiutP4u-main-40ef0b8d73d3.webp",
        "ai-sprite-20261018-L1oiR2oDJGmkLSSiutP4u-thumbnail-aaefca76463e.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "tsukuyomi-totem", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-cR_GDxFwU24HDem77k9NV-main-c14f26860ee8.webp",
        "ai-sprite-20261018-cR_GDxFwU24HDem77k9NV-thumbnail-80f566d62964.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "watatsumi-totem", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-FrcrpaFGmQ1HTrZnAgpxI-main-61c4db5fba5b.webp",
        "ai-sprite-20261018-FrcrpaFGmQ1HTrZnAgpxI-thumbnail-edd79d787811.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "underworld-gate", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-1NGM2WYa_2dakRAZFKc3f-main-ad8605801f0b.webp",
        "ai-sprite-20261018-1NGM2WYa_2dakRAZFKc3f-thumbnail-d1b65267feeb.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "candelabra-wraith", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-nyT-FDJIWlOxWQjDBBsCP-main-79ce8a1aac70.webp",
        "ai-sprite-20261018-nyT-FDJIWlOxWQjDBBsCP-thumbnail-cd62219134f1.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "kajioka", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-BYQd4zncGI2tvvoen1SEa-main-2cf86ba944be.webp",
        "ai-sprite-20261018-BYQd4zncGI2tvvoen1SEa-thumbnail-2e14972a1b2e.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "fujin-totem", color: "brown" }],
      },
      files: [
        "ai-sprite-20261019-v3-9IRSL39wl4k5vLEXd-32D-main-76dcd0f5d944.webp",
        "ai-sprite-20261019-v3-9IRSL39wl4k5vLEXd-32D-thumbnail-5665880616ff.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "okami-totem", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-d2pm8ZOqkoIbuFHtctUkM-main-6041d399e6fd.webp",
        "ai-sprite-20261018-d2pm8ZOqkoIbuFHtctUkM-thumbnail-e4a3fae541e8.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "seal-charge", color: "brown" }],
      },
      files: [
        "ai-sprite-20261018-wTgO-Q32caSSd0is1QIS7-main-067335f147b0.webp",
        "ai-sprite-20261018-wTgO-Q32caSSd0is1QIS7-thumbnail-c5b14e106610.png",
        "thumbnail-EjNMeejenDy9Bo3vcf5B1.png",
      ],
    },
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
      files: [
        "Hzww9EQvYURJ2HlPwhynMXlcRpYmJ5do0zKw4Qx6PVEtBa9b",
        "ai-sprite-20261018-7GYw-Bj5wEPth1WvJB5RI-main-11abb3c5ac23.webp",
        "ai-sprite-20261018-7GYw-Bj5wEPth1WvJB5RI-thumbnail-17bd65e66774.png",
      ],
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
          { slot: "HEAD", profile: "headwear-54ce832f68", color: "black" },
          { slot: "NECKLACE", profile: "scarf", color: "orange" },
          { slot: "BELT", profile: "sash", color: "brown" },
          {
            slot: "HAND_1",
            profile: "paired-katana",
            color: "silver",
            materialColors: { metal: "silver", leather: "black", trim: "gray" },
          },
          {
            slot: "HEADBAND",
            profile: "headband",
            color: "black",
            materialColors: { cloth: "black", secondary: "gray" },
          },
        ],
      },
      files: [
        "Hzww9EQvYURJHzcxhkQvYURJhgs76VZtf9wxpMa13Cq0iOnr",
        "Hzww9EQvYURJtxxDnnmUYJDfpFXWm3nrcPluEtIZqyLkaSV1",
        "ai-sprite-20261018-7T_S65RAV7gVg9AsfKlMK-main-56947ece2205.webp",
        "ai-sprite-20261018-7T_S65RAV7gVg9AsfKlMK-thumbnail-4f06a4726b3a.png",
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
        "ai-sprite-20261019-v3-8Zb-tCyDv56qXWMtYR52O-main-863a4993bae9.webp",
        "ai-sprite-20261019-v3-8Zb-tCyDv56qXWMtYR52O-thumbnail-18c2350f16a0.png",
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
              wraps: "black",
            },
          },
          { slot: "BELT", profile: "sash", color: "black" },
          { slot: "HAND", profile: "gloves", color: "black" },
        ],
      },
      files: [
        "Hzww9EQvYURJFz3mToG2iOewJtjGzvNcmEX3TBnoSfMDZPH4",
        "ai-sprite-20261018-0u86UviUkzLpJqHkHAGjG-main-792eeac07064.webp",
        "ai-sprite-20261018-0u86UviUkzLpJqHkHAGjG-thumbnail-51e9333a5cca.png",
      ],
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
      files: [
        "Hzww9EQvYURJOyy9xQVHevxIThUauQkGJEBY3D2cPqy8f5sp",
        "ai-sprite-20261019-v3-5B27WnJCI4qoym-T5QeQ3-main-574318727ff0.webp",
        "ai-sprite-20261019-v3-5B27WnJCI4qoym-T5QeQ3-thumbnail-7448f38f3af5.png",
      ],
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
      files: [
        "Hzww9EQvYURJUWiiuGPILCIhwPniJ69VxpvAbTDWkOyGzS8r",
        "ai-sprite-20261018-74xF0NHo17yxa4NbdcCeq-main-816efed564b3.webp",
        "ai-sprite-20261018-74xF0NHo17yxa4NbdcCeq-thumbnail-5eee4534bd5d.png",
      ],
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
      files: [
        "Hzww9EQvYURJUWvGOYUILCIhwPniJ69VxpvAbTDWkOyGzS8r",
        "ai-sprite-20261018-57HSSIgFAuUiFFzJH8n7g-main-d7f03e1523e0.webp",
        "ai-sprite-20261018-57HSSIgFAuUiFFzJH8n7g-thumbnail-13bbe9a1cd98.png",
      ],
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
      files: [
        "Hzww9EQvYURJQDFel1jhzBPya1rwfCIqOTU0cV5xgsMeo3u2",
        "ai-sprite-20261018-C87dej_zb3p1JcpkoFsjn-main-3bbf8e324534.webp",
        "ai-sprite-20261018-C87dej_zb3p1JcpkoFsjn-thumbnail-aeb91f1e1f31.png",
      ],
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
      files: [
        "Hzww9EQvYURJUWX1a0ILCIhwPniJ69VxpvAbTDWkOyGzS8rM",
        "ai-sprite-20261018-9dixqe9EOZgFA0_-qo0oB-main-289c0f06daef.webp",
        "ai-sprite-20261018-9dixqe9EOZgFA0_-qo0oB-thumbnail-e812ba10b873.png",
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
      files: [
        "061acfd1-d3c6-4cf7-b055-46483e03b4c4-9b12xj.png",
        "ai-sprite-20261018-97U7ui81xEMFFVz1Isn-z-main-17401b3d5ba7.webp",
        "ai-sprite-20261018-97U7ui81xEMFFVz1Isn-z-thumbnail-db5af56b34dd.png",
      ],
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
      files: [
        "Hzww9EQvYURJ6sTnvrDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH",
        "ai-sprite-20261018-CDrv0pENw8HPXzrHEhzv--main-8b8a7ce920e0.webp",
        "ai-sprite-20261018-CDrv0pENw8HPXzrHEhzv--thumbnail-9d9ce63610d3.png",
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
      files: [
        "Hzww9EQvYURJpHUDxtbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D",
        "ai-sprite-20261018-1NPyinrS1ihiYlZK9dtjK-main-f426cec29ce3.webp",
        "ai-sprite-20261018-1NPyinrS1ihiYlZK9dtjK-thumbnail-49100470ac9f.png",
      ],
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
      files: [
        "Hzww9EQvYURJQNreYGjhzBPya1rwfCIqOTU0cV5xgsMeo3u2",
        "ai-sprite-20261018-8qER-JhOO0qVwLt6h_4YC-main-4f2d3c2b1cf7.webp",
        "ai-sprite-20261018-8qER-JhOO0qVwLt6h_4YC-thumbnail-b46a2660ee54.png",
      ],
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
          { slot: "bandana", profile: "bandana", color: "brown" },
          { slot: "BELT", profile: "sash", color: "brown" },
        ],
      },
      files: [
        "Hzww9EQvYURJv4LkhhEmSnXwslYEpV1yOeNL8gMtqhjPdf36",
        "ai-sprite-20261018-68rxfOxV_k6fD8QetaMBe-main-6c7a0c968a66.webp",
        "ai-sprite-20261018-68rxfOxV_k6fD8QetaMBe-thumbnail-9ff216bf799c.png",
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
      files: [
        "ai-sprite-20261018-gocAYWKP6NwO3YXFHfPV_-main-60ab311f15ee.webp",
        "thumbnail-bMJj0jLcObPwO84NFeWxc.png",
        "thumbnail-XcjhWEuzCNZYneW9QacOJ.png",
        "thumbnail-FqmDVkWfKnl7mCk6pVmec.png",
        "thumbnail-FmmU1WNJTprnaqpUkesqN.png",
        "thumbnail-4TP8KHG4bC5zQuAxsg7UH.png",
        "thumbnail-4Jc6hOym-Bq3ViRb0qCrU.png",
        "ai-sprite-20261018-gocAYWKP6NwO3YXFHfPV_-thumbnail-84e05b831101.png",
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
        "ai-sprite-20261018-1pU-t1n_dwfGIq0Ho74Wi-main-dd3cf5911dfb.webp",
        "ai-sprite-20261018-1pU-t1n_dwfGIq0Ho74Wi-thumbnail-01f4c580b4b4.png",
        "ai-sprite-20261018-1X8NoFSiiKkVMaoNGm31m-main-dd3cf5911dfb.webp",
        "ai-sprite-20261018-1X8NoFSiiKkVMaoNGm31m-thumbnail-01f4c580b4b4.png",
        "ai-sprite-20261018-aaPEcvVH2uAOqE_ckEhHz-main-dd3cf5911dfb.webp",
        "ai-sprite-20261018-aaPEcvVH2uAOqE_ckEhHz-thumbnail-01f4c580b4b4.png",
        "ai-sprite-20261018-s-XOrHp2hHdEMZxBVzszH-main-dd3cf5911dfb.webp",
        "ai-sprite-20261018-s-XOrHp2hHdEMZxBVzszH-thumbnail-01f4c580b4b4.png",
        "ai-sprite-20261018-SzTGAACDnLgHadF64PUfW-main-dd3cf5911dfb.webp",
        "ai-sprite-20261018-SzTGAACDnLgHadF64PUfW-thumbnail-01f4c580b4b4.png",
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
        "ai-sprite-20261018-A3E3wKFqOZ0e9o1SquwCm-main-319c60ea1924.webp",
        "ai-sprite-20261018-A3E3wKFqOZ0e9o1SquwCm-thumbnail-e9bcd561d463.png",
        "ai-sprite-20261018-aYqqS2pD0H1hPGS97DO06-main-319c60ea1924.webp",
        "ai-sprite-20261018-aYqqS2pD0H1hPGS97DO06-thumbnail-e9bcd561d463.png",
        "ai-sprite-20261018-GpWTTkyhQT9bUIZVKQsFd-main-319c60ea1924.webp",
        "ai-sprite-20261018-GpWTTkyhQT9bUIZVKQsFd-thumbnail-e9bcd561d463.png",
        "ai-sprite-20261018-i3rNym7JgAeB482Oczviy-main-319c60ea1924.webp",
        "ai-sprite-20261018-i3rNym7JgAeB482Oczviy-thumbnail-e9bcd561d463.png",
        "ai-sprite-20261018-jxVMlt-LhCfyt-bFu3V7X-main-319c60ea1924.webp",
        "ai-sprite-20261018-jxVMlt-LhCfyt-bFu3V7X-thumbnail-e9bcd561d463.png",
        "ai-sprite-20261018-KQapdHD7S1eXPzZ_9pRzs-main-319c60ea1924.webp",
        "ai-sprite-20261018-KQapdHD7S1eXPzZ_9pRzs-thumbnail-e9bcd561d463.png",
        "ai-sprite-20261018-W_8Om9rVIdCegbltmXvHQ-main-319c60ea1924.webp",
        "ai-sprite-20261018-W_8Om9rVIdCegbltmXvHQ-thumbnail-e9bcd561d463.png",
        "ai-sprite-20261018-zy5IqBD_qGmivUr8abWEY-main-319c60ea1924.webp",
        "ai-sprite-20261018-zy5IqBD_qGmivUr8abWEY-thumbnail-e9bcd561d463.png",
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
      files: [
        "Hzww9EQvYURJ8BzIa3Ykkp45TvAnoIBa0rtCf1lbyXYjVKQ2",
        "ai-sprite-20261018-3_REzav8wh6sUuSm-2cCo-main-9e9b113b14b6.webp",
        "ai-sprite-20261018-3_REzav8wh6sUuSm-2cCo-thumbnail-d1550238b43d.png",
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
      files: [
        "Hzww9EQvYURJhItWPDMfUBdnwAX5LTajlNc4mrgzi0RJtqpM",
        "ai-sprite-20261018-yXORSbA5ulnF4oR0iuscw-main-4af745206253.webp",
        "ai-sprite-20261018-yXORSbA5ulnF4oR0iuscw-thumbnail-b820f8edf2b7.png",
        "ai-sprite-20261018-3U0KRTg2ko93OlyezMrQS-main-1da9dbd91b29.webp",
        "ai-sprite-20261018-3U0KRTg2ko93OlyezMrQS-thumbnail-e3cab0e43fbc.png",
        "ai-sprite-20261018-aCZRjRc1Iemx41nkjwA94-main-1da9dbd91b29.webp",
        "ai-sprite-20261018-aCZRjRc1Iemx41nkjwA94-thumbnail-e3cab0e43fbc.png",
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
      files: [
        "Hzww9EQvYURJdwDwY0P62PI3ciLaYzgVX8FopBADxSrGmvQl",
        "ai-sprite-20261018-7WY2QmiPnbWnir7RPS1X9-main-eee0b1ddac58.webp",
        "ai-sprite-20261018-7WY2QmiPnbWnir7RPS1X9-thumbnail-fc7892e35c65.png",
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
      files: [
        "Hzww9EQvYURJtxNzH9GUYJDfpFXWm3nrcPluEtIZqyLkaSV1",
        "ai-sprite-20261018-BLXFQ_tLkytd8fMAA9rMX-main-c4c32bd2bb06.webp",
        "ai-sprite-20261018-BLXFQ_tLkytd8fMAA9rMX-thumbnail-2246997e2e75.png",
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
      files: [
        "Hzww9EQvYURJVRemPkOF2veAXohUuE59nTQHRJIYjtiG18aF",
        "ai-sprite-20261019-v3-7oiYCe2ls73QiFhQVRnEf-main-fe5b2d202b62.webp",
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
      files: [
        "Hzww9EQvYURJvWQ2jpEmSnXwslYEpV1yOeNL8gMtqhjPdf36",
        "ai-sprite-20261018-4cS42hlE24BN8IPse-jLu-main-c8c892adcf3a.webp",
        "ai-sprite-20261018-4cS42hlE24BN8IPse-jLu-thumbnail-37d4d3488077.png",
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
            profile: "pants",
            color: "black",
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
      files: [
        "Hzww9EQvYURJuJlo2UCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b",
        "ai-sprite-20261019-v3-3K5S1f3bguURTXtIArEkD-main-3d4685f5ea89.webp",
        "ai-sprite-20261019-v3-3K5S1f3bguURTXtIArEkD-thumbnail-f25ea719a7cf.png",
        "ai-sprite-20261019-v3-PdsZeCsshdcStNSl8YlVk-main-3d4685f5ea89.webp",
        "ai-sprite-20261019-v3-PdsZeCsshdcStNSl8YlVk-thumbnail-f25ea719a7cf.png",
        "ai-sprite-20261019-v3-rMzJyw8eU1EoIDu0C5yei-main-3d4685f5ea89.webp",
        "ai-sprite-20261019-v3-rMzJyw8eU1EoIDu0C5yei-thumbnail-f25ea719a7cf.png",
        "ai-sprite-20261019-v3-V8QVNzhZv2V2WXY4npulZ-main-3d4685f5ea89.webp",
        "ai-sprite-20261019-v3-V8QVNzhZv2V2WXY4npulZ-thumbnail-f25ea719a7cf.png",
      ],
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
      files: [
        "Hzww9EQvYURJnd9XELmojJ0EqeDCvBrNmZaXVdY97gSpOWiA",
        "ai-sprite-20261018--QvAUrUMI0K76iUf648i5-main-96850d8fd29b.webp",
        "ai-sprite-20261018--QvAUrUMI0K76iUf648i5-thumbnail-a15cd26304e6.png",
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
      files: [
        "Hzww9EQvYURJ73xeseXKPBOUWGyFuM4DlL1v5HNTZhkte0z6",
        "ai-sprite-20261018-76agufMNnRmDMqFvfCNhC-main-f66abae157c0.webp",
        "ai-sprite-20261018-76agufMNnRmDMqFvfCNhC-thumbnail-6e29dbdb5015.png",
        "ai-sprite-20261018-qbpVUXSCQ43qrxTBVCGhk-main-f66abae157c0.webp",
        "ai-sprite-20261018-qbpVUXSCQ43qrxTBVCGhk-thumbnail-6e29dbdb5015.png",
        "ai-sprite-20261018-VidPR8ZOB0NFHfVkAqNKn-main-f66abae157c0.webp",
        "ai-sprite-20261018-VidPR8ZOB0NFHfVkAqNKn-thumbnail-6e29dbdb5015.png",
        "ai-sprite-20261018-y5NvXwqU9D7_28loEi9Cf-main-f66abae157c0.webp",
        "ai-sprite-20261018-y5NvXwqU9D7_28loEi9Cf-thumbnail-6e29dbdb5015.png",
      ],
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
        files: [
          "Hzww9EQvYURJQTnB4kjhzBPya1rwfCIqOTU0cV5xgsMeo3u2",
          "ai-sprite-20261018-3-2jbHJN_4IjEs4765e91-main-d5ad27158537.webp",
          "ai-sprite-20261018-3-2jbHJN_4IjEs4765e91-thumbnail-7da75a3faa0f.png",
        ],
        cloth: "tide-blue",
        leather: "tide-dark",
      },
      {
        files: ["6f97b680-fc1b-4e9d-b91d-21910e19ab02-j1ku28.webp"],
        cloth: "tide-white",
        leather: "tide-blue",
      },
    ].map(({ files, cloth, leather }) => ({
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
      files,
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
      files: [
        "Hzww9EQvYURJQPyaAVjhzBPya1rwfCIqOTU0cV5xgsMeo3u2",
        "ai-sprite-20261018-2ejpsLOsXHp1CnPb6XMw_-main-87ccfc756f51.webp",
        "ai-sprite-20261018-2ejpsLOsXHp1CnPb6XMw_-thumbnail-a000ade6a96a.png",
      ],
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
      files: [
        "Hzww9EQvYURJ4pHKQYlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3",
        "ai-sprite-20261018-CGwy1W4e2ZGtJkwe6QB1_-main-fc20df96a425.webp",
      ],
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
      files: [
        "Hzww9EQvYURJEl5yapLfKL5D7TAFe29bymSaPCIQ846MdzGg",
        "ai-sprite-20261018-0MvpXaR7OYFP9nDzHkggp-main-bbe8005eb36a.webp",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "magma-body", color: "original" }],
      },
      files: [
        "184710dd-a52e-4a52-93d6-39dcab9c1012-3opsc9.webp",
        "ai-sprite-20261019-v3-bK524DZpr62sl3pSSUMud-main-204290f43936.webp",
        "ai-sprite-20261019-v3-bK524DZpr62sl3pSSUMud-thumbnail-f15f3b52239d.png",
      ],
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
      files: [
        "Hzww9EQvYURJEVd7ueLfKL5D7TAFe29bymSaPCIQ846MdzGg",
        "ai-sprite-20261018-6Epsi6Q6XFmZi2XnV2EUg-main-4df3e91dcac1.webp",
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
            },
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
            profile: "long-sleeved-field-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "gray",
          },
          {
            slot: "HANDS",
            profile: "gloves",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "black",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261018-T7TYehJfXths45JKAutZe-main-05c6b2e5aa80.webp",
        "ai-sprite-20261018-T7TYehJfXths45JKAutZe-thumbnail-99202f0704e9.png",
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
            },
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
            profile: "long-sleeved-field-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
          },
          {
            slot: "HANDS",
            profile: "gloves",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261019-v3-yTHaQ_sdw-JW0C35W-Uo9-main-6ddffd33c551.webp",
        "ai-sprite-20261019-v3-yTHaQ_sdw-JW0C35W-Uo9-thumbnail-4f1d86bbfbc6.png",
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
            },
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
            profile: "long-sleeved-field-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "red",
            },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
          },
          {
            slot: "HANDS",
            profile: "gloves",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "black",
            },
          },
          {
            slot: "BELT",
            profile: "belt-double",
            color: "red",
          },
        ],
      },
      files: [
        "ai-sprite-20261018-dKEz_VsgZjrfbtxt4ldo8-main-1671c31e4f14.webp",
        "ai-sprite-20261018-dKEz_VsgZjrfbtxt4ldo8-thumbnail-351e65653d22.png",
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "black",
            },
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
            profile: "long-sleeved-field-wrap",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "black",
              leather: "brown",
            },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "brown",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "brown",
          },
          {
            slot: "HANDS",
            profile: "gloves",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "black",
            },
          },
          {
            slot: "BACK",
            profile: "long-field-scarf",
            color: "brown",
            materialColors: {
              cloth: "brown",
              trim: "brown",
            },
          },
          {
            slot: "HAND_1",
            profile: "sword",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "brown",
              leather: "brown",
            },
          },
        ],
      },
      files: [
        "ai-sprite-20261019-v3-kHYEy1VxYMXj6etdI0LUW-main-31b8c51c1a04.webp",
        "ai-sprite-20261019-v3-oLHZBrmZhEg2qpchCblNw-main-31b8c51c1a04.webp",
        "ai-sprite-20261019-v3-oLHZBrmZhEg2qpchCblNw-thumbnail-8f0fdf671bd2.png",
        "ai-sprite-20261019-v3-kHYEy1VxYMXj6etdI0LUW-thumbnail-8f0fdf671bd2.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "green",
              secondary: "black",
              trim: "brown",
            },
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
            profile: "long-sleeved-field-coat",
            color: "green",
            materialColors: {
              cloth: "green",
              secondary: "green",
              trim: "brown",
            },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "green",
          },
          {
            slot: "HAND_1",
            profile: "leaf-spear",
            color: "brown",
            materialColors: {
              wood: "brown",
              metal: "silver",
              leather: "black",
              trim: "gray",
            },
          },
        ],
      },
      files: [
        "content-K3PiEiOZOkYKFCwVtHhT3-0.webp",
        "thumbnail-HC7ILE4Kl0gbYMuvaC5CW.png",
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
            },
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
            profile: "long-sleeved-field-coat",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "beard",
            profile: "beard-stubble",
            color: "black",
          },
          {
            slot: "BELT",
            profile: "belt-double",
            color: "red",
            materialColors: {
              cloth: "red",
            },
          },
        ],
      },
      files: [
        "content-0V_CpyH3J27X49WFr_gHR-0.webp",
        "thumbnail-DR2ABx4bAgudtZcLkOqxn.png",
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
            eyes: "black",
          },
          {
            slot: "hair",
            profile: "hair-high-spikes",
            color: "yellow",
          },
          {
            slot: "bandana",
            profile: "headband-tied",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "gray",
              secondary: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "tunic-08a834ade5",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "black",
              secondary: "black",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "cloth-wrist-wraps",
            color: "white",
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "gray",
            materialColors: {
              cloth: "white",
              metal: "gray",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "white",
            materialColors: {
              cloth: "white",
              metal: "white",
              leather: "white",
              trim: "white",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-n3gOf7UqZNBErr7yTfuR7-main-cc691ce8a4cc.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-n3gOf7UqZNBErr7yTfuR7-thumbnail-d1ea73f03ea9.png",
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
            eyes: "black",
          },
          {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "tunic-43ca6c36b9",
            color: "brown",
            materialColors: {
              cloth: "black",
              metal: "brown",
              leather: "brown",
              secondary: "brown",
              trim: "gold",
            },
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "gray",
              trim: "gray",
              secondary: "gray",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "white",
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "brown",
              trim: "gold",
            },
          },
          {
            slot: "BELT",
            profile: "ragged-guard-sash",
            color: "brown",
            materialColors: {
              cloth: "brown",
              metal: "brown",
              wood: "black",
              leather: "black",
              trim: "brown",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-nQMWgYekEooSmiQbm-GqY-main-36ba9fe26b1b.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-nQMWgYekEooSmiQbm-GqY-thumbnail-ad0a3dcf129c.png",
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
            eyes: "black",
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "bandana",
            profile: "headband-tied",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "gray",
              secondary: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "tunic-08a834ade5",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "orange",
            materialColors: {
              cloth: "orange",
              trim: "orange",
              secondary: "orange",
            },
          },
          {
            slot: "SASH",
            profile: "hanging-side-sash",
            color: "orange",
            materialColors: {
              cloth: "orange",
              secondary: "orange",
              trim: "orange",
              leather: "orange",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "cloth-wrist-wraps",
            color: "white",
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "gray",
            materialColors: {
              cloth: "white",
              metal: "gray",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "axe",
            color: "gray",
            materialColors: {
              metal: "silver",
              wood: "brown",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "gray",
            materialColors: {
              cloth: "white",
              metal: "gray",
              leather: "black",
              trim: "gray",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/5gxAIBuvZ5cHKFW-dyz4c.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-SH8AtJEETtvqV_qMaTY9H.png",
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
            eyes: "black",
          },
          {
            slot: "hair",
            profile: "hair-low-spikes",
            color: "black",
          },
          {
            slot: "bandana",
            profile: "headband-tied",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "gray",
              secondary: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "tunic-08a834ade5",
            color: "green",
            materialColors: {
              cloth: "green",
              secondary: "green",
              trim: "green",
              leather: "green",
            },
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "green",
            materialColors: {
              cloth: "green",
              trim: "green",
              secondary: "green",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "orange",
            materialColors: {
              cloth: "orange",
              secondary: "orange",
              trim: "black",
              metal: "gray",
              wood: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "cloth-wrist-wraps",
            color: "white",
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "gray",
            materialColors: {
              cloth: "white",
              metal: "gray",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_2",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
            },
            mirror: true,
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "gray",
            materialColors: {
              cloth: "white",
              metal: "gray",
              leather: "black",
              trim: "gray",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/K25DGKIVwgDnTpLmrNwvT.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-OXvOqDDNnT8ZnIkYFy-H_.png",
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
            eyes: "black",
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "tunic-08a834ade5",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "blue",
            materialColors: {
              cloth: "blue",
              trim: "blue",
              secondary: "blue",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "orange",
            materialColors: {
              cloth: "orange",
              secondary: "orange",
              trim: "black",
              metal: "gray",
              wood: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "cloth-wrist-wraps",
            color: "white",
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "gray",
            materialColors: {
              cloth: "white",
              metal: "gray",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_2",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
            },
            mirror: true,
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "gray",
            materialColors: {
              cloth: "white",
              metal: "gray",
              leather: "black",
              trim: "gray",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/KHZVAC_W9-rKLUJcVGPVp.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-28fZqMkFu3jXOh-f76fMD.png",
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
            eyes: "black",
          },
          {
            slot: "hair",
            profile: "hair-low-spikes",
            color: "black",
          },
          {
            slot: "bandana",
            profile: "headband-tied",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "gray",
              secondary: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "tunic-08a834ade5",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "black",
              secondary: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "orange",
            materialColors: {
              cloth: "orange",
              secondary: "orange",
              trim: "black",
              metal: "gray",
              wood: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "cloth-wrist-wraps",
            color: "white",
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "gray",
            materialColors: {
              cloth: "white",
              metal: "gray",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_2",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
            },
            mirror: true,
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "gray",
            materialColors: {
              cloth: "white",
              metal: "gray",
              leather: "black",
              trim: "gray",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/1BmUTmWYDfxNhwK-PWayM.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-W2YoHmramx4RT5D44AAty.png",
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
            eyes: "black",
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "tunic-08a834ade5",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "blue",
            materialColors: {
              cloth: "blue",
              trim: "blue",
              secondary: "blue",
            },
          },
          {
            slot: "SASH",
            profile: "hanging-side-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "SHEATH",
            profile: "hip-sheathed-knife",
            color: "black",
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-YGWuZN__c1OD0Y1p2CtI9-main-d20a74dd054d.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-YGWuZN__c1OD0Y1p2CtI9-thumbnail-dbb7d0692a91.png",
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
            color: "olive",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "olive",
            eyes: "black",
          },
          {
            slot: "hair",
            profile: "hair-short",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "tunic-08a834ade5",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "black",
              secondary: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "hanging-side-sash",
            color: "gold",
            materialColors: {
              cloth: "gold",
              secondary: "gold",
              trim: "gold",
              leather: "gold",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "gold",
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HAND_1",
            profile: "studded-war-club",
            color: "gray",
            materialColors: {
              metal: "gray",
              wood: "brown",
              leather: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "left-lapped-pauldron",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "gold",
            },
          },
          {
            slot: "FACIAL_HAIR",
            profile: "beard-stubble",
            color: "black",
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/content-pIFYUPRaHCsD0ZWO4Kybu-0.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-tdAPtqoF4bdYxk3jfh6Gb.png",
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
            eyes: "black",
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "gray",
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "black",
              secondary: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "black",
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-l-QeI1-lml0SMiEGL2qIh-main-b091767b7268.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-l-QeI1-lml0SMiEGL2qIh-thumbnail-45d195ccf380.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hairstyle-0f0698794a",
            color: "red",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              trim: "white",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "brown",
            materialColors: {
              cloth: "brown",
              leather: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "brown",
              trim: "orange",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "brown",
            materialColors: {
              cloth: "brown",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-sroLF1dVFAee1g26UiBfP-main-4401a067a22f.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-sroLF1dVFAee1g26UiBfP-thumbnail-0b59a10c2d03.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hairstyle-17b4801af2",
            color: "brown",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "white",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "robe",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              leather: "brown",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "brown",
            materialColors: {
              cloth: "brown",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "red",
              leather: "black",
              metal: "black",
              gem: "brown",
              wraps: "brown",
            },
          },
          {
            slot: "HAND_1",
            profile: "jewel-staff",
            color: "brown",
            materialColors: {
              cloth: "brown",
              wood: "brown",
              gem: "gold",
              metal: "gold",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "brown",
            materialColors: {
              cloth: "brown",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-4Eo44biJr4J4FaJZk2iCC-main-b8baf9507f4a.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-4Eo44biJr4J4FaJZk2iCC-thumbnail-a168b7150187.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-bob",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              trim: "white",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "brown",
            materialColors: {
              cloth: "brown",
              leather: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "white",
              trim: "white",
            },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "frayed-shoulder-mantle",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "white",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-MkGKpH0vWRXkjpK75-WYB-main-a460fde596d8.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-MkGKpH0vWRXkjpK75-WYB-thumbnail-bfc084405807.png",
      ],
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
            eyes: "green",
          },
          {
            slot: "hair",
            profile: "hair-bob",
            color: "brown",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "white",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "brown",
            materialColors: {
              cloth: "brown",
              leather: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "student-wrap-top",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "brown",
              leather: "brown",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "purple",
            materialColors: {
              cloth: "purple",
            },
          },
          {
            slot: "BACK",
            profile: "backwear-3c5d72d415",
            color: "brown",
            materialColors: {
              cloth: "brown",
              leather: "brown",
              metal: "gray",
              secondary: "brown",
              trim: "brown",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-TusExXW6jzGCbClfde7zF-main-0d2d9de6547c.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-TusExXW6jzGCbClfde7zF-thumbnail-d381a4d34d98.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "HAIR",
            profile: "hairstyle-0f0698794a",
            color: "gray",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              trim: "white",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "brown",
            materialColors: {
              cloth: "brown",
              leather: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "black",
              trim: "white",
            },
          },
          {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "green",
            materialColors: {
              cloth: "green",
              trim: "white",
              leather: "black",
              secondary: "black",
            },
          },
          {
            slot: "NECK",
            profile: "low-neck-wrap",
            color: "brown",
            materialColors: {
              cloth: "brown",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "gray",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-h0tkhn358lux6kr4xztqed3s-main-6144f84f3bf3.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-h0tkhn358lux6kr4xztqed3s-thumbnail-0bc2aee45847.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "HAIR",
            profile: "hairstyle-0f0698794a",
            color: "red",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              trim: "white",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "brown",
            materialColors: {
              cloth: "brown",
              leather: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "traveller-teal",
            materialColors: {
              cloth: "traveller-teal",
              secondary: "traveller-coral",
              trim: "traveller-coral",
            },
          },
          {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "red",
            materialColors: {
              cloth: "red",
              trim: "white",
              leather: "black",
              secondary: "black",
            },
          },
          {
            slot: "NECK",
            profile: "low-neck-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "red",
            materialColors: {
              cloth: "red",
            },
          },
          {
            slot: "SHEATH",
            profile: "hip-sheathed-knife",
            color: "brown",
            materialColors: {
              cloth: "brown",
              trim: "brown",
              leather: "brown",
              metal: "gold",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-rwh7txta9l7y9baz48olnaao-main-944739a9a2ae.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-rwh7txta9l7y9baz48olnaao-thumbnail-679ed6b2769e.png",
      ],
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
            eyes: "blue",
          },
          {
            slot: "hair",
            profile: "hairstyle-0f0698794a",
            color: "white",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "blue",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "white",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
            },
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "blue",
            materialColors: {
              cloth: "white",
              secondary: "blue",
              trim: "white",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "red",
              leather: "black",
              metal: "black",
              gem: "blue",
              wraps: "blue",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-OJ4mfMTWWr0sITFH8C2Au-main-14aa580ddd66.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-OJ4mfMTWWr0sITFH8C2Au-thumbnail-7d715d4bad61.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hairstyle-0f0698794a",
            color: "black",
          },
          {
            slot: "legs",
            profile: "panelled-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              secondary: "black",
              metal: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              trim: "red",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              leather: "black",
              metal: "black",
              gem: "black",
              wraps: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              leather: "black",
              metal: "black",
              gem: "red",
              wraps: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "sickle",
            color: "black",
            materialColors: {
              metal: "red",
            },
          },
          {
            slot: "BACK",
            profile: "cloak",
            color: "red",
            materialColors: {
              cloth: "red",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-Vg5Tqp6mBvOJsm5zPMpdv-main-6727156fd8c8.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-Vg5Tqp6mBvOJsm5zPMpdv-thumbnail-9fe48d3fa557.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hairstyle-0f0698794a",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              trim: "white",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "red",
              trim: "red",
            },
          },
          {
            slot: "NECK",
            profile: "low-neck-wrap",
            color: "red",
            materialColors: {
              cloth: "red",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              leather: "black",
              metal: "black",
              gem: "black",
              wraps: "black",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "red",
            materialColors: {
              cloth: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "gray",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "red",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-PyOD1yzV9rtQiiMXwW38H-main-2e944dc607fc.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-PyOD1yzV9rtQiiMXwW38H-thumbnail-e1f13bfbf40c.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hairstyle-0f0698794a",
            color: "black",
          },
          {
            slot: "legs",
            profile: "panelled-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              secondary: "black",
              metal: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              trim: "red",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              leather: "black",
              metal: "black",
              gem: "black",
              wraps: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "red",
              leather: "black",
              metal: "black",
              gem: "black",
              wraps: "black",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "red",
            materialColors: {
              cloth: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "gray",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-V2qtmcqQ7encMGIbay1TS-main-bd36ddc3bbe7.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-V2qtmcqQ7encMGIbay1TS-thumbnail-963eacc528a8.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light", eyes: "black" },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          { slot: "HAND", profile: "fingerless-gloves", color: "black" },
          {
            slot: "HEAD",
            profile: "watch-coif",
            color: "blue",
            materialColors: { cloth: "blue", secondary: "blue", trim: "gold" },
          },
          { slot: "FACE", profile: "mask", color: "blue" },
          {
            slot: "CHEST",
            profile: "segmented-field-vest",
            color: "blue",
            materialColors: {
              trim: "black",
              cloth: "blue",
              leather: "gold",
              secondary: "blue",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "green",
              trim: "gold",
              metal: "gray",
              wood: "black",
              leather: "brown",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "gray",
            materialColors: {
              cloth: "gray",
              metal: "gray",
              leather: "brown",
              trim: "gold",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "gray",
            materialColors: { cloth: "gray", metal: "gray", leather: "black" },
          },
          {
            slot: "HAND_1",
            profile: "sickle",
            color: "silver",
            materialColors: { metal: "gray", trim: "black", leather: "black" },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/content-DmMCPGT03QeUWTUvU3LiX.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-wGgZ5Yp9oibuk9kJbeluA.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              leather: "brown",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "spiral-scout-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "brown",
              trim: "black",
              leather: "brown",
              gem: "gold",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              leather: "brown",
            },
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              leather: "brown",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "brown",
            materialColors: {
              cloth: "gray",
              metal: "brown",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "brown",
            materialColors: {
              cloth: "gray",
              metal: "brown",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-0Jf6KNZgKQWtVGUzFkpnk-main-ad99cd83a31d.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-0Jf6KNZgKQWtVGUzFkpnk-thumbnail-9e12aa240a95.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "tunic-43ca6c36b9",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "gray",
              leather: "brown",
              secondary: "black",
              trim: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "gray",
              secondary: "black",
              trim: "black",
              metal: "black",
              wood: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "gray",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "gray",
            materialColors: {
              cloth: "gray",
              metal: "gray",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "gray",
            materialColors: {
              cloth: "gray",
              metal: "gray",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "notched-field-blade",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-fezkOtM7UPzwAZwBvF67e-main-914ed36ec53f.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-fezkOtM7UPzwAZwBvF67e-thumbnail-76426dcb153f.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              leather: "brown",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "tunic-43ca6c36b9",
            color: "blue",
            materialColors: {
              cloth: "blue",
              metal: "black",
              leather: "brown",
              secondary: "black",
              trim: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "black",
              metal: "gray",
              wood: "black",
              leather: "brown",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "blue",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "gray",
            materialColors: {
              cloth: "gray",
              metal: "gray",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "gray",
            materialColors: {
              cloth: "gray",
              metal: "gray",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "notched-field-blade",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_2",
            profile: "notched-field-blade",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
            },
            mirror: true,
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-dUy1Rx1J0vztRbsgUoata-main-3b104c791c5f.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-dUy1Rx1J0vztRbsgUoata-thumbnail-b05cb3a7ba41.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              leather: "gray",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "white",
          },
          {
            slot: "CHEST",
            profile: "edged-field-coat",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "white",
              trim: "gray",
              fur: "black",
              gem: "gray",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "white",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "white",
              leather: "white",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "white",
              leather: "white",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "silver",
            materialColors: {
              cloth: "gray",
              metal: "silver",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "silver",
            materialColors: {
              cloth: "gray",
              metal: "silver",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "jewel-staff",
            color: "silver",
            materialColors: {
              metal: "silver",
              gem: "white",
              wood: "gray",
              trim: "silver",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-eD19dr9Iloz8xlGWvWSEf-main-3ecd4ce4f301.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-eD19dr9Iloz8xlGWvWSEf-thumbnail-cccc8db99423.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "tunic-43ca6c36b9",
            color: "blue",
            materialColors: {
              cloth: "blue",
              metal: "black",
              leather: "brown",
              secondary: "black",
              trim: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "black",
              metal: "gray",
              wood: "black",
              leather: "brown",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "blue",
            materialColors: {
              cloth: "gray",
              metal: "blue",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "blue",
            materialColors: {
              cloth: "gray",
              metal: "blue",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "sword",
            color: "blue",
            materialColors: {
              metal: "blue",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_2",
            profile: "sword",
            color: "blue",
            materialColors: {
              metal: "blue",
              trim: "black",
              leather: "black",
            },
            mirror: true,
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-zz6yyKj5-IMlpmN-m3b8R-main-e555e10d3980.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-zz6yyKj5-IMlpmN-m3b8R-thumbnail-8f8ed5b2aeb3.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "tunic-43ca6c36b9",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "blue",
              leather: "brown",
              secondary: "black",
              trim: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "black",
              metal: "gray",
              wood: "black",
              leather: "brown",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "blue",
            materialColors: {
              cloth: "gray",
              metal: "blue",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "blue",
            materialColors: {
              cloth: "gray",
              metal: "blue",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "sword",
            color: "blue",
            materialColors: {
              metal: "blue",
              trim: "black",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-PX9ZOOALHMazzkbIjdOOe-main-72d522104ec8.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-PX9ZOOALHMazzkbIjdOOe-thumbnail-8e75d070f0e5.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "spiral-scout-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "gray",
              trim: "black",
              leather: "brown",
              gem: "ink-stitch",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              leather: "gray",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "gray",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "gray",
            materialColors: {
              cloth: "gray",
              metal: "gray",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "gray",
            materialColors: {
              cloth: "gray",
              metal: "gray",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "notched-field-blade",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-PaRwsa2nL863gfmaXt81x-main-a9b02e261848.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-PaRwsa2nL863gfmaXt81x-thumbnail-a555a81397e9.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-low-spikes",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "headband-tied",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "tunic-43ca6c36b9",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "red",
              secondary: "black",
              trim: "red",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              metal: "black",
              wood: "red",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "gray",
              metal: "black",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "gray",
              metal: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "left-lapped-pauldron",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "red",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-aniNtcy6g3tjrhTKneEVW-main-9283dae1b548.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-aniNtcy6g3tjrhTKneEVW-thumbnail-cb73a555c387.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "edged-field-coat",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "black",
              trim: "gray",
              fur: "black",
              gem: "gray",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "left-lapped-pauldron",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "black",
              metal: "gray",
              wood: "black",
              leather: "brown",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "blue",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "gray",
            materialColors: {
              cloth: "gray",
              metal: "gray",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "gray",
            materialColors: {
              cloth: "gray",
              metal: "gray",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-lXBlGQoAunvco255zjSGN-main-a8018162c677.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-lXBlGQoAunvco255zjSGN-thumbnail-a1da5ea66315.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "edged-field-coat",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "black",
              trim: "gray",
              fur: "black",
              gem: "gray",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "left-lapped-pauldron",
            color: "blue",
            materialColors: {
              metal: "blue",
              trim: "black",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "gray",
              metal: "black",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "gray",
              metal: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-Z6OlEe7nfAGhoLdXIPHgG-main-3504194352d1.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-Z6OlEe7nfAGhoLdXIPHgG-thumbnail-8577d3c91bd1.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "spiral-scout-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "brown",
              gem: "ink-stitch",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "gray",
              metal: "black",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "gray",
              metal: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-SpNR1023KCc-nS5sl8XyA-main-efe1a73024dd.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-SpNR1023KCc-nS5sl8XyA-thumbnail-dc7732d0c9f2.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "spiral-scout-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "blue",
              trim: "black",
              leather: "brown",
              gem: "ink-stitch",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "blue",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "gray",
              metal: "black",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "gray",
              metal: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "notched-field-blade",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-agS6PmFfgqNKF0h9p6BSt-main-d627d88244c3.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-agS6PmFfgqNKF0h9p6BSt-thumbnail-c920908f6f9a.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-ponytail",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "segmented-field-vest",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "brown",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "gray",
              metal: "black",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "gray",
              metal: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "notched-field-blade",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-DmYAnLRGg62nDl27yY2lb-main-e1160a4ffab7.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-DmYAnLRGg62nDl27yY2lb-thumbnail-3af919474a03.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-wavy",
            color: "black",
          },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "court-coat",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "black",
              trim: "silver",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-DzhOZMl_FOPwO8XzqsGhP-main-d0425a869eb2.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-DzhOZMl_FOPwO8XzqsGhP-thumbnail-4d987797f2da.png",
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
            color: "olive",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "olive",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-parted",
            color: "black",
          },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "court-coat",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "gold",
            materialColors: {
              cloth: "gold",
              trim: "gold",
              leather: "black",
              gem: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-FhRaJlJJoBZgYeeqseBmz-main-5ff98cfc1881.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-FhRaJlJJoBZgYeeqseBmz-thumbnail-52bb524ddb76.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-long",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "black",
              leather: "red",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "white",
            materialColors: {
              cloth: "white",
              trim: "white",
              leather: "black",
              gem: "black",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
        ],
      },
      files: ["https://uploadthing.b-cdn.net/f/PmEtjSAUMyL63kedaEEpu.webp"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "black",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "black",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-high-spikes",
            color: "white",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "fan",
            color: "black",
            materialColors: {
              cloth: "black",
              wood: "black",
              metal: "gray",
            },
          },
          {
            slot: "HAND_2",
            profile: "fan",
            color: "black",
            materialColors: {
              cloth: "black",
              wood: "black",
              metal: "gray",
            },
            mirror: true,
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-FVN_wMPLyqWzEUUZQcnBw-main-604d873d740b.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-FVN_wMPLyqWzEUUZQcnBw-thumbnail-1e42f35b8e37.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-wavy",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              leather: "gray",
            },
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "blue",
              trim: "blue",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "blue",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "white",
              leather: "white",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "white",
              leather: "white",
            },
          },
        ],
      },
      files: ["https://uploadthing.b-cdn.net/f/HF9UXf9pW19uVIFLlnV_z.webp"],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-ponytail",
            color: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              leather: "brown",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "white",
              trim: "black",
              leather: "white",
            },
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "traveller-teal",
            materialColors: {
              cloth: "traveller-teal",
              secondary: "traveller-cream",
              trim: "gold",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "green",
            materialColors: {
              cloth: "green",
              secondary: "green",
              trim: "green",
              leather: "green",
            },
          },
          {
            slot: "JEWEL",
            profile: "necklace",
            color: "gold",
            materialColors: {
              metal: "gold",
              gem: "gold",
            },
          },
        ],
      },
      files: ["https://uploadthing.b-cdn.net/f/ObL7BqiGb9V3XgxThz_J3.webp"],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "olive",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "olive",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "brown",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              leather: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "gray",
              trim: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "kerchief",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              leather: "gray",
            },
          },
          {
            slot: "BELT",
            profile: "field-sash-pouch",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              leather: "brown",
            },
          },
        ],
      },
      files: ["https://uploadthing.b-cdn.net/f/wHdMkNhHnxwykGYKLtXXj.webp"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-short",
            color: "black",
          },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "court-coat",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-6f101bada9",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "gold",
              trim: "gold",
              leather: "gold",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "gold",
            materialColors: {
              cloth: "gold",
              trim: "gold",
              leather: "black",
              gem: "black",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "white",
              leather: "white",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-wIvRTu5-w3t-ztCKLg2_F-main-4b4a6638fc6d.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-wIvRTu5-w3t-ztCKLg2_F-thumbnail-ecc0f8554bd8.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "black",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              leather: "gray",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              leather: "gray",
            },
          },
          {
            slot: "CHEST",
            profile: "ragged-wrap-tunic",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-93480a0dd3",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              leather: "gray",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              leather: "gray",
            },
          },
          {
            slot: "HAND_1",
            profile: "staff",
            color: "gray",
            materialColors: {
              wood: "gray",
            },
          },
          {
            slot: "GLASSES",
            profile: "round-spectacles",
            color: "gray",
            materialColors: {
              metal: "gray",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/TrZ-Ge_jauKFm-8-IDedI.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-WK-veAbTtsjxlVt0NKJXC.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-short",
            color: "black",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              leather: "gray",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-wrap",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "green",
              trim: "black",
              leather: "green",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "green",
            materialColors: {
              cloth: "green",
              secondary: "gray",
              trim: "gray",
              leather: "green",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "green",
              trim: "green",
              leather: "green",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "blue",
            materialColors: {
              cloth: "green",
              secondary: "gray",
              trim: "gray",
              leather: "black",
              metal: "green",
            },
          },
          {
            slot: "BELT",
            profile: "field-sash-pouch",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              leather: "brown",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "green",
              trim: "black",
              leather: "green",
            },
          },
          {
            slot: "ITEM_1",
            profile: "scribe-kit",
            color: "walnut",
            materialColors: {
              wood: "walnut",
              cloth: "vellum",
              trim: "bronze",
              gem: "sea-glass",
              secondary: "ink",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/content-rnc3jNgf5s6QLqPDGqOlF.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-JBKnGW2IF33LPcOHlOGoW.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-ponytail",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "white",
            materialColors: {
              cloth: "white",
              trim: "white",
              leather: "black",
              gem: "black",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "SASH",
            profile: "hanging-side-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "red",
              trim: "black",
              leather: "red",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-1Y1MowDQnf7hS5MrlBOLJ-main-bf984721a31a.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-1Y1MowDQnf7hS5MrlBOLJ-thumbnail-b362144aae1d.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-wrap",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "red",
              leather: "blue",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "red",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-KH1C53S6OQKEDkZT3Ym86-main-b6f4b4a661c5.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-KH1C53S6OQKEDkZT3Ym86-thumbnail-8238c4f4b53d.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "robe",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "purple",
              trim: "gold",
              leather: "purple",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "gold",
              leather: "purple",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "JEWEL",
            profile: "necklace",
            color: "gold",
            materialColors: {
              metal: "gold",
              gem: "gold",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-s6LjnqhSW85pIxYRM76Fw-main-8f01f28cbc30.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-s6LjnqhSW85pIxYRM76Fw-thumbnail-4e9e0dc58e33.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "robe",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "purple",
              trim: "black",
              leather: "purple",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "gray",
              leather: "purple",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "gray",
              trim: "gray",
              leather: "gray",
            },
          },
          {
            slot: "JEWEL",
            profile: "necklace",
            color: "gray",
            materialColors: {
              metal: "gray",
              gem: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-qQ6jMh8w6aiyr4pevwDh--main-5e6017d75ac8.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-qQ6jMh8w6aiyr4pevwDh--thumbnail-6f8434fd9ff4.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "robe",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "white",
              trim: "gray",
              metal: "gray",
              leather: "black",
              wood: "brown",
              gem: "gray",
            },
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              metal: "gray",
              leather: "black",
              wood: "brown",
              gem: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "cloth-wrist-wraps",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "white",
              metal: "white",
              leather: "black",
              wood: "brown",
              gem: "white",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              metal: "gray",
              leather: "black",
              wood: "brown",
              gem: "gray",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/mPBRrnXa7Itr5SxJWkN5U.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-2Zn3hQA1M_I8ReoMqeqrV.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "HAIR",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "black",
              trim: "gold",
              metal: "red",
              leather: "brown",
              wood: "brown",
              gem: "gold",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "gold",
            materialColors: {
              cloth: "gold",
              secondary: "gold",
              trim: "gold",
              metal: "gold",
              leather: "brown",
              wood: "brown",
              gem: "gold",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-1a68ad54cb",
            color: "gold",
            materialColors: {
              cloth: "gold",
              secondary: "gold",
              trim: "gold",
              metal: "gold",
              leather: "brown",
              wood: "brown",
              gem: "gold",
            },
          },
          {
            slot: "BACK",
            profile: "cloak",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              metal: "red",
              leather: "brown",
              wood: "brown",
              gem: "red",
            },
          },
          {
            slot: "HAND",
            profile: "gloves-5a49182cce",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gold",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "gold",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-3GgiBgw-ysNtvTqvMJYqL-main-99d690d91c42.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-3GgiBgw-ysNtvTqvMJYqL-thumbnail-6d561baee61a.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "BACK",
            profile: "cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "black",
              metal: "gray",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "HAND_2",
            profile: "dagger",
            color: "gray",
            mirror: true,
            materialColors: {
              metal: "gray",
              trim: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-HEjtNpXmuU4ShrOOPg8XK-main-a01066b5fe37.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-HEjtNpXmuU4ShrOOPg8XK-thumbnail-bc00d64f043f.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hairstyle-0f0698794a",
            color: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "student-wrap-top",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "brown",
              trim: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "BACK",
            profile: "cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "black",
              metal: "gray",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              metal: "brown",
              leather: "brown",
              wood: "brown",
              gem: "brown",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-ZokDoe5lurxifxdivMmPE-main-40774f74fd50.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-ZokDoe5lurxifxdivMmPE-thumbnail-5e43ffbbef67.png",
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
            profile: "head-soft",
            color: "light",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "gray",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "spiral-scout-wrap",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "black",
              trim: "white",
              metal: "gray",
              leather: "black",
              wood: "brown",
              gem: "white",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "white",
              metal: "gray",
              leather: "black",
              wood: "brown",
              gem: "white",
            },
          },
          {
            slot: "bandana",
            profile: "headband",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "BELT",
            profile: "belt-double",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              metal: "brown",
              leather: "brown",
              wood: "brown",
              gem: "brown",
            },
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "black",
              metal: "gray",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "NECKLACE",
            profile: "low-neck-wrap",
            color: "gray",
            materialColors: {
              cloth: "gray",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-Ql6Lf5aSLvCjtyWEZLFlU-main-c5afa3f0fe0f.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-Ql6Lf5aSLvCjtyWEZLFlU-thumbnail-97e1d63aa461.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hairstyle-0f0698794a",
            color: "gray",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gray",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "gray",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "single-shoulder-wrap",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "gray",
              trim: "gray",
              metal: "white",
              leather: "black",
              wood: "brown",
              gem: "gray",
            },
          },
          {
            slot: "NECK",
            profile: "low-neck-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "BELT",
            profile: "hanging-side-sash",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "gray",
              metal: "white",
              leather: "black",
              wood: "brown",
              gem: "gray",
            },
          },
          {
            slot: "FOREARMS",
            profile: "padded-forearm-plates",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              metal: "gray",
              leather: "black",
              wood: "brown",
              gem: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "black",
              metal: "gray",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-Tg-d1WNjvrPUQ0iN3gBk6-main-bd4a247dd066.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-Tg-d1WNjvrPUQ0iN3gBk6-thumbnail-3ce34824804f.png",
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
            profile: "head-soft",
            color: "light",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "close-segmented-armour",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "black",
              metal: "gray",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "white",
              metal: "white",
              leather: "black",
              wood: "brown",
              gem: "white",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "BACK",
            profile: "backwear-48d45e62ff",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "gray",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-zYqnlIhpbApVIr6bBGy7j-main-3c23ed604dd2.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-zYqnlIhpbApVIr6bBGy7j-thumbnail-2ee312119cdc.png",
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
            profile: "head-soft",
            color: "light",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "gray",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "green",
            materialColors: {
              cloth: "green",
              secondary: "black",
              trim: "white",
              metal: "green",
              leather: "brown",
              wood: "brown",
              gem: "white",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "green",
            materialColors: {
              cloth: "green",
              secondary: "green",
              trim: "white",
              metal: "green",
              leather: "brown",
              wood: "brown",
              gem: "white",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              metal: "brown",
              leather: "brown",
              wood: "brown",
              gem: "brown",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "black",
              metal: "gray",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "NECKLACE",
            profile: "low-neck-wrap",
            color: "green",
            materialColors: {
              cloth: "green",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-RWNLlZPiLzKrjHa0KwjA4-main-d572d6baa3bb.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-RWNLlZPiLzKrjHa0KwjA4-thumbnail-1ea467038b81.png",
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
            profile: "head-soft",
            color: "light",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "red",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "field-wrap-top",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "white",
              metal: "white",
              leather: "black",
              wood: "brown",
              gem: "white",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              metal: "red",
              leather: "brown",
              wood: "brown",
              gem: "red",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "black",
              metal: "gray",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "NECKLACE",
            profile: "low-neck-wrap",
            color: "red",
            materialColors: {
              cloth: "red",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-ppHB1llqQfAI9IhKE06S2-main-67ef737aad72.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-ppHB1llqQfAI9IhKE06S2-thumbnail-b2ec00bf656c.png",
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
            profile: "head-soft",
            color: "light",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-topknot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "white",
              leather: "gold",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "gray",
              trim: "gold",
            },
          },
          {
            slot: "NECKLACE",
            profile: "beads",
            color: "brown",
            materialColors: {
              metal: "brown",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "gold",
          },
          {
            slot: "HAND",
            profile: "cloth-wrist-wraps",
            color: "white",
          },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzEuOg3K7jK2JvnHgLOldXB4NmbqQcF6a89ZUi",
        "https://uploadthing.b-cdn.net/f/thumbnail-vJjYe5m8ZkxtP0OQ9ymBR.png",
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
            profile: "head-soft",
            color: "light",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-topknot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "white",
              leather: "gold",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "gold",
              trim: "gold",
            },
          },
          {
            slot: "NECKLACE",
            profile: "beads",
            color: "brown",
            materialColors: {
              metal: "gold",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "gold",
          },
          {
            slot: "HAND",
            profile: "cloth-wrist-wraps",
            color: "white",
          },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzedn8ox9S8VReqhaitN7XMmEsl9YOz6rxW2kD",
        "https://uploadthing.b-cdn.net/f/thumbnail-3ZHJFT9WSzbgKEm2CXmQV.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "blue",
          },
          {
            slot: "hair",
            profile: "hairstyle-0f0698794a",
            color: "white",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "blue",
              trim: "silver",
            },
          },
          {
            slot: "HEAD",
            profile: "rounded-hood",
            color: "white",
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "white",
          },
          {
            slot: "HAND_1",
            profile: "elemental-staff",
            color: "blue",
            materialColors: {
              wood: "gray",
              metal: "silver",
              cloth: "blue",
              secondary: "white",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-SAZrjNFK30GatL9QsPZlN-main-4266bd4afe06.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-SAZrjNFK30GatL9QsPZlN-thumbnail-acd4b8defa12.png",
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "brown",
              leather: "brown",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "brown",
          },
          {
            slot: "CHEST",
            profile: "field-wrap-top",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "black",
              trim: "gray",
            },
          },
          {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "brown",
            materialColors: {
              cloth: "brown",
              trim: "gold",
              leather: "brown",
            },
          },
          {
            slot: "EYEWEAR",
            profile: "round-spectacles",
            color: "gray",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "BELT",
            profile: "field-sash-pouch",
            color: "brown",
          },
          {
            slot: "HAND",
            profile: "cloth-wrist-wraps",
            color: "white",
          },
          {
            slot: "BACK",
            profile: "backwear-48d45e62ff",
            color: "brown",
            materialColors: {
              metal: "gray",
              leather: "brown",
              cloth: "brown",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-sxd1f3plxebhw4km47pgn4k4-main-6c6cfeb5b958.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-sxd1f3plxebhw4km47pgn4k4-thumbnail-49bd8832aa7a.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "blue",
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "white",
          },
          {
            slot: "CHEST",
            profile: "close-segmented-armour",
            color: "white",
            materialColors: {
              cloth: "blue",
              metal: "white",
              trim: "blue",
              secondary: "white",
              leather: "silver",
            },
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              leather: "white",
              cloth: "blue",
            },
          },
          {
            slot: "LEGS",
            profile: "legarmour",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              leather: "white",
              cloth: "blue",
            },
          },
          {
            slot: "FEET",
            profile: "footarmour",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              leather: "white",
              cloth: "blue",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              leather: "white",
              cloth: "blue",
            },
          },
          {
            slot: "BELT",
            profile: "hanging-side-sash",
            color: "white",
            materialColors: {
              cloth: "white",
              trim: "blue",
            },
          },
          {
            slot: "HAND_1",
            profile: "sword",
            color: "white",
            materialColors: {
              metal: "white",
              leather: "blue",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-KZZnLV0hmOm0ZlyZTeU6L-main-36bf4eb25e8b.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-KZZnLV0hmOm0ZlyZTeU6L-thumbnail-f969f19b43d7.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "blue",
          },
          {
            slot: "hair",
            profile: "hairstyle-0f0698794a",
            color: "white",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "tide-robe",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "blue",
              trim: "silver",
              leather: "blue",
            },
          },
          {
            slot: "HEAD",
            profile: "crown",
            color: "silver",
          },
          {
            slot: "HAND_1",
            profile: "elemental-staff",
            color: "blue",
            materialColors: {
              wood: "white",
              metal: "silver",
              cloth: "blue",
              secondary: "white",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-E4iWdOqDGEGF4fwWGoK_y-main-7d6a53e18c41.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-E4iWdOqDGEGF4fwWGoK_y-thumbnail-97139251fd42.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "blue",
          },
          {
            slot: "hair",
            profile: "hairstyle-0f0698794a",
            color: "white",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "robe",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "white",
              trim: "silver",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "frayed-shoulder-mantle",
            color: "white",
          },
          {
            slot: "HEAD",
            profile: "crown",
            color: "white",
          },
          {
            slot: "HAND_1",
            profile: "jewel-staff",
            color: "blue",
            materialColors: {
              wood: "gray",
              metal: "silver",
              gem: "blue",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/a9bG8UeTR7-PKjJdoyuRm.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-6etpK7fIwcbjaXaHjXOUd.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "olive",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "olive",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hairstyle-0f0698794a",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "single-shoulder-wrap",
            color: "green",
            materialColors: {
              cloth: "green",
              secondary: "green",
              trim: "gold",
            },
          },
          {
            slot: "BELT",
            profile: "hanging-side-sash",
            color: "green",
            materialColors: {
              cloth: "green",
              trim: "gold",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "gold",
          },
          {
            slot: "ARMS",
            profile: "wrapped-forearm-plates",
            color: "gold",
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "green",
          },
          {
            slot: "HAND_1",
            profile: "sword",
            color: "gold",
            materialColors: {
              metal: "gold",
              gem: "green",
              leather: "brown",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-RWDWENhorIa5zRfeHtOU7-main-772821913a45.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-RWDWENhorIa5zRfeHtOU7-thumbnail-224a77740a5b.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "blue",
          },
          {
            slot: "hair",
            profile: "hairstyle-0f0698794a",
            color: "white",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "robe",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "gray",
              trim: "silver",
            },
          },
          {
            slot: "HEAD",
            profile: "crown",
            color: "gray",
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "black",
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
          },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzrMpolgv4fPaX5ME0GW2FRtebgh1BJNVmQkKT",
        "https://uploadthing.b-cdn.net/f/thumbnail-7IUWDRRDllQdKP8VoMW4Z.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "blue",
          },
          {
            slot: "CHEST",
            profile: "close-segmented-armour",
            color: "white",
            materialColors: {
              cloth: "black",
              metal: "white",
              trim: "blue",
              secondary: "white",
              leather: "silver",
            },
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              leather: "white",
              cloth: "blue",
            },
          },
          {
            slot: "LEGS",
            profile: "legarmour",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              leather: "white",
              cloth: "blue",
            },
          },
          {
            slot: "FEET",
            profile: "footarmour",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              leather: "white",
              cloth: "blue",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              leather: "white",
              cloth: "blue",
            },
          },
          {
            slot: "HEAD",
            profile: "helmet-horned",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              cloth: "blue",
              leather: "white",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-TWoSVtxDpwwWInYxCTLVo-main-72200ea4486d.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-TWoSVtxDpwwWInYxCTLVo-thumbnail-7c9d03ce8f5f.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "blue",
          },
          {
            slot: "CHEST",
            profile: "close-segmented-armour",
            color: "white",
            materialColors: {
              cloth: "black",
              metal: "white",
              trim: "blue",
              secondary: "white",
              leather: "silver",
            },
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              leather: "white",
              cloth: "blue",
            },
          },
          {
            slot: "LEGS",
            profile: "legarmour",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              leather: "white",
              cloth: "blue",
            },
          },
          {
            slot: "FEET",
            profile: "footarmour",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              leather: "white",
              cloth: "blue",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              leather: "white",
              cloth: "blue",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-85d99e4047",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "red",
              cloth: "blue",
              leather: "white",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-uSGVRVlHJBPP6iwvfLBr2-main-fb09be08f23f.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-uSGVRVlHJBPP6iwvfLBr2-thumbnail-f2ebbe5cb303.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "blue",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "wind-robe",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "white",
              leather: "gray",
              gem: "white",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "blue",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "blue",
          },
          {
            slot: "NECKLACE",
            profile: "low-neck-wrap",
            color: "white",
          },
          {
            slot: "BACK",
            profile: "long-field-scarf",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "white",
              trim: "white",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "white",
          },
          {
            slot: "HAND_1",
            profile: "frost-crescent-cleaver",
            color: "ice",
            materialColors: {
              metal: "ice",
              trim: "frost",
              leather: "blue",
              wood: "white",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-Pgf283U2EcKNnhacBQJmV-main-52d39fdd5312.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-Pgf283U2EcKNnhacBQJmV-thumbnail-beb2b2e5a12b.png",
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "gold",
              trim: "gold",
            },
          },
          {
            slot: "NECKLACE",
            profile: "beads",
            color: "brown",
          },
          {
            slot: "HAND",
            profile: "cloth-wrist-wraps",
            color: "white",
          },
          {
            slot: "HAND_1",
            profile: "patrol-leaf-spear",
            color: "gold",
            materialColors: {
              metal: "gold",
              wood: "brown",
              leather: "brown",
              trim: "orange",
            },
          },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzbGruOw5r8tOa4n9eIYHqAV2MFXPU0gko1mGd",
        "https://uploadthing.b-cdn.net/f/thumbnail-kv2AwShjpkdbQi682ghXp.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "blue",
          },
          { slot: "legs", profile: "pants", color: "black" },
          {
            slot: "CHEST",
            profile: "close-segmented-armour",
            color: "white",
            materialColors: {
              cloth: "black",
              metal: "white",
              trim: "blue",
              secondary: "white",
              leather: "silver",
            },
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              leather: "white",
              cloth: "blue",
            },
          },
          {
            slot: "LEGS",
            profile: "legarmour",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              leather: "white",
              cloth: "blue",
            },
          },
          {
            slot: "FEET",
            profile: "footarmour",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              leather: "white",
              cloth: "blue",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              leather: "white",
              cloth: "blue",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-85d99e4047",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
              cloth: "blue",
              leather: "white",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "white",
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-gqOxWqXElRszsLksj83zx-main-1a4dff6e6bd2.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-gqOxWqXElRszsLksj83zx-thumbnail-90c088b189f4.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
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
              trim: "gray",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "left-lapped-pauldron",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              metal: "black",
              wood: "red",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "red",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-7Zy5duSubprNO_HgTMYn0-main-99a66c4826d4.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-7Zy5duSubprNO_HgTMYn0-thumbnail-9f23781093f3.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "black",
              leather: "black",
              secondary: "black",
              gem: "black",
            },
          },
          {
            slot: "FACE",
            profile: "facewear-17ed62eb8d",
            color: "white",
            materialColors: {
              cloth: "white",
              metal: "white",
              trim: "red",
              secondary: "white",
              leather: "black",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "edged-field-coat",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              fur: "black",
              gem: "gray",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              metal: "black",
              wood: "red",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "red",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "red",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-uUFuKSWiPCrACf-q0utOv-main-4945ce573480.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-uUFuKSWiPCrACf-q0utOv-thumbnail-9e8a4af0b879.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "black",
              leather: "black",
              secondary: "black",
              gem: "black",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "white",
            materialColors: {
              cloth: "white",
              metal: "white",
              trim: "red",
              secondary: "white",
              leather: "black",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "spiral-scout-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              gem: "gray",
              leather: "black",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              metal: "black",
              wood: "red",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND_1",
            profile: "notched-field-blade",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-67y2U0eApUg6DtDPQtItV-main-b57b5f722179.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-67y2U0eApUg6DtDPQtItV-thumbnail-e3f381f900a3.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "black",
              leather: "black",
              secondary: "black",
              gem: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "spiral-scout-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "gray",
              trim: "black",
              gem: "white",
              leather: "black",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              leather: "gray",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "gray",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              leather: "gray",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "gray",
            materialColors: {
              cloth: "black",
              metal: "gray",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "gray",
            materialColors: {
              cloth: "black",
              metal: "gray",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND_1",
            profile: "notched-field-blade",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
          {
            slot: "HAND_2",
            profile: "notched-field-blade",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
              wood: "black",
            },
            mirror: true,
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-h8P71ZFiCsUxbGC6K30GI-main-4cff8ac4bbdf.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-h8P71ZFiCsUxbGC6K30GI-thumbnail-1efd4a7667c5.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "white",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "spiral-scout-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "white",
              trim: "black",
              gem: "ink-stitch",
              leather: "black",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "wind",
            materialColors: {
              cloth: "wind",
              secondary: "wind",
              trim: "wind",
              leather: "wind",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "wind",
            materialColors: {
              cloth: "wind",
              secondary: "wind",
              trim: "wind",
              leather: "wind",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "gray",
            materialColors: {
              cloth: "black",
              metal: "gray",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "gray",
            materialColors: {
              cloth: "black",
              metal: "gray",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND_1",
            profile: "notched-field-blade",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-N35Vvu2leTDHdr2dXK0AD-main-b82e203c9ca2.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-N35Vvu2leTDHdr2dXK0AD-thumbnail-db095152731a.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "cinder-mail",
            color: "cinder",
            materialColors: {
              cloth: "cinder",
              metal: "cinder-iron",
              leather: "black",
              trim: "ember",
              gem: "ember",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "red",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              metal: "black",
              wood: "red",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "cinder-sabre",
            color: "ember",
            materialColors: {
              metal: "ember",
              leather: "charcoal",
              trim: "cinder-iron",
              gem: "orange",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-HMFa6Mu3XNvKBXvDH3-0K-main-7e9af83eb0b0.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-HMFa6Mu3XNvKBXvDH3-0K-thumbnail-9964ba7b71fa.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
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
              trim: "red",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "red",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              metal: "black",
              wood: "red",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "HAND_EFFECT",
            profile: "flame-fists",
            color: "red",
            materialColors: {
              gem: "red",
              secondary: "orange",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-DYJ0TlyhrUXlUQT20VpcN-main-b4c313cc27d1.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-DYJ0TlyhrUXlUQT20VpcN-thumbnail-babcf1d06738.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "red",
            },
          },
          {
            slot: "CHEST",
            profile: "cinder-mail",
            color: "cinder",
            materialColors: {
              cloth: "cinder",
              metal: "cinder-iron",
              leather: "black",
              trim: "ember",
              gem: "ember",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "red",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              metal: "black",
              wood: "red",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "HAND_EFFECT",
            profile: "flame-fists",
            color: "red",
            materialColors: {
              gem: "red",
              secondary: "orange",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "EYES",
            profile: "glowing-eyes",
            color: "red",
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-5NelTeyn5V54f907iQH2w-main-598d1a9fff71.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-5NelTeyn5V54f907iQH2w-thumbnail-3921e5d16cdf.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-ponytail",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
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
              trim: "gold",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "left-lapped-pauldron",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gold",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              metal: "black",
              wood: "red",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "red",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-AuSVI02QCZNG7ftooiCtz-main-d770c474f948.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-AuSVI02QCZNG7ftooiCtz-thumbnail-11c4b425510c.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "headwear-85d99e4047",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "gray",
              leather: "black",
              secondary: "black",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "plate",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gray",
              gem: "gray",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
              cloth: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gray",
              metal: "black",
              wood: "gray",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "axe",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
          {
            slot: "HAND_2",
            profile: "axe",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
              leather: "black",
              wood: "black",
            },
            mirror: true,
          },
          {
            slot: "BACK",
            profile: "back-polearm",
            color: "black",
            materialColors: {
              metal: "gray",
              wood: "black",
              leather: "black",
            },
          },
        ],
      },
      files: ["https://uploadthing.b-cdn.net/f/5hcApRbCUCx63H_o_sec8.webp"],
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
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "black",
              leather: "black",
              secondary: "black",
              gem: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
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
              trim: "gold",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "gold",
              metal: "black",
              wood: "gold",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "blue",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "EYES",
            profile: "glowing-eyes",
            color: "yellow",
          },
          {
            slot: "HAND_1",
            profile: "leaf-spear",
            color: "gold",
            materialColors: {
              metal: "gold",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
        ],
      },
      files: ["https://uploadthing.b-cdn.net/f/Cw4oE45NzqUlaD620cJNL.webp"],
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
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "black",
              leather: "black",
              secondary: "black",
              gem: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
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
              trim: "gray",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "black",
              metal: "black",
              wood: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "blue",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
        ],
      },
      files: ["https://uploadthing.b-cdn.net/f/MF86Oy_bOE3NZUQauinAm.webp"],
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
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "headwear-71a0d74ebd",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "gray",
              leather: "black",
              secondary: "black",
              gem: "black",
            },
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
              trim: "gray",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
              cloth: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "gray",
              metal: "black",
              wood: "gray",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND_1",
            profile: "cinder-sabre",
            color: "ember",
            materialColors: {
              metal: "ember",
              leather: "charcoal",
              trim: "cinder-iron",
              gem: "orange",
            },
          },
        ],
      },
      files: ["https://uploadthing.b-cdn.net/f/YqVPKihRQhGql_UbH-GD3.webp"],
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
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "black",
              leather: "black",
              secondary: "black",
              gem: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "tunic-43ca6c36b9",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "gray",
              leather: "black",
              secondary: "black",
              trim: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
              cloth: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "black",
              metal: "black",
              wood: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "blue",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "gray",
            materialColors: {
              cloth: "black",
              metal: "gray",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "gray",
            materialColors: {
              cloth: "black",
              metal: "gray",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND_1",
            profile: "patrol-leaf-spear",
            color: "blue",
            materialColors: {
              metal: "blue",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
        ],
      },
      files: ["https://uploadthing.b-cdn.net/f/J4iBF7CPC5n3VsHfJZdjf.webp"],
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
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "headwear-85d99e4047",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "gold",
              leather: "black",
              secondary: "black",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "close-segmented-armour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              secondary: "black",
              trim: "gold",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gold",
              cloth: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gold",
              metal: "black",
              wood: "gold",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "sword",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-LmDfPrPIIJY-f9hzv7IJE-main-4e5cb7f3ea34.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-LmDfPrPIIJY-f9hzv7IJE-thumbnail-50526a6e56e2.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "brown",
            materialColors: {
              cloth: "brown",
              metal: "brown",
              trim: "brown",
              leather: "black",
              secondary: "brown",
              gem: "black",
            },
          },
          {
            slot: "facialHair",
            profile: "beard-stubble",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "edged-field-coat",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "black",
              trim: "black",
              fur: "black",
              gem: "gray",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              leather: "brown",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "brown",
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "black",
              metal: "black",
              wood: "black",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "brown",
            materialColors: {
              cloth: "black",
              metal: "brown",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "brown",
            materialColors: {
              cloth: "black",
              metal: "brown",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND_1",
            profile: "notched-field-blade",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-3LRn9KO0o17R4ojbzvifJ-main-8778f57b8a4f.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-3LRn9KO0o17R4ojbzvifJ-thumbnail-c70c7469c043.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "facialHair",
            profile: "beard-stubble",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "red",
            },
          },
          {
            slot: "CHEST",
            profile: "edged-field-coat",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "brown",
              trim: "black",
              fur: "black",
              gem: "gray",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "brown",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "black",
              metal: "black",
              wood: "black",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "brown",
            materialColors: {
              cloth: "black",
              metal: "brown",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "brown",
            materialColors: {
              cloth: "black",
              metal: "brown",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND_1",
            profile: "notched-field-blade",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-04yY9a20Yq4umVlXqCfpd-main-bda695cf315c.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-04yY9a20Yq4umVlXqCfpd-thumbnail-e540efa5c527.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hairstyle-0f0698794a",
            color: "black",
          },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "gold",
              trim: "purple",
              leather: "gold",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "JEWEL",
            profile: "necklace",
            color: "gold",
            materialColors: {
              metal: "gold",
              gem: "gold",
            },
          },
        ],
      },
      files: ["https://uploadthing.b-cdn.net/f/bP5_bSjN4KBRxQ49A7dw6.webp"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "blue",
          },
          {
            slot: "hair",
            profile: "hair-ponytail",
            color: "black",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "left-lapped-pauldron",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "blue",
              trim: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "blue",
            materialColors: {
              metal: "blue",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-QY69h271Nx9uHrBeR6jwW-main-b2d624ff6f62.webp",
        "thumbnail-hVNToXdtreQK9btm0qoqn.png",
        "thumbnail-6gg4LB4ngFIUeddXEl9nP.png",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-QY69h271Nx9uHrBeR6jwW-thumbnail-a7302bda6e19.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "black",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-coat",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "left-lapped-pauldron",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "red",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "SASH",
            profile: "hanging-side-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "red",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-7LMSPoGX6OMdjtpBu0mRs-main-8d4c7721b095.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-7LMSPoGX6OMdjtpBu0mRs-thumbnail-23da6ea6a113.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "black",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "brawler-wrap-tunic",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "left-lapped-pauldron",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "red",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "hanging-side-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "red",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-jXgvKSBhhLCqhE9t4VzCX-main-f0f6a44e7702.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-jXgvKSBhhLCqhE9t4VzCX-thumbnail-294e732b8700.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-high-spikes",
            color: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "white",
            materialColors: {
              cloth: "white",
              trim: "white",
              leather: "black",
              gem: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "hanging-side-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "red",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-GMxlkBSJ35CWS48YhKoG6-main-43e70c10e0b5.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-GMxlkBSJ35CWS48YhKoG6-thumbnail-e9608c78ae83.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "gray",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "gray",
              trim: "gray",
              leather: "gray",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "left-lapped-pauldron",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              leather: "gray",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "white",
              leather: "white",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "red",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-TOatobUxk7Flq7HWe4EfO-main-5bd9ce3a2053.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-TOatobUxk7Flq7HWe4EfO-thumbnail-d76cc0527950.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-topknot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "close-segmented-armour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              secondary: "black",
              leather: "brown",
              trim: "brown",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "left-lapped-pauldron",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "brown",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "brown",
              leather: "gray",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "SASH",
            profile: "hanging-side-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "sword",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "brown",
              trim: "brown",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-uO4sBfcUGUZ7SYUTEaq4Q-main-6a3b200cfb61.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-uO4sBfcUGUZ7SYUTEaq4Q-thumbnail-6b6ec0cb942e.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "gray",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              leather: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "traveller-coral",
              trim: "traveller-cream",
              leather: "traveller-coral",
            },
          },
          {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "white",
              leather: "blue",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "GLASSES",
            profile: "round-spectacles",
            color: "gray",
            materialColors: {
              metal: "gray",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-vod382vs003fpvgeujddzcas-main-3258637c4799.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-vod382vs003fpvgeujddzcas-thumbnail-f5691436527e.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-long",
            color: "white",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "segmented-field-vest",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "green",
              trim: "black",
              leather: "green",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "red",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-WMHV_3jN8BFtJmjdk5zuv-main-0c94404cdae1.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-WMHV_3jN8BFtJmjdk5zuv-thumbnail-9bbd4df5f746.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-long",
            color: "white",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "segmented-field-vest",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "green",
              trim: "black",
              leather: "green",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "red",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-pUESbqbSQkf8jZ_RIatnC-main-0c94404cdae1.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-pUESbqbSQkf8jZ_RIatnC-thumbnail-9bbd4df5f746.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-high-spikes",
            color: "black",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "gold",
            materialColors: {
              cloth: "gold",
              trim: "gold",
              leather: "black",
              gem: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "left-lapped-pauldron",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gold",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "red",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-XEF1l9ZgsrFqKiPWnanS9-main-9d9406ccd224.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-XEF1l9ZgsrFqKiPWnanS9-thumbnail-9e60e53c71bd.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-topknot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "white",
            materialColors: {
              cloth: "white",
              trim: "white",
              leather: "black",
              gem: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "hanging-side-sash",
            color: "gold",
            materialColors: {
              cloth: "gold",
              secondary: "gold",
              trim: "gold",
              leather: "gold",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "red",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-ZBIkFSPX25psvyIS2Is_y-main-b29d27c797e0.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-ZBIkFSPX25psvyIS2Is_y-thumbnail-8053c06f190d.png",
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
            color: "olive",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "olive",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-parted",
            color: "gray",
          },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "gray",
              trim: "black",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "white",
            materialColors: {
              cloth: "white",
              trim: "white",
              leather: "black",
              gem: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-g8l7lt-ua1ptrWvhqjrnl-main-7118349e6c67.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-g8l7lt-ua1ptrWvhqjrnl-thumbnail-965cf9a0101b.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "black",
              trim: "brown",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-67c0b038be",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              trim: "brown",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              secondary: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "SASH",
            profile: "hanging-side-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "gold",
            materialColors: {
              metal: "red",
              leather: "black",
              trim: "red",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-6soBZac1Wtx0Rj5A6RChu-main-89462e9d0206.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-6soBZac1Wtx0Rj5A6RChu-thumbnail-14f661cc83cf.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "gray",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              leather: "gray",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              leather: "gray",
            },
          },
          {
            slot: "CHEST",
            profile: "ragged-wrap-tunic",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "black",
              leather: "gray",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "gray",
            materialColors: {
              cloth: "gray",
              trim: "gray",
              leather: "black",
              gem: "black",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              leather: "gray",
            },
          },
          {
            slot: "HAND_1",
            profile: "oathkeeper-lantern-kit",
            color: "gray",
            materialColors: {
              secondary: "silver",
              leather: "black",
              metal: "gray",
              trim: "gold",
              gem: "tide-glow",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ldnRvHi_RXNArYK69n1gL.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-uMt9u0xlxGURiSh1ZBvEA.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "close-segmented-armour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              secondary: "black",
              leather: "gray",
              trim: "gray",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "purple",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "purple",
              trim: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "sword-arming",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-YvinZCoMWiz0RY8ZBP5EW-main-a9e2b7373ada.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-YvinZCoMWiz0RY8ZBP5EW-thumbnail-182e9f074496.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "pants",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "robe",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "purple",
              trim: "gray",
              leather: "purple",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "gray",
              leather: "purple",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "gray",
            materialColors: {
              metal: "gray",
              cloth: "gray",
              secondary: "gray",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-oi4bHe3upEhLkI-ElJuMX-main-6bc048fae741.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-oi4bHe3upEhLkI-ElJuMX-thumbnail-30776039135c.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "ragged-wrap-tunic",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "HAND_1",
            profile: "oathkeeper-lantern-kit",
            color: "gray",
            materialColors: {
              secondary: "silver",
              leather: "black",
              metal: "gray",
              trim: "gold",
              gem: "tide-glow",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-IG5Mbfi_2lpUTnUU4_XhZ-main-8bfb1c457ed1.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-IG5Mbfi_2lpUTnUU4_XhZ-thumbnail-3637c544fce5.png",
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
            color: "olive",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "olive",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-topknot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              leather: "brown",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              leather: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "left-lapped-pauldron",
            color: "brown",
            materialColors: {
              metal: "brown",
              trim: "gray",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "black",
              leather: "brown",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "weapon-c3921731e5",
            color: "gray",
            materialColors: {
              metal: "gray",
              wood: "brown",
              leather: "black",
              trim: "gray",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-6BeNEyxNcPhqcQL3q1KUM-main-8f535110b122.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-6BeNEyxNcPhqcQL3q1KUM-thumbnail-4c6052a890e8.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "blue",
          },
          {
            slot: "hair",
            profile: "hairstyle-0f0698794a",
            color: "white",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "tide-robe",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "blue",
              trim: "silver",
              leather: "blue",
            },
          },
          {
            slot: "HEAD",
            profile: "crown",
            color: "silver",
          },
          {
            slot: "HAND_1",
            profile: "elemental-staff",
            color: "blue",
            materialColors: {
              wood: "white",
              metal: "silver",
              cloth: "blue",
              secondary: "white",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-A65jEDcPuAXRGryWd6_05-main-7d6a53e18c41.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-A65jEDcPuAXRGryWd6_05-thumbnail-97139251fd42.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "olive",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "olive",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hairstyle-0f0698794a",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "single-shoulder-wrap",
            color: "green",
            materialColors: {
              cloth: "green",
              secondary: "green",
              trim: "gold",
            },
          },
          {
            slot: "BELT",
            profile: "hanging-side-sash",
            color: "green",
            materialColors: {
              cloth: "green",
              trim: "gold",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "gold",
          },
          {
            slot: "ARMS",
            profile: "wrapped-forearm-plates",
            color: "gold",
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "green",
          },
          {
            slot: "HAND_1",
            profile: "sword",
            color: "gold",
            materialColors: {
              metal: "gold",
              gem: "green",
              leather: "brown",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-RPyVKLWMVYK6nkznxkJas-main-772821913a45.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-RPyVKLWMVYK6nkznxkJas-thumbnail-224a77740a5b.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hairstyle-0f0698794a",
            color: "gray",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gray",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "gray",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "close-segmented-armour",
            color: "gray",
            materialColors: {
              metal: "gray",
              cloth: "black",
              trim: "black",
              secondary: "green",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "low-neck-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "BELT",
            profile: "hanging-side-sash",
            color: "green",
            materialColors: {
              cloth: "green",
              trim: "gray",
            },
          },
          {
            slot: "FOREARMS",
            profile: "padded-forearm-plates",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "gray",
              metal: "gray",
              leather: "black",
              wood: "brown",
              gem: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              metal: "black",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              trim: "black",
              metal: "gray",
              leather: "black",
              wood: "brown",
              gem: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "gray",
            materialColors: {
              metal: "gray",
              cloth: "black",
              leather: "black",
              trim: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "gray",
            materialColors: {
              metal: "gray",
              cloth: "black",
              leather: "black",
              trim: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-vo-LEVcDlA8UwZmR0A1Fk-main-373f8c962496.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-vo-LEVcDlA8UwZmR0A1Fk-thumbnail-494ee8c07a3a.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hairstyle-0f0698794a",
            color: "white",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "close-segmented-armour",
            color: "silver",
            materialColors: {
              metal: "silver",
              cloth: "black",
              trim: "gold",
              secondary: "white",
              leather: "black",
            },
          },
          {
            slot: "BELT",
            profile: "hanging-side-sash",
            color: "white",
            materialColors: {
              cloth: "white",
              trim: "gold",
            },
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "white",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "gray",
          },
          {
            slot: "NECKLACE",
            profile: "low-neck-wrap",
            color: "white",
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "gray",
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "gold",
            materialColors: {
              metal: "gold",
              leather: "gray",
            },
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "silver",
            materialColors: {
              metal: "silver",
              cloth: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "silver",
            materialColors: {
              metal: "silver",
              cloth: "black",
              leather: "black",
              trim: "gold",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-27wsf0Vneqm2NY0n13uDe-main-162367f19b87.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-27wsf0Vneqm2NY0n13uDe-thumbnail-adaf6b16aeb3.png",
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "wind-robe",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "black",
              leather: "gold",
              gem: "purple",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "purple",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "NECKLACE",
            profile: "low-neck-wrap",
            color: "purple",
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "purple",
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
          },
          {
            slot: "HAND",
            profile: "flame-fists",
            color: "purple",
            materialColors: {
              gem: "purple",
              secondary: "white",
            },
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              metal: "black",
              leather: "black",
              cloth: "black",
              trim: "gray",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-TFROlnvLv8Z0X5lXFoWyZ-main-e93e9f1f8115.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-TFROlnvLv8Z0X5lXFoWyZ-thumbnail-c1109dbc2d24.png",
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "ragged-wrap-tunic",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "red",
              trim: "red",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "red",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "NECKLACE",
            profile: "low-neck-wrap",
            color: "black",
          },
          {
            slot: "BACK",
            profile: "hooded-cloak",
            color: "black",
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "red",
          },
          {
            slot: "HAND",
            profile: "flame-fists",
            color: "red",
            materialColors: {
              gem: "red",
              secondary: "orange",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-5wQMuldqWUgqJ_ho4hsRZ-main-6f47c2324211.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-5wQMuldqWUgqJ_ho4hsRZ-thumbnail-20ad245953ca.png",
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hairstyle-fc1d81d2e1",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "spiral-scout-wrap",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "black",
              trim: "gray",
              leather: "black",
              gem: "gray",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "NECKLACE",
            profile: "low-neck-wrap",
            color: "black",
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "gray",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "frayed-shoulder-mantle",
            color: "black",
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "gray",
            materialColors: {
              metal: "gray",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-ocn1mKp6x3Nbsw9LnDEeK-main-4cb3106c7c32.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-ocn1mKp6x3Nbsw9LnDEeK-thumbnail-57ad6077da76.png",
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "HAIR",
            profile: "hair-windswept",
            color: "white",
          },
          {
            slot: "CHEST",
            profile: "wind-robe",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "red",
              leather: "gold",
              gem: "red",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "NECKLACE",
            profile: "low-neck-wrap",
            color: "red",
          },
          {
            slot: "BACK",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "red",
            materialColors: {
              metal: "red",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-oeK8NeH9-pUVMuCuLFQ88-main-1a94e6da1e21.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-oeK8NeH9-pUVMuCuLFQ88-thumbnail-8865e02665c1.png",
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "close-segmented-armour",
            color: "black",
            materialColors: {
              metal: "gray",
              cloth: "black",
              trim: "black",
              secondary: "black",
              leather: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-85d99e4047",
            color: "black",
            materialColors: {
              metal: "gray",
              trim: "black",
              cloth: "black",
              leather: "black",
            },
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "black",
          },
          {
            slot: "LEGS",
            profile: "legarmour",
            color: "black",
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
          },
          {
            slot: "SHOULDERS",
            profile: "frayed-shoulder-mantle",
            color: "black",
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "black",
          },
          {
            slot: "HAND_1",
            profile: "sword",
            color: "gray",
            materialColors: {
              metal: "gray",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-WxsmoaAoV0y8vqcWYw96y-main-a44d592648f5.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-WxsmoaAoV0y8vqcWYw96y-thumbnail-804a2a725bf9.png",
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "plate",
            color: "gold",
            materialColors: {
              metal: "gold",
              cloth: "black",
              leather: "black",
              trim: "gold",
              gem: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "gold",
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "black",
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "gold",
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "gold",
          },
          {
            slot: "LEGS",
            profile: "legarmour",
            color: "gold",
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
          },
          {
            slot: "HAND_1",
            profile: "leaf-spear",
            color: "gold",
            materialColors: {
              metal: "gold",
              wood: "brown",
              leather: "black",
            },
          },
          {
            slot: "HAND_2",
            profile: "shield",
            color: "gold",
            materialColors: {
              metal: "gold",
              cloth: "black",
              secondary: "gold",
              leather: "brown",
            },
            mirror: true,
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-fOOwL00SnLUTuUQ4IK8-H-main-9b6d8877c3a7.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-fOOwL00SnLUTuUQ4IK8-H-thumbnail-da337174efc3.png",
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
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-wrap",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "gray",
              trim: "gold",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "white",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "NECKLACE",
            profile: "low-neck-wrap",
            color: "white",
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "gray",
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "gray",
          },
          {
            slot: "ARMS",
            profile: "wrapped-forearm-plates",
            color: "gray",
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "gray",
          },
          {
            slot: "HAND_1",
            profile: "jewel-staff",
            color: "gold",
            materialColors: {
              metal: "gold",
              wood: "gray",
              gem: "blue",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-tWOsBRrGGQzbZFXgcb3Cw-main-1db42f7a7246.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-tWOsBRrGGQzbZFXgcb3Cw-thumbnail-7c3de4bf1cee.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "plate",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "gold",
              gem: "gold",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "hair",
            profile: "hair-long",
            color: "white",
          },
          {
            slot: "HEAD",
            profile: "crown",
            color: "gold",
            materialColors: {
              metal: "gold",
              trim: "gold",
              gem: "white",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "white",
              leather: "white",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "white",
              leather: "white",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "gold",
              leather: "white",
            },
          },
          {
            slot: "HAND_1",
            profile: "sword",
            color: "gold",
            materialColors: {
              metal: "gold",
              wood: "black",
              leather: "black",
              trim: "gold",
              gem: "gold",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-GYCvy2Otl6hWZ2uwDS7aX-main-36c6a00d78c8.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-GYCvy2Otl6hWZ2uwDS7aX-thumbnail-b392ef5ca2c0.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "purple",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "purple",
              trim: "gray",
              leather: "purple",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "purple",
              trim: "gray",
              leather: "purple",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "purple",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "sword-arming",
            color: "purple",
            materialColors: {
              metal: "purple",
              wood: "black",
              leather: "black",
              trim: "purple",
              gem: "purple",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-psxanDcHJH0v_MDH5YhyH-main-8daf6a1df6ec.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-psxanDcHJH0v_MDH5YhyH-thumbnail-f75e7ceef086.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "plate",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "gold",
              gem: "gold",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "purple",
            materialColors: {
              metal: "purple",
              cloth: "purple",
              leather: "purple",
              trim: "gold",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "gold",
              leather: "purple",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "purple",
            materialColors: {
              metal: "purple",
              leather: "purple",
              trim: "gold",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-bb1602bcf7",
            color: "black",
            materialColors: {
              trim: "gold",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "gold",
              leather: "purple",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "gold",
              leather: "purple",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-i8oFdDcneF7YE-8VpQsu3-main-662447fc7184.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-i8oFdDcneF7YE-8VpQsu3-thumbnail-83770ba37444.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "plate",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "gold",
              gem: "gold",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "black",
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "purple",
              trim: "gray",
              leather: "purple",
            },
          },
          {
            slot: "SASH",
            profile: "hanging-side-sash",
            color: "orange",
            materialColors: {
              cloth: "orange",
              secondary: "orange",
              trim: "orange",
              leather: "orange",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              wood: "black",
              leather: "black",
              trim: "silver",
              gem: "silver",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/K7pkwuJFEyiJYUCG-pD_B.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-CNBMKLyj5vAj-QqsTReSi.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "robe",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              secondary: "purple",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "purple",
            materialColors: {
              metal: "purple",
              cloth: "purple",
              leather: "purple",
              trim: "gold",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "gold",
              leather: "purple",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "purple",
            materialColors: {
              metal: "purple",
              leather: "purple",
              trim: "gold",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gold",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "gold",
            materialColors: {
              cloth: "gold",
              trim: "gold",
              gem: "black",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "purple",
              trim: "gold",
            },
          },
          {
            slot: "HAND_1",
            profile: "hammer",
            color: "purple",
            materialColors: {
              metal: "purple",
              wood: "black",
              trim: "gold",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-axTRSadaZbUepfT40-7cM-main-4edd0cba5c5c.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-axTRSadaZbUepfT40-7cM-thumbnail-a5e84851da34.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "gold",
            materialColors: {
              metal: "gold",
              trim: "red",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "plate",
            color: "gold",
            materialColors: {
              metal: "gold",
              cloth: "black",
              leather: "black",
              trim: "gold",
              gem: "gold",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "gold",
            materialColors: {
              metal: "gold",
              cloth: "gold",
              leather: "gold",
              trim: "red",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "gold",
            materialColors: {
              cloth: "gold",
              secondary: "gold",
              trim: "red",
              leather: "gold",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "gold",
            materialColors: {
              metal: "gold",
              leather: "gold",
              trim: "red",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-6c7ff7217b",
            color: "gold",
            materialColors: {
              metal: "gold",
              cloth: "red",
              trim: "red",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "gold",
              leather: "red",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "gold",
              leather: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "sword",
            color: "gold",
            materialColors: {
              metal: "gold",
              wood: "black",
              leather: "black",
              trim: "gold",
              gem: "gold",
            },
          },
          {
            slot: "HAND_2",
            profile: "shield",
            color: "gold",
            materialColors: {
              metal: "gold",
              cloth: "red",
              secondary: "gold",
              leather: "black",
            },
            mirror: true,
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "gold",
            materialColors: {
              cloth: "gold",
              trim: "gold",
              leather: "black",
              gem: "red",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/content-Mze5A3srtyycdxFC-sMwp.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-6Epsi6Q6XFmZi2XnV2EUg-thumbnail-f5af92f09187.png",
        "https://uploadthing.b-cdn.net/f/ZQiYx8TmDIV9zlQqiHDAY.png",
        "https://uploadthing.b-cdn.net/f/Y9Fl-qUUSb6HJWuOlHDUx.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "purple",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "purple",
              trim: "black",
              leather: "purple",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "purple",
              trim: "black",
              leather: "purple",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "purple",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_EFFECT",
            profile: "flame-fists",
            color: "purple",
            materialColors: {
              gem: "purple",
              secondary: "purple",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-MGpps-kXOFm4aNBYahJ0_-main-ae828c004b3c.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-MGpps-kXOFm4aNBYahJ0_-thumbnail-2b72ba4a436f.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "purple",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "purple",
              trim: "gray",
              leather: "purple",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "purple",
              trim: "gray",
              leather: "purple",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "purple",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gray",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-JU2BgfdcWsBYGeHUgHMi_-main-61b46c61cd36.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-JU2BgfdcWsBYGeHUgHMi_-thumbnail-8af9be658789.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "hair",
            profile: "hair-long",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "ragged-wrap-tunic",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "brown",
              trim: "gold",
              leather: "brown",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "brown",
              trim: "gold",
              leather: "brown",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              wood: "black",
              leather: "black",
              trim: "silver",
              gem: "silver",
            },
          },
        ],
      },
      files: ["https://uploadthing.b-cdn.net/f/zp6KUV6D1n_kEJ4C9UHup.png"],
    },
    {
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "plate",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "blue",
              gem: "blue",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "blue",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "blue",
              leather: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              metal: "black",
              leather: "black",
              trim: "blue",
            },
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "gray",
              leather: "blue",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "blue",
            materialColors: {
              metal: "blue",
              wood: "black",
              leather: "black",
              trim: "blue",
              gem: "blue",
            },
          },
          {
            slot: "HEAD",
            profile: "crown",
            color: "blue",
            materialColors: {
              metal: "blue",
              trim: "silver",
              gem: "blue",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-fDU9jCPZtH7YHbdQPO9RF-main-25d24b15223f.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-fDU9jCPZtH7YHbdQPO9RF-thumbnail-e07350214cd7.png",
        "https://uploadthing.b-cdn.net/f/thumbnail-qZjA4HfYN1Uk3tQph7NfF.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "ragged-wrap-tunic",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "HAND_1",
            profile: "oathkeeper-lantern-kit",
            color: "gray",
            materialColors: {
              secondary: "silver",
              leather: "black",
              metal: "gray",
              trim: "gold",
              gem: "tide-glow",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-b8PGgZl8zNNr6UdWH9dBv-main-cf92ba267d7e.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-b8PGgZl8zNNr6UdWH9dBv-thumbnail-2cd8ffcdaca0.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "close-segmented-armour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              secondary: "black",
              leather: "gray",
              trim: "gray",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "purple",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "purple",
              trim: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "sword-arming",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-9yLEi0OoYxcIL0a2XYkWk-main-effaa1d55cb6.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-9yLEi0OoYxcIL0a2XYkWk-thumbnail-679d96babc30.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "white",
              leather: "white",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "blue",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "plate",
            color: "white",
            materialColors: {
              metal: "white",
              cloth: "gray",
              leather: "black",
              trim: "blue",
              gem: "blue",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "white",
            materialColors: {
              metal: "white",
              cloth: "white",
              leather: "white",
              trim: "blue",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "blue",
              leather: "white",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "white",
            materialColors: {
              metal: "white",
              leather: "white",
              trim: "blue",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-85d99e4047",
            color: "white",
            materialColors: {
              metal: "white",
              cloth: "white",
              secondary: "white",
              leather: "white",
              trim: "blue",
              gem: "blue",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "white",
              leather: "white",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "white",
              leather: "white",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "purple",
              trim: "blue",
              leather: "purple",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "white",
              leather: "purple",
            },
          },
          {
            slot: "HAND_1",
            profile: "leaf-spear",
            color: "blue",
            materialColors: {
              metal: "blue",
              wood: "black",
              leather: "black",
              trim: "blue",
              gem: "blue",
            },
          },
          {
            slot: "HAND_2",
            profile: "shield",
            color: "white",
            materialColors: {
              metal: "silver",
              cloth: "blue",
              secondary: "white",
              leather: "black",
            },
            mirror: true,
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/b2LzvsTym65l6CqFz9IKM.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-B1Mz1L2O_R5Q_PwKw8jtM.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "white",
              leather: "white",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "white",
            materialColors: {
              metal: "white",
              trim: "purple",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "plate",
            color: "white",
            materialColors: {
              metal: "white",
              cloth: "gray",
              leather: "black",
              trim: "purple",
              gem: "purple",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "white",
            materialColors: {
              metal: "white",
              cloth: "white",
              leather: "white",
              trim: "purple",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "purple",
              leather: "white",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "white",
            materialColors: {
              metal: "white",
              leather: "white",
              trim: "purple",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-bb1602bcf7",
            color: "white",
            materialColors: {
              trim: "purple",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "white",
              leather: "white",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "white",
              leather: "purple",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "purple",
              leather: "white",
            },
          },
          {
            slot: "HAND_1",
            profile: "sword",
            color: "silver",
            materialColors: {
              metal: "silver",
              wood: "black",
              leather: "black",
              trim: "silver",
              gem: "silver",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-3XMsIV6Yv4jy-uaJAe52f-main-35a087c90062.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-3XMsIV6Yv4jy-uaJAe52f-thumbnail-da7ff571d5b8.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "plate",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "gold",
              gem: "gold",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              metal: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "hair",
            profile: "hair-high-spikes",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "gold",
            materialColors: {
              cloth: "gold",
              secondary: "gold",
              trim: "gold",
              leather: "gold",
            },
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-5nfTe8PUxNO4ktfL1-OgP-main-4d1117c9265c.webp",
        "thumbnail-exsb7b2vxzpBuMx3zqIdd.png",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-5nfTe8PUxNO4ktfL1-OgP-thumbnail-3dcd47ca534c.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "white",
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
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
            slot: "HAND_2",
            profile: "great-katana",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "red",
              leather: "black",
            },
            mirror: true,
          },
          {
            slot: "CHEST",
            profile: "scaled-serpent-cuirass",
            color: "red",
            materialColors: {
              cloth: "black",
              metal: "red",
              trim: "gold",
              secondary: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "paired-serpent-pauldrons",
            color: "red",
            materialColors: {
              cloth: "black",
              metal: "red",
              trim: "gold",
              wood: "gold",
              gem: "gold",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "scaled-serpent-tassets",
            color: "red",
            materialColors: {
              cloth: "black",
              secondary: "black",
              metal: "red",
              wood: "gold",
              trim: "gold",
              leather: "black",
              gem: "gold",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "red",
            materialColors: {
              cloth: "black",
              metal: "red",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "red",
            materialColors: {
              cloth: "black",
              metal: "red",
              trim: "gold",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/Dweb1FV9DYyMoTEoEP52t.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-KmaS1ew-oAvKQ7sfatT8Z.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "gray",
            materialColors: {
              cloth: "gray",
              trim: "black",
              wood: "gray",
              leather: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "segmented-field-vest",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              metal: "gray",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "red",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-s1wwyd11ljbxi9ny3qubtdhi-main-4c4390661016.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-s1wwyd11ljbxi9ny3qubtdhi-thumbnail-2199eafaac43.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "red",
              leather: "black",
              secondary: "black",
              gem: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "cinder-mail",
            color: "cinder",
            materialColors: {
              cloth: "cinder",
              metal: "cinder-iron",
              leather: "black",
              trim: "ember",
              gem: "ember",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "red",
              cloth: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              metal: "black",
              wood: "red",
              leather: "black",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "cinder-sabre",
            color: "ember",
            materialColors: {
              metal: "ember",
              trim: "cinder-iron",
              leather: "charcoal",
              gem: "ember",
            },
          },
          {
            slot: "BACK",
            profile: "back-polearm",
            color: "black",
            materialColors: {
              metal: "red",
              wood: "black",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "red",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-2r5LghYdi8AjThUJ4EvEU-main-281218bd810b.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-2r5LghYdi8AjThUJ4EvEU-thumbnail-35339c6e40ce.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "brown",
          },
          {
            slot: "EYES",
            profile: "glowing-eyes",
            color: "red",
          },
          {
            slot: "HAND_1",
            profile: "axe",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "scaled-serpent-cuirass",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "red",
              secondary: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "paired-serpent-pauldrons",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "red",
              wood: "red",
              gem: "red",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "scaled-serpent-tassets",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              metal: "black",
              wood: "red",
              trim: "red",
              leather: "black",
              gem: "red",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "EARS",
            profile: "face-134056ba02",
            color: "ivory",
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-ALmXM9MWha5O1jek4Ms-b-main-115d8662ea47.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-ALmXM9MWha5O1jek4Ms-b-thumbnail-ca56d06763ba.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "brown",
          },
          {
            slot: "EYES",
            profile: "glowing-eyes",
            color: "red",
          },
          {
            slot: "HAND_1",
            profile: "axe",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "scaled-serpent-cuirass",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "red",
              secondary: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "paired-serpent-pauldrons",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "red",
              wood: "red",
              gem: "red",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "scaled-serpent-tassets",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              metal: "black",
              wood: "red",
              trim: "red",
              leather: "black",
              gem: "red",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "EARS",
            profile: "face-134056ba02",
            color: "ivory",
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-2funBtkr_5b5QW_7KM0Nn-main-115d8662ea47.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-2funBtkr_5b5QW_7KM0Nn-thumbnail-ca56d06763ba.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "red",
              leather: "black",
              secondary: "black",
              gem: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "cinder-mail",
            color: "cinder",
            materialColors: {
              cloth: "cinder",
              metal: "cinder-iron",
              leather: "black",
              trim: "ember",
              gem: "ember",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "red",
              cloth: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              metal: "black",
              wood: "red",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "red",
          },
          {
            slot: "HAND_1",
            profile: "cinder-sabre",
            color: "ember",
            materialColors: {
              metal: "ember",
              trim: "cinder-iron",
              leather: "charcoal",
              gem: "ember",
            },
          },
          {
            slot: "HAND_2",
            profile: "cinder-sabre",
            color: "ember",
            materialColors: {
              metal: "ember",
              trim: "cinder-iron",
              leather: "charcoal",
              gem: "ember",
            },
            mirror: true,
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "red",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-Zap3M6sNddUf3G5YXAzqA-main-3a3d7ab95bf9.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-Zap3M6sNddUf3G5YXAzqA-thumbnail-95bc5c4a7611.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "headwear-19ddfab955",
            color: "gold",
            materialColors: {
              cloth: "gold",
              metal: "gold",
              trim: "red",
              leather: "black",
              secondary: "gold",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "plate",
            color: "gold",
            materialColors: {
              cloth: "black",
              metal: "gold",
              leather: "black",
              trim: "red",
              gem: "red",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "gold",
            materialColors: {
              metal: "gold",
              trim: "red",
              cloth: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "gold",
              metal: "black",
              wood: "gold",
              leather: "black",
            },
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "leaf-spear",
            color: "gold",
            materialColors: {
              metal: "gold",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "gold",
            materialColors: {
              cloth: "black",
              metal: "gold",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "gold",
            materialColors: {
              cloth: "black",
              metal: "gold",
              trim: "red",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-w_KKCdLoN6ReVAOP-KZ5P-main-9f45a14d09ca.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-w_KKCdLoN6ReVAOP-KZ5P-thumbnail-267c249aeafa.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "headwear-19ddfab955",
            color: "blue",
            materialColors: {
              leather: "blue",
              trim: "silver",
            },
          },
          {
            slot: "CHEST",
            profile: "plate",
            color: "blue",
            materialColors: {
              cloth: "black",
              metal: "blue",
              leather: "black",
              trim: "silver",
              gem: "silver",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "blue",
            materialColors: {
              metal: "blue",
              trim: "silver",
              cloth: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "silver",
              metal: "black",
              wood: "silver",
              leather: "black",
            },
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "HAND_1",
            profile: "patrol-leaf-spear",
            color: "blue",
            materialColors: {
              metal: "blue",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "blue",
            materialColors: {
              cloth: "black",
              metal: "blue",
              trim: "silver",
              leather: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "blue",
            materialColors: {
              cloth: "black",
              metal: "blue",
              trim: "silver",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-vP20ROJaCB7KzViQELW__-main-15a6cdf7bd42.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-vP20ROJaCB7KzViQELW__-thumbnail-ffcb85a006d1.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "headwear-1477253d20",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "gold",
              leather: "black",
              secondary: "black",
              gem: "black",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "great-katana",
            color: "gold",
            materialColors: {
              metal: "gold",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "BACK",
            profile: "back-polearm",
            color: "black",
            materialColors: {
              metal: "gold",
              wood: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "scaled-serpent-cuirass",
            color: "red",
            materialColors: {
              cloth: "black",
              metal: "red",
              trim: "gold",
              secondary: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "paired-serpent-pauldrons",
            color: "red",
            materialColors: {
              cloth: "black",
              metal: "red",
              trim: "gold",
              wood: "gold",
              gem: "gold",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "scaled-serpent-tassets",
            color: "red",
            materialColors: {
              cloth: "black",
              secondary: "black",
              metal: "red",
              wood: "gold",
              trim: "gold",
              leather: "black",
              gem: "gold",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "red",
            materialColors: {
              cloth: "black",
              metal: "red",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "red",
            materialColors: {
              cloth: "black",
              metal: "red",
              trim: "gold",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-rkNi32zPcZOqfHkZMgCh9-main-e1094ee8b512.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-rkNi32zPcZOqfHkZMgCh9-thumbnail-f0fcb6476ded.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "facewear-17ed62eb8d",
            color: "white",
            materialColors: {
              cloth: "white",
              metal: "white",
              trim: "red",
              secondary: "white",
              leather: "black",
              gem: "black",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "HAND_1",
            profile: "serpent-broadsword",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "scaled-serpent-cuirass",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "purple",
              secondary: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "paired-serpent-pauldrons",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "purple",
              wood: "purple",
              gem: "purple",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "scaled-serpent-tassets",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              metal: "black",
              wood: "purple",
              trim: "purple",
              leather: "black",
              gem: "purple",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "purple",
              leather: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "purple",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-MxxDyNdkGGi5jO6JMWIv9-main-868722bcbe47.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-MxxDyNdkGGi5jO6JMWIv9-thumbnail-69cd18c58187.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "black",
              leather: "black",
              secondary: "black",
              gem: "black",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "white",
            materialColors: {
              cloth: "white",
              metal: "white",
              trim: "red",
              secondary: "white",
              leather: "black",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "edged-field-coat",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              fur: "black",
              gem: "gray",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-czs_soa4-j2Qq42Y_E0d9-main-3a3127522a1c.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-czs_soa4-j2Qq42Y_E0d9-thumbnail-c5621478df23.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "serpent-broadsword",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "scaled-serpent-cuirass",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "purple",
              secondary: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "paired-serpent-pauldrons",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "purple",
              wood: "purple",
              gem: "purple",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "scaled-serpent-tassets",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              metal: "black",
              wood: "purple",
              trim: "purple",
              leather: "black",
              gem: "purple",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "purple",
              leather: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "purple",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-6piQnTPE4Ol18kz1_AfT6-main-36d8e2ca9296.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-6piQnTPE4Ol18kz1_AfT6-thumbnail-c5044da7c811.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "headwear-97f223f1f8",
            color: "red",
            materialColors: {
              leather: "red",
              trim: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "plate",
            color: "red",
            materialColors: {
              cloth: "black",
              metal: "red",
              leather: "black",
              trim: "black",
              gem: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "red",
            materialColors: {
              metal: "red",
              trim: "black",
              cloth: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              metal: "black",
              wood: "red",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "red",
            materialColors: {
              cloth: "black",
              metal: "red",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "red",
            materialColors: {
              cloth: "black",
              metal: "red",
              trim: "black",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-XtlMPnlkDit5NBZPAgBf7-main-b658b735cb71.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-XtlMPnlkDit5NBZPAgBf7-thumbnail-a1efe4ec080c.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "headwear-50a041ec4f",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "purple",
              leather: "black",
              secondary: "black",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "plate",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "purple",
              gem: "purple",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "purple",
              cloth: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "purple",
              metal: "black",
              wood: "purple",
              leather: "black",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "HAND_1",
            profile: "jewel-staff",
            color: "purple",
            materialColors: {
              wood: "black",
              metal: "silver",
              gem: "purple",
              trim: "purple",
            },
          },
          {
            slot: "FOREARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "purple",
              leather: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              trim: "purple",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-EvdnHl3slI3osBfXSKRzP-main-bdeff97d1f00.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-EvdnHl3slI3osBfXSKRzP-thumbnail-d116f6573c75.png",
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
            eyes: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "facewear-17ed62eb8d",
            color: "white",
            materialColors: {
              cloth: "white",
              metal: "white",
              trim: "red",
              secondary: "white",
              leather: "black",
              gem: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "ragged-wrap-tunic",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "red",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "MANTLE",
            profile: "frayed-shoulder-mantle",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "red",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "red",
              metal: "black",
              wood: "red",
              leather: "black",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "gray",
            materialColors: {
              metal: "gray",
              trim: "black",
              leather: "black",
              wood: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/UIlp-c-DC6fmAFoiLQCWx.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-c-8_7aulVK3Vu_2rp_mBx.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "blue",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              wraps: "black",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "hair",
            profile: "hair-low-knot",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "tidebound-travel-coat",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "blue",
              leather: "black",
              metal: "gray",
              trim: "gray",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "blue",
              trim: "gray",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "blue",
              trim: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "gray",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "blue",
              secondary: "black",
              wraps: "black",
            },
          },
          {
            slot: "SASH",
            profile: "hanging-side-sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "black",
              trim: "gray",
              leather: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "bound-shin-guards",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "black",
              trim: "gray",
              leather: "black",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-main-5cda5e3df1ac.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-thumbnail-d8585a1cbbce.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "red",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              wraps: "black",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              secondary: "black",
              leather: "black",
              trim: "red",
              wraps: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "red",
              secondary: "black",
              wraps: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              metal: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "hair",
            profile: "hair-long",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "headwear-54ce832f68",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "white",
            },
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              wood: "black",
              leather: "black",
              trim: "silver",
              gem: "silver",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-mt3fylpp3DSvKamRuYvJo-main-18502289d430.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-mt3fylpp3DSvKamRuYvJo-thumbnail-13df93667da0.png",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-G7k1lg5nJCV0etLjuE1-I-main-18502289d430.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-G7k1lg5nJCV0etLjuE1-I-thumbnail-13df93667da0.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "blue",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "hair",
            profile: "hair-long",
            color: "white",
          },
          {
            slot: "CHEST",
            profile: "tide-robe",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "white",
              trim: "gold",
              leather: "blue",
              metal: "gold",
            },
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "blue",
              trim: "gold",
              leather: "blue",
            },
          },
          {
            slot: "HEAD",
            profile: "crown",
            color: "blue",
            materialColors: {
              metal: "blue",
              trim: "gold",
              gem: "white",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "gold",
            materialColors: {
              metal: "gold",
              cloth: "gold",
              leather: "black",
              trim: "blue",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "blue",
            materialColors: {
              metal: "blue",
              cloth: "blue",
              leather: "black",
              trim: "gold",
              secondary: "black",
              wraps: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "elemental-staff",
            color: "silver",
            materialColors: {
              metal: "silver",
              wood: "black",
              cloth: "blue",
              secondary: "blue",
              trim: "blue",
              gem: "blue",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-uzAaQSkGakjsC-xUkEZgQ-main-e7cb75c6216a.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-uzAaQSkGakjsC-xUkEZgQ-thumbnail-8d55c8d04a7c.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "blue",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              leather: "white",
              trim: "white",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "white",
            materialColors: {
              cloth: "white",
              leather: "white",
              wraps: "white",
              trim: "gold",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "hair",
            profile: "hair-long",
            color: "white",
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "green",
              trim: "gold",
              leather: "green",
            },
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "green",
              trim: "gold",
              leather: "green",
            },
          },
          {
            slot: "HEAD",
            profile: "headwear-eb65865e8b",
            color: "gold",
            materialColors: {
              metal: "gold",
              cloth: "white",
              trim: "gold",
            },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "green",
              leather: "white",
            },
          },
          {
            slot: "SASH",
            profile: "hanging-side-sash",
            color: "green",
            materialColors: {
              cloth: "green",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "fan",
            color: "green",
            materialColors: {
              cloth: "green",
              secondary: "white",
              wood: "gold",
              metal: "gold",
              trim: "gold",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-jTB6PFXFDNF2RsIoFhZoz-main-0f700839dd42.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-jTB6PFXFDNF2RsIoFhZoz-thumbnail-6d7fad763bbb.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "red",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              secondary: "black",
              leather: "black",
              trim: "red",
              wraps: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "red",
              secondary: "black",
              wraps: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              metal: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "hair",
            profile: "hair-long",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "pact-horns",
            color: "red",
          },
          {
            slot: "SASH",
            profile: "hanging-side-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "black",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "HAND_2",
            profile: "shield",
            color: "black",
            materialColors: {
              metal: "black",
              wood: "black",
              leather: "black",
              trim: "red",
              gem: "red",
            },
            mirror: true,
          },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzM4sGF31cLXcweuU7CfBRq2T3S1iWhVAz8Glb",
        "https://uploadthing.b-cdn.net/f/thumbnail-YHxwGb2kk9iQNT3YabF9w.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "red",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              secondary: "black",
              leather: "black",
              trim: "red",
              wraps: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "red",
              secondary: "black",
              wraps: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              metal: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "hair",
            profile: "hair-long",
            color: "white",
          },
          {
            slot: "HEAD",
            profile: "pact-horns",
            color: "red",
          },
          {
            slot: "NECK",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "red",
            },
          },
          {
            slot: "SASH",
            profile: "hanging-side-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "black",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "black",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              wood: "black",
              leather: "black",
              trim: "red",
              gem: "red",
            },
          },
          {
            slot: "HAND_2",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              wood: "black",
              leather: "black",
              trim: "red",
              gem: "red",
            },
            mirror: true,
          },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzjXr8HCImc39ZTe6WMYKBx5v7QSbuFdLykit8",
        "https://uploadthing.b-cdn.net/f/thumbnail-LIabS-_RELg6xbneXMrnj.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "hair",
            profile: "hair-long",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "pact-horns",
            color: "red",
          },
          {
            slot: "CHEST",
            profile: "open-travel-kimono",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "red",
              trim: "gold",
              leather: "red",
            },
          },
          {
            slot: "SASH",
            profile: "hanging-side-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "red",
              trim: "gold",
              leather: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "fan",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "black",
              wood: "gold",
              metal: "gold",
              trim: "gold",
            },
          },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzezoMaEw9S8VReqhaitN7XMmEsl9YOz6rxW2k",
        "https://uploadthing.b-cdn.net/f/thumbnail-oInW9JfXFgmP3YVdxnS4x.png",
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
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "ivory",
            eyes: "red",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "footarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "gloves",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "sleeved-segmented-cuirass",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              secondary: "black",
              leather: "black",
              trim: "gold",
              wraps: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "FOREARMS",
            profile: "wrapped-forearm-plates",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              leather: "black",
              trim: "gold",
              secondary: "black",
              wraps: "black",
            },
          },
          {
            slot: "SHINS",
            profile: "legarmour",
            color: "black",
            materialColors: {
              metal: "black",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "hair",
            profile: "hair-long",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "pact-horns",
            color: "red",
          },
          {
            slot: "SASH",
            profile: "hanging-side-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "red",
            materialColors: {
              metal: "red",
              wood: "black",
              leather: "black",
              trim: "gold",
              gem: "gold",
            },
          },
        ],
      },
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzT6SrXREUitJKAXwp5ZWhojMyv4gO2kaPrdYn",
        "https://uploadthing.b-cdn.net/f/thumbnail-xTNHMGxI5PzIP7vVWd_OO.png",
      ],
    },
    {
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "blue",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "light",
            eyes: "blue",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "blue",
          },
          {
            slot: "hair",
            profile: "hair-wavy",
            color: "blue",
          },
          {
            slot: "CHEST",
            profile: "robe",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "white",
              leather: "blue",
            },
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "white",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "white",
            materialColors: {
              cloth: "white",
              trim: "silver",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-mGZm1NTqwcRNkDr5bLsaQ-main-5f2587d5e159.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-mGZm1NTqwcRNkDr5bLsaQ-thumbnail-8af5cfb86078.png",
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
            color: "green",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "light",
            eyes: "blue",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "ragged-wrap-tunic",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
          },
          {
            slot: "NECKLACE",
            profile: "low-neck-wrap",
            color: "black",
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
          },
          {
            slot: "HAND",
            profile: "flame-fists",
            color: "green",
            materialColors: {
              gem: "green",
              secondary: "green",
            },
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-KmP-42NPoaW0kPZZSQlZi-main-36a7062d4366.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-KmP-42NPoaW0kPZZSQlZi-thumbnail-b25ac6f8baef.png",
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
            color: "green",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "light",
            eyes: "yellow",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "tunic-43ca6c36b9",
            color: "black",
          },
          {
            slot: "HEAD",
            profile: "headband-tied",
            color: "black",
          },
          {
            slot: "NECKLACE",
            profile: "low-neck-wrap",
            color: "black",
          },
          {
            slot: "ARMS",
            profile: "cloth-wrist-wraps",
            color: "black",
          },
        ],
      },
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-d-t1xbnAoIZWEE2F8U8iS-main-ffdb05f48f77.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-d-t1xbnAoIZWEE2F8U8iS-thumbnail-69affe0aa189.png",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-7rTiCa1loO3kyEewmxHJH-main-ffdb05f48f77.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-7rTiCa1loO3kyEewmxHJH-thumbnail-69affe0aa189.png",
      ],
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-v4qXpimMiwLzGn9tVzebe-main-0048bcab041e.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-v4qXpimMiwLzGn9tVzebe-thumbnail-b7282acbae81.png",
      ],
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
            profile: "loose-training-trousers",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "brown",
              leather: "brown",
            },
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "brown",
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-wrap",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "black",
              leather: "brown",
            },
          },
          {
            slot: "BACK",
            profile: "backwear-3c5d72d415",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              leather: "black",
            },
          },
          {
            slot: "HAND_2",
            profile: "dagger",
            color: "blue",
            materialColors: {
              metal: "blue",
              leather: "black",
              trim: "blue",
            },
            mirror: true,
          },
          {
            slot: "HAND_EFFECT",
            profile: "single-hand-flames",
            color: "blue",
            materialColors: {
              gem: "blue",
              secondary: "white",
            },
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-4aTOYUEqgnzxgblxji-bo-main-45c39ddc0eae.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-4aTOYUEqgnzxgblxji-bo-thumbnail-b6acc7b89a38.png",
      ],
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
            profile: "loose-training-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "cloth-wrist-wraps",
            color: "blue",
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "purple",
              trim: "gold",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "purple",
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "purple",
              leather: "purple",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "gold",
              metal: "black",
              wood: "gold",
              leather: "black",
            },
          },
          {
            slot: "HAND_EFFECT",
            profile: "single-hand-flames",
            color: "purple",
            materialColors: {
              gem: "purple",
              secondary: "blue",
            },
            mirror: true,
          },
        ],
      },
    },
    {
      appearance: radiantOutfit(true),
      files: [
        "https://uploadthing.b-cdn.net/f/_4klyO6uSAhyewLQ-6qYu.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-WATKlqdJAijW0gyXlgyqP.png",
      ],
    },
    {
      appearance: radiantOutfit(false),
      files: [
        "https://uploadthing.b-cdn.net/f/WcRihRlPNO7qFWEsAbpUr.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-vnf2i5Gwoqzk_HCO6f_3w.png",
      ],
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/4c0hmOGMzteoNyfD8d6hw.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-tfTlwP-UZwRrJp4MCDl1o.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-wavy",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "red",
              trim: "gold",
              leather: "gold",
            },
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "gold",
            materialColors: {
              metal: "gold",
              secondary: "black",
            },
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "gold",
            },
          },
          {
            slot: "HEAD",
            profile: "radiant-wheel",
            color: "gold",
            materialColors: {
              metal: "gold",
              secondary: "gold",
            },
          },
          {
            slot: "PLATE",
            profile: "close-segmented-armour",
            color: "gold",
            materialColors: {
              metal: "gold",
              cloth: "black",
              secondary: "red",
              trim: "gold",
              leather: "gold",
            },
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "gold",
              leather: "red",
            },
          },
          {
            slot: "HAND_2",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "gold",
              leather: "red",
            },
            mirror: true,
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/55Uzobts_jcI-H_opXvbX.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-VY33_-DAeQhIm9c6plf0e.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-wavy",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "green",
            materialColors: {
              cloth: "green",
              secondary: "red",
              trim: "gold",
              leather: "gold",
            },
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "gold",
            materialColors: {
              metal: "gold",
              secondary: "black",
            },
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "green",
            materialColors: {
              cloth: "green",
              trim: "gold",
            },
          },
          {
            slot: "HEAD",
            profile: "radiant-wheel",
            color: "gold",
            materialColors: {
              metal: "gold",
              secondary: "green",
            },
          },
          {
            slot: "PLATE",
            profile: "close-segmented-armour",
            color: "gold",
            materialColors: {
              metal: "gold",
              cloth: "black",
              secondary: "red",
              trim: "gold",
              leather: "gold",
            },
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "gold",
              leather: "red",
            },
          },
          {
            slot: "HAND_2",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "gold",
              leather: "red",
            },
            mirror: true,
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/jIa64rjYC2Xq5IyF1pbnD.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-xanE-mU4ccOr2EJoykM7X.png",
      ],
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
            profile: "hair-windswept",
            color: "white",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "close-segmented-armour",
            color: "gold",
            materialColors: {
              metal: "gold",
              cloth: "red",
              secondary: "red",
              leather: "brown",
              trim: "gold",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "gold",
            },
          },
          {
            slot: "LEGS",
            profile: "legarmour",
            color: "gold",
            materialColors: {
              metal: "gold",
              cloth: "red",
            },
          },
          {
            slot: "HEAD",
            profile: "radiant-wheel",
            color: "gold",
            materialColors: {
              metal: "gold",
              secondary: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "great-katana",
            color: "red",
            materialColors: {
              metal: "red",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "HAND_2",
            profile: "great-katana",
            color: "red",
            materialColors: {
              metal: "red",
              trim: "gold",
              leather: "black",
            },
            mirror: true,
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "gold",
            materialColors: {
              metal: "gold",
              cloth: "red",
              secondary: "red",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "gold",
            },
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-OcS9D9dku4tM7s_JvbgLH-main-5d32c223c13e.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-OcS9D9dku4tM7s_JvbgLH-thumbnail-28174a1ef956.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-wavy",
            color: "blue",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "blue",
              trim: "blue",
              leather: "blue",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
              trim: "white",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "blue",
            materialColors: {
              metal: "blue",
              trim: "silver",
              leather: "blue",
            },
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-71AN-IjKcA8FrjirWLyDY-main-e04323156f1a.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-71AN-IjKcA8FrjirWLyDY-thumbnail-d489f42a7ebf.png",
      ],
      appearance: {
        version: 1,
        body: "female",
        layers: [
          { slot: "body", profile: "body", color: "ivory" },
          { slot: "head", profile: "head-soft", color: "ivory", eyes: "blue" },
          { slot: "hair", profile: "hair-windswept", color: "blue" },
          { slot: "legs", profile: "pants", color: "blue" },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "blue",
            materialColors: { cloth: "blue", leather: "blue" },
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "blue",
            materialColors: {
              cloth: "blue",
              trim: "white",
              secondary: "white",
              leather: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "jewel-staff",
            color: "blue",
            materialColors: {
              wood: "white",
              metal: "silver",
              gem: "blue",
              cloth: "blue",
            },
          },
        ],
      },
    },
    {
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzZW0hQKOEvfCFMTLrpcik3uOxoG8maVq2nJR6",
        "https://uploadthing.b-cdn.net/f/thumbnail-ubqiIwpB1EY4lKpxEFN7x.png",
      ],
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "olive",
          },
          {
            slot: "head",
            profile: "head-round",
            color: "olive",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-low-spikes",
            color: "orange",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "close-segmented-armour",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "green",
              secondary: "brown",
              leather: "brown",
              trim: "gold",
            },
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "green",
              secondary: "brown",
            },
          },
          {
            slot: "BELT",
            profile: "field-sash-pouch",
            color: "brown",
            materialColors: {
              cloth: "green",
              leather: "brown",
              metal: "gold",
            },
          },
          {
            slot: "BACK",
            profile: "backwear-3c5d72d415",
            color: "brown",
            materialColors: {
              cloth: "brown",
              leather: "brown",
              metal: "gray",
            },
          },
          {
            slot: "HAND_1",
            profile: "studded-war-club",
            color: "brown",
            materialColors: {
              metal: "gray",
              leather: "brown",
              secondary: "brown",
            },
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-yC4rDzEA9msp9oFIB_a1o-main-febf0a9a3a7c.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-yC4rDzEA9msp9oFIB_a1o-thumbnail-ba7a5a9a7e58.png",
      ],
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "olive",
          },
          {
            slot: "head",
            profile: "head-hard",
            color: "olive",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "white",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "ragged-wrap-tunic",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "HEAD",
            profile: "conical-travel-hat",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "black",
            },
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "blue",
            materialColors: {
              metal: "blue",
              trim: "silver",
              leather: "black",
            },
          },
          {
            slot: "HAND_2",
            profile: "dagger",
            color: "blue",
            materialColors: {
              metal: "blue",
              trim: "silver",
              leather: "black",
            },
            mirror: true,
          },
        ],
      },
    },
    {
      files: [
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzRZC2is6fGad1r48wgOYWk9q5HtJ2QcBoAKzT",
        "https://uploadthing.b-cdn.net/f/thumbnail-5F1uYKSP1FWDxa6xKKKuq.png",
      ],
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
            profile: "head-soft",
            color: "light",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-windswept",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-coat",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "BELT",
            profile: "field-sash-pouch",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              metal: "gold",
            },
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "black",
            materialColors: {
              metal: "black",
              trim: "gold",
            },
          },
          {
            slot: "HAND_2",
            profile: "ceremonial-lantern",
            color: "gold",
            materialColors: {
              metal: "gold",
              trim: "gold",
              gem: "orange",
            },
            mirror: true,
          },
          {
            slot: "NECK",
            profile: "low-neck-wrap",
            color: "black",
          },
          {
            slot: "PLATE",
            profile: "close-segmented-armour",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "black",
              secondary: "black",
              trim: "gold",
            },
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/VWDTyr2-CPT8Qj3JvPsEK.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-JWQI2T3ECK_CK-vKfLPQP.png",
      ],
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "olive",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "olive",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-ponytail",
            color: "brown",
          },
          {
            slot: "legs",
            profile: "field-wrap-trousers",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "white",
              leather: "brown",
            },
          },
          {
            slot: "feet",
            profile: "open-toe-training-sandals",
            color: "brown",
            materialColors: {
              cloth: "white",
              leather: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "brawler-wrap-tunic",
            color: "green",
            materialColors: {
              cloth: "green",
              secondary: "green",
              trim: "white",
              leather: "brown",
            },
          },
          {
            slot: "bandana",
            profile: "headband-tied",
            color: "green",
            materialColors: {
              cloth: "green",
              metal: "green",
            },
          },
          {
            slot: "HAND",
            profile: "cloth-wrist-wraps",
            color: "white",
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "green",
              trim: "white",
              leather: "brown",
            },
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/ZXzddTNaazLCHlF-rWA4W.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-uL9CA_iV5VCzOa6OuhaPE.png",
      ],
      appearance: {
        version: 1,
        body: "female",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-long",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "purple",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "purple",
            materialColors: {
              leather: "purple",
              cloth: "purple",
              trim: "gold",
            },
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "white",
              trim: "gold",
              leather: "purple",
            },
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "gold",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "purple",
            materialColors: {
              cloth: "purple",
              trim: "gold",
            },
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/U1Ze6r_gjzHX-IzfBT3iN.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-IkNapnL9r0v5cxqyepfbs.png",
      ],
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
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-ponytail",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "red",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
              trim: "red",
            },
          },
          {
            slot: "CHEST",
            profile: "close-segmented-armour",
            color: "black",
            materialColors: {
              metal: "black",
              cloth: "red",
              secondary: "red",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "red",
            materialColors: {
              metal: "black",
              cloth: "red",
              trim: "red",
            },
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "red",
            materialColors: {
              metal: "black",
              cloth: "red",
              trim: "red",
              leather: "black",
            },
          },
          {
            slot: "LEGS",
            profile: "legarmour",
            color: "red",
            materialColors: {
              metal: "black",
              cloth: "red",
              trim: "red",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
              trim: "black",
              leather: "black",
            },
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "red",
            },
          },
          {
            slot: "HAND_1",
            profile: "katana",
            color: "silver",
            materialColors: {
              metal: "silver",
              trim: "gold",
              leather: "red",
            },
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/e6cp8VwGvXDXkMTzOQSJ8.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-xAqRJj854Ef73NTt6jIs2.png",
      ],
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
            profile: "head-soft",
            color: "light",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-topknot",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
            materialColors: {
              cloth: "blue",
              leather: "black",
              trim: "gold",
            },
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "white",
              trim: "gold",
              leather: "blue",
            },
          },
          {
            slot: "BACK",
            profile: "plain-travel-cloak",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "gold",
            },
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "blue",
              trim: "gold",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "purple",
              trim: "gold",
            },
          },
        ],
      },
    },
    {
      files: ["https://uploadthing.b-cdn.net/f/OkZNMz2Mhc63nkBVZ3Lk9.webp"],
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
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "ragged-wrap-tunic",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "black",
              trim: "black",
              leather: "brown",
            },
          },
          {
            slot: "BACK",
            profile: "ragged-serpent-cloak",
            color: "black",
            materialColors: {
              cloth: "black",
              trim: "brown",
            },
          },
          {
            slot: "NECKLACE",
            profile: "low-neck-wrap",
            color: "black",
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "brown",
            },
          },
          {
            slot: "HAND_2",
            profile: "seal-card-fan",
            color: "white",
            materialColors: {
              cloth: "white",
              trim: "red",
              leather: "brown",
            },
            mirror: true,
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-BUxrRsXKaEEPV01CUKbl6-main-2cfc68fccf4b.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-BUxrRsXKaEEPV01CUKbl6-thumbnail-7361fd6a3c91.png",
      ],
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "ivory",
          },
          {
            slot: "head",
            profile: "head-soft",
            color: "ivory",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "white",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "purple",
            materialColors: {
              cloth: "purple",
              secondary: "black",
              trim: "gold",
              leather: "black",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "brown",
            materialColors: {
              leather: "brown",
              cloth: "purple",
              trim: "gold",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "purple",
            materialColors: {
              leather: "purple",
              cloth: "purple",
            },
          },
          {
            slot: "CHEST",
            profile: "court-coat",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "purple",
              trim: "gold",
              metal: "gold",
              leather: "purple",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "white",
            materialColors: {
              cloth: "white",
            },
          },
          {
            slot: "HEAD",
            profile: "jester-cap",
            color: "red",
            materialColors: {
              cloth: "red",
              secondary: "purple",
              trim: "gold",
              metal: "gold",
            },
          },
          {
            slot: "HAND_EFFECT",
            profile: "single-hand-flames",
            color: "purple",
            materialColors: {
              gem: "purple",
              secondary: "gold",
            },
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/lvsFXzN7xb2ULPGcGjFdK.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-jldcIiBKBLJgdfxLmbSvm.png",
      ],
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "blue",
          },
          {
            slot: "head",
            profile: "crystal-visage",
            color: "blue",
            materialColors: {
              gem: "crystal-blue",
              secondary: "crystal-pale",
              metal: "black",
            },
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "scaled-serpent-cuirass",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "silver",
              metal: "black",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              trim: "silver",
            },
          },
          {
            slot: "HAND_1",
            profile: "dagger",
            color: "silver",
            materialColors: {
              metal: "silver",
              leather: "black",
              trim: "silver",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
            },
          },
          {
            slot: "ARMOR",
            profile: "crystal-guardian-armor",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "silver",
              trim: "silver",
              gem: "crystal-blue",
              secondary: "crystal-pale",
              leather: "black",
            },
          },
        ],
      },
    },
    {
      files: ["https://uploadthing.b-cdn.net/f/FQz_E6Th6IhXnQWWHmJyT.webp"],
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "blue",
          },
          {
            slot: "head",
            profile: "crystal-visage",
            color: "blue",
            materialColors: {
              gem: "crystal-blue",
              secondary: "crystal-pale",
              metal: "black",
            },
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "blue",
              trim: "gold",
              metal: "white",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "white",
              trim: "gold",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "blue",
            },
          },
          {
            slot: "ARMOR",
            profile: "crystal-guardian-armor",
            color: "white",
            materialColors: {
              cloth: "white",
              metal: "gold",
              trim: "gold",
              gem: "crystal-blue",
              secondary: "crystal-pale",
              leather: "black",
            },
          },
        ],
      },
    },
    {
      files: ["https://uploadthing.b-cdn.net/f/gopYfpegWNAse4ykX4erP.webp"],
      appearance: {
        version: 1,
        body: "male",
        layers: [
          {
            slot: "body",
            profile: "body",
            color: "blue",
          },
          {
            slot: "head",
            profile: "crystal-visage",
            color: "blue",
            materialColors: {
              gem: "crystal-blue",
              secondary: "crystal-pale",
              metal: "black",
            },
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "black",
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
          },
          {
            slot: "CHEST",
            profile: "ceremonial-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "blue",
              trim: "gold",
              metal: "black",
              leather: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "black",
              trim: "gold",
            },
          },
          {
            slot: "HEAD",
            profile: "hood",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "blue",
            },
          },
          {
            slot: "ARMOR",
            profile: "crystal-guardian-armor",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "gold",
              trim: "gold",
              gem: "crystal-blue",
              secondary: "crystal-pale",
              leather: "black",
            },
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/content-u11nCsXy5LRVZE9WPBdDf-0.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-ppJ6LtG0E2yfSDNIy1YjC.png",
      ],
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
            profile: "head-soft",
            color: "light",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "brown",
          },
          {
            slot: "legs",
            profile: "loose-training-trousers",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              trim: "gray",
              leather: "brown",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "brown",
            materialColors: {
              leather: "brown",
              cloth: "gray",
              trim: "gray",
            },
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-coat",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "black",
              trim: "gray",
              gem: "blue",
            },
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
            },
          },
          {
            slot: "SHOULDERS",
            profile: "field-shoulder-guards",
            color: "brown",
            materialColors: {
              metal: "brown",
              leather: "brown",
              cloth: "black",
              trim: "gray",
            },
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "brown",
            materialColors: {
              metal: "brown",
              leather: "brown",
              cloth: "black",
              trim: "gray",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "brown",
            materialColors: {
              leather: "brown",
              cloth: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "brown",
            materialColors: {
              cloth: "brown",
              secondary: "brown",
              leather: "brown",
              trim: "gray",
            },
          },
          {
            slot: "BACK",
            profile: "archer-quiver",
            color: "brown",
            materialColors: {
              leather: "brown",
              wood: "brown",
              cloth: "white",
              trim: "gray",
            },
          },
          {
            slot: "HAND_1",
            profile: "field-archer-bow",
            color: "brown",
            materialColors: {
              wood: "brown",
              metal: "gray",
              cloth: "white",
            },
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-zkAM4ErznMkOE3ennaAX5-main-0fa7a327368e.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-zkAM4ErznMkOE3ennaAX5-thumbnail-ea816d884e2e.png",
      ],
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
            profile: "head-soft",
            color: "light",
            eyes: "brown",
          },
          {
            slot: "hair",
            profile: "hair-messy",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "gray",
            materialColors: {
              cloth: "gray",
              secondary: "black",
              trim: "gray",
              leather: "brown",
            },
          },
          {
            slot: "feet",
            profile: "boots",
            color: "brown",
            materialColors: {
              leather: "brown",
              cloth: "black",
              trim: "gray",
            },
          },
          {
            slot: "CHEST",
            profile: "ragged-wrap-tunic",
            color: "weathered-gray",
            materialColors: {
              cloth: "weathered-gray",
              secondary: "black",
              trim: "gray",
              leather: "brown",
            },
          },
          {
            slot: "NECK",
            profile: "neck-wrap",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
              leather: "black",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "black",
            materialColors: {
              leather: "black",
              cloth: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "brown",
            materialColors: {
              cloth: "gray",
              secondary: "gray",
              leather: "brown",
              trim: "gray",
            },
          },
          {
            slot: "BACK",
            profile: "archer-quiver",
            color: "brown",
            materialColors: {
              leather: "brown",
              wood: "brown",
              cloth: "white",
              trim: "gray",
            },
          },
          {
            slot: "HAND_1",
            profile: "field-archer-bow",
            color: "brown",
            materialColors: {
              wood: "brown",
              metal: "gray",
              cloth: "white",
            },
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/lzAi8J-6y6bxAPPyL3POX.webp",
        "https://uploadthing.b-cdn.net/f/thumbnail-kGjeBY9I9c1Ucgj-Dr87M.png",
      ],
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
            slot: "hair",
            profile: "hair-short",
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
              leather: "black",
              metal: "silver",
              trim: "brown",
              cloth: "black",
            },
          },
          {
            slot: "CHEST",
            profile: "leather-work-apron",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
              leather: "brown",
              trim: "silver",
              gem: "brown",
            },
          },
          {
            slot: "HEAD",
            profile: "headband-tied",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "silver",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "black",
            materialColors: {
              cloth: "black",
              secondary: "black",
            },
          },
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
            materialColors: {
              leather: "black",
              metal: "silver",
              cloth: "black",
            },
          },
          {
            slot: "BELT",
            profile: "sash",
            color: "brown",
            materialColors: {
              cloth: "brown",
              leather: "brown",
              trim: "silver",
            },
          },
          {
            slot: "BACK",
            profile: "industrial-tank-pack",
            color: "brown",
            materialColors: {
              leather: "brown",
              metal: "silver",
              gem: "blue",
              trim: "brown",
            },
          },
          {
            slot: "HAND_1",
            profile: "caged-crystal-staff",
            color: "brown",
            materialColors: {
              wood: "brown",
              metal: "silver",
              gem: "blue",
              trim: "brown",
            },
          },
          {
            slot: "HAND_2",
            profile: "foundry-crucible",
            color: "brown",
            materialColors: {
              wood: "brown",
              metal: "silver",
              gem: "blue",
              trim: "brown",
            },
            mirror: true,
          },
        ],
      },
    },
    {
      files: [
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-main-e5ee91c495de.webp",
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-thumbnail-cf69cebe4abd.png",
      ],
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
            slot: "hair",
            profile: "hair-short",
            color: "black",
          },
          {
            slot: "legs",
            profile: "loose-field-trousers",
            color: "black",
          },
          {
            slot: "feet",
            profile: "boots",
            color: "brown",
            materialColors: {
              leather: "brown",
              cloth: "black",
              trim: "brown",
            },
          },
          {
            slot: "CHEST",
            profile: "long-sleeved-field-coat",
            color: "blue",
            materialColors: {
              cloth: "blue",
              secondary: "brown",
              trim: "brown",
              gem: "blue",
            },
          },
          {
            slot: "HEAD",
            profile: "headband-tied",
            color: "black",
            materialColors: {
              cloth: "black",
              metal: "silver",
            },
          },
          {
            slot: "FACE",
            profile: "mask",
            color: "black",
            materialColors: {
              cloth: "black",
            },
          },
          {
            slot: "SCARF",
            profile: "long-field-scarf",
            color: "white",
            materialColors: {
              cloth: "white",
              secondary: "white",
            },
          },
          {
            slot: "ARMS",
            profile: "armarmour",
            color: "brown",
            materialColors: {
              metal: "brown",
              leather: "brown",
              cloth: "black",
              trim: "brown",
            },
          },
          {
            slot: "HAND",
            profile: "fingerless-gloves",
            color: "brown",
            materialColors: {
              leather: "brown",
              cloth: "black",
            },
          },
          {
            slot: "SASH",
            profile: "ragged-guard-sash",
            color: "brown",
            materialColors: {
              cloth: "white",
              secondary: "white",
              trim: "brown",
              leather: "brown",
            },
          },
          {
            slot: "BACK",
            profile: "industrial-tank-pack",
            color: "brown",
            materialColors: {
              leather: "brown",
              metal: "silver",
              gem: "blue",
              trim: "brown",
            },
          },
          {
            slot: "HAND_1",
            profile: "inspection-canister",
            color: "brown",
            materialColors: {
              wood: "brown",
              metal: "silver",
              gem: "blue",
              trim: "brown",
            },
          },
          {
            slot: "HAND_2",
            profile: "ampoule-toolcase",
            color: "brown",
            materialColors: {
              wood: "brown",
              metal: "gray",
              gem: "blue",
              trim: "black",
            },
            mirror: true,
          },
        ],
      },
    },
  ];

/** Keep field clothing, wraps and held equipment independently selectable on authored NPCs. */
function fieldNinjaAppearance({
  top = "slate",
  wristWraps = "white",
  shinWraps = "white",
  scarf,
  knife = false,
  sheath = false,
}: {
  top?: string;
  wristWraps?: string;
  shinWraps?: string;
  scarf?: string;
  knife?: boolean;
  sheath?: boolean;
} = {}): SpriteAppearance {
  return {
    version: 1,
    body: "male",
    layers: [
      { slot: "body", profile: "body", color: "light" },
      { slot: "head", profile: "head-soft", color: "light", eyes: "black" },
      { slot: "hair", profile: "hair-low-spikes", color: "black" },
      {
        slot: "legs",
        profile: "field-wrap-trousers",
        color: "blue",
        materialColors: { cloth: "blue", secondary: "blue", trim: shinWraps },
      },
      {
        slot: "feet",
        profile: "open-toe-training-sandals",
        color: shinWraps,
        materialColors: { cloth: shinWraps, leather: "black" },
      },
      {
        slot: "CHEST",
        profile: "field-wrap-top",
        color: top,
        materialColors: {
          cloth: top,
          secondary: top,
          trim: top,
          leather: wristWraps,
          gem: "black",
        },
      },
      {
        slot: "BELT",
        profile: "field-sash-pouch",
        color: top,
        materialColors: {
          cloth: top,
          leather: "brown",
          secondary: "brown",
          metal: "gold",
          trim: "gray",
        },
      },
      {
        slot: "bandana",
        profile: "headband",
        color: "black",
        materialColors: { cloth: "black", secondary: "black" },
      },
      {
        slot: "HAND",
        profile: "fingerless-gloves",
        color: "black",
        materialColors: { leather: "black" },
      },
      ...(scarf ? [{ slot: "NECKLACE", profile: "scarf", color: scarf }] : []),
      ...(knife
        ? [
            {
              slot: "HAND_1",
              profile: "dagger",
              color: "gray",
              materialColors: { metal: "gray", trim: "black" },
            },
          ]
        : []),
      ...(sheath
        ? [
            {
              slot: "SHEATH",
              profile: "hip-sheathed-knife",
              color: "black",
              materialColors: {
                cloth: "black",
                leather: "black",
                metal: "gray",
                trim: "brown",
              },
            },
          ]
        : []),
    ],
  };
}
