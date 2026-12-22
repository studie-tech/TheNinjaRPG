import { expect, it } from "bun:test";
import { wornFittedAttachments } from "@/libs/rendering/world3d/fittedAttachment";
import {
  fitsBladePair,
  unarmedGuard,
  volleyStraps,
} from "@/libs/rendering/world3d/fittedCombatLoader";
import {
  fitsCombatOutfit,
  prepareCombatOutfit,
} from "@/libs/rendering/world3d/fittedGuard";
import {
  foxTailPants,
  foxTailShorts,
  foxTailSkirt,
  longFoxEars,
  shortFoxEars,
} from "@/libs/rendering/world3d/foxEquipment";
import type { SpriteAppearance } from "@/validators/characterSprites";

it("requires the mounted halo and mirrored spare for the cloaked knife guard", () => {
  const knife = { socket: "RightStow", profile: "dagger", color: "red" } as const;
  const spare = { ...knife, socket: "LeftStow" } as const;
  const wheel = {
    socket: "Spine2",
    profile: "radiant-wheel",
    color: "gold",
    secondary: "red",
  } as const;
  const look = {
    body: "female",
    hair: { profile: "hair-wavy", color: "black" },
    parts: [
      "loose-training-trousers",
      "boots",
      "celestial-wrap",
      "close-segmented-armour",
      "armarmour",
      "plain-travel-cloak",
    ],
    attachments: [knife, spare, wheel],
    dyes: {},
  } as const;
  expect(fitsCombatOutfit(look, "drawn")).toBe(true);
  for (const attachments of [
    [knife, wheel],
    [knife, spare],
    [knife, knife, wheel],
  ])
    expect(fitsCombatOutfit({ ...look, attachments }, "drawn")).toBe(false);
  expect(
    fitsCombatOutfit(
      { ...look, hair: { profile: "hair-long", color: "black" } },
      "drawn",
    ),
  ).toBe(false);
});

it("keeps a guard's throwing kit and hair in place before the first release", () => {
  const star = { socket: "Hips", profile: "shuriken", color: "black" } as const;
  const look = {
    body: "male",
    parts: ["shirt", "pants", "sandals"],
    hair: { profile: "hairstyle-9ccd189326", color: "black" },
    attachments: [star],
    dyes: {},
  } as const;
  const stowed = prepareCombatOutfit(look, "combat");
  expect(stowed).toEqual({ ...look, hairFit: "tucked", throwingGuard: true });
  expect(prepareCombatOutfit(look, "throw")).toEqual({ ...look, hairFit: "tucked" });
  expect(prepareCombatOutfit({ ...look, attachments: [] }, "combat")).toBeUndefined();
  expect(
    prepareCombatOutfit({ ...look, attachments: [star, star] }, "combat"),
  ).toBeUndefined();
  expect(prepareCombatOutfit(look, "drawn")).toBeUndefined();
});

it("moves a lone sheath away from the braid for a guard without projectiles", () => {
  const knife = { socket: "LeftStow", profile: "dagger", color: "red" } as const;
  const look = {
    body: "female",
    hair: { profile: "hair-braid", color: "black" },
    parts: ["shirt", "pants", "belt", "boots", "armarmour"],
    attachments: [knife],
    dyes: {},
  } as const;
  expect(prepareCombatOutfit(look, "combat")?.attachments).toEqual([
    { ...knife, socket: "RightStow" },
  ]);
  expect(look.attachments[0].socket).toBe("LeftStow");
  expect(prepareCombatOutfit(look, "drawn")).toBeUndefined();
});

it("keeps a single right katana on the short-haired shirt guard before the draw", () => {
  const katana = { socket: "RightStow", profile: "katana", color: "black" } as const;
  const look = {
    body: "female",
    hair: { profile: "hair-short", color: "black" },
    parts: ["shirt", "pants", "sandals"],
    attachments: [katana],
  } as const;
  expect(fitsCombatOutfit(look)).toBe(true);
  expect(fitsCombatOutfit(look, "drawn")).toBe(true);
  expect(fitsCombatOutfit(look, "throw")).toBe(false);
  expect(
    fitsCombatOutfit({ ...look, hair: { profile: "hair-long", color: "black" } }),
  ).toBe(false);
  expect(fitsCombatOutfit({ ...look, parts: [...look.parts, "armarmour"] })).toBe(
    false,
  );
  expect(
    fitsCombatOutfit({
      ...look,
      attachments: [katana, { ...katana, socket: "LeftStow" }],
    }),
  ).toBe(false);
});

it("requires the cowl, arm plates and ground effect with the drawn katana", () => {
  const suit = {
    body: "male",
    hair: null,
    parts: ["pants", "sash", "boots", "tunic-26461ceca3", "flare-pauldrons", "gloves"],
    attachments: [
      { socket: "Head", profile: "ember-cowl", color: "black", secondary: "red" },
      { socket: "Ground", profile: "flame-aura", color: "red", secondary: "yellow" },
      {
        socket: "RightStow",
        profile: "katana",
        color: "silver",
        secondary: "gold",
        grip: "black",
      },
    ],
  } as const;
  expect(fitsCombatOutfit(suit, "drawn")).toBe(true);
  expect(fitsCombatOutfit(suit, "combat")).toBe(false);
  expect(fitsCombatOutfit({ ...suit, body: "female" }, "drawn")).toBe(false);
  expect(
    fitsCombatOutfit(
      { ...suit, parts: suit.parts.filter((p) => p !== "flare-pauldrons") },
      "drawn",
    ),
  ).toBe(false);
  for (const drop of suit.attachments)
    expect(
      fitsCombatOutfit(
        { ...suit, attachments: suit.attachments.filter((p) => p !== drop) },
        "drawn",
      ),
    ).toBe(false);
});

it("keeps a cleaver on its rear strap and the other in the main hand", () => {
  const grip = {
    socket: "RightStow",
    profile: "ice-cleaver",
    color: "ice",
    secondary: "frost",
    grip: "black",
  } as const;
  const suit = {
    body: "male",
    hair: { profile: "hair-high-tail", color: "black" },
    parts: [
      "watch-greaves",
      "shoes-9c8907d1e0",
      "sleeved-segmented-cuirass",
      "draped-field-tabard",
      "watch-bracers",
      "watch-pauldrons",
      "low-neck-wrap",
      "gloves",
    ],
    attachments: [
      grip,
      { ...grip, socket: "LeftStow" },
      { socket: "Head", profile: "mask", color: "black" },
      {
        socket: "Spine2",
        profile: "frayed-shoulder-mantle",
        color: "black",
        secondary: "gray",
      },
    ],
  } as const;
  expect(fitsCombatOutfit(suit, "drawn")).toBe(true);
  for (const drop of suit.attachments)
    expect(
      fitsCombatOutfit(
        { ...suit, attachments: suit.attachments.filter((piece) => piece !== drop) },
        "drawn",
      ),
    ).toBe(false);
  expect(
    fitsCombatOutfit({ ...suit, attachments: [...suit.attachments, grip] }, "drawn"),
  ).toBe(false);
  expect(fitsCombatOutfit({ ...suit, hair: null }, "drawn")).toBe(false);
});

it("checks the ice blade against its full cloak, scarf and headgear", () => {
  const grip = {
    socket: "RightStow",
    profile: "ice-katana",
    color: "ice",
    secondary: "frost",
    grip: "black",
  } as const;
  const suit = {
    body: "male",
    hair: { profile: "hair-high-tail", color: "black" },
    parts: [
      "field-wrap-trousers",
      "glacier-boots",
      "sleeved-segmented-cuirass",
      "glacier-bracers",
      "left-lapped-pauldron",
      "ragged-serpent-cloak",
    ],
    attachments: [
      grip,
      { socket: "Head", profile: "ice-mask", color: "ice", secondary: "frost" },
      {
        socket: "Spine2",
        profile: "long-field-scarf",
        color: "black",
        secondary: "gray",
      },
    ],
  } as const;
  expect(fitsCombatOutfit(suit, "drawn")).toBe(true);
  for (const drop of suit.attachments)
    expect(
      fitsCombatOutfit(
        { ...suit, attachments: suit.attachments.filter((piece) => piece !== drop) },
        "drawn",
      ),
    ).toBe(false);
  expect(
    fitsCombatOutfit(
      {
        ...suit,
        attachments: suit.attachments.map((item) =>
          item === grip ? { ...grip, profile: "katana" } : item,
        ),
      },
      "drawn",
    ),
  ).toBe(false);
  expect(
    fitsCombatOutfit(
      { ...suit, parts: suit.parts.filter((p) => p !== "ragged-serpent-cloak") },
      "drawn",
    ),
  ).toBe(false);
});

it("requires a complete watch kit and one right-hand spear through the fall", () => {
  const look = {
    body: "male",
    hair: null,
    parts: [
      "watch-greaves",
      "shoes-9c8907d1e0",
      "sleeved-segmented-cuirass",
      "draped-field-tabard",
      "watch-bracers",
      "watch-pauldrons",
      "low-neck-wrap",
      "gloves",
    ],
    attachments: [
      { socket: "Head", profile: "watch-hood", color: "blue", secondary: "gold" },
      {
        socket: "Spine2",
        profile: "long-field-scarf",
        color: "blue",
        secondary: "black",
      },
      {
        socket: "RightStow",
        profile: "streamered-leaf-spear",
        color: "silver",
        secondary: "gold",
        grip: "brown",
      },
    ],
  } as const;
  expect(fitsCombatOutfit(look, "drawn")).toBe(true);
  expect(fitsCombatOutfit(look, "combat")).toBe(false);
  expect(fitsCombatOutfit({ ...look, parts: look.parts.slice(0, -1) }, "drawn")).toBe(
    false,
  );
  expect(
    fitsCombatOutfit({ ...look, attachments: look.attachments.slice(1) }, "drawn"),
  ).toBe(false);
  expect(
    fitsCombatOutfit(
      { ...look, attachments: [...look.attachments, look.attachments[2]] },
      "drawn",
    ),
  ).toBe(false);
});

it("retains the stowed shoal kit through a jab and a fall", () => {
  const look = {
    body: "male",
    hair: null,
    parts: [
      "pants",
      "boots",
      "tidebound-travel-coat",
      "watch-bracers",
      "watch-pauldrons",
      "low-neck-wrap",
      "bound-shin-guards",
      "gloves",
    ],
    attachments: [
      { socket: "Head", profile: "shoal-cowl", color: "blue", secondary: "gold" },
      {
        socket: "RightStow",
        profile: "oathkeeper-lantern-kit",
        color: "blue",
        secondary: "gold",
        grip: "brown",
      },
    ],
  } as const;
  expect(fitsCombatOutfit(look)).toBe(true);
  expect(fitsCombatOutfit(look, "drawn")).toBe(false);
  expect(fitsCombatOutfit(look, "throw")).toBe(false);
  expect(fitsCombatOutfit({ ...look, parts: look.parts.slice(0, -1) })).toBe(false);
  expect(fitsCombatOutfit({ ...look, attachments: look.attachments.slice(0, 1) })).toBe(
    false,
  );
  expect(fitsCombatOutfit({ ...look, attachments: look.attachments.slice(1) })).toBe(
    false,
  );
  expect(
    fitsCombatOutfit({
      ...look,
      attachments: [...look.attachments, look.attachments[1]],
    }),
  ).toBe(false);
});

it("keeps the mounted head and robe together through unarmed falls", () => {
  for (const look of [
    {
      body: "male",
      hair: null,
      parts: ["sash", "boots", "wind-robe", "wind-mantle", "gloves"],
      attachments: [
        {
          socket: "Head",
          profile: "headwear-1937fffde3",
          color: "green",
          secondary: "black",
        },
        { socket: "Head", profile: "mask", color: "black" },
      ],
    },
    {
      body: "male",
      hair: { profile: "hair-ponytail", color: "black" },
      parts: ["pants", "sash", "boots", "tunic-26461ceca3", "lacquer-pauldrons"],
      attachments: [
        { socket: "Head", profile: "mask", color: "black" },
        { socket: "Head", profile: "headband", color: "black", secondary: "silver" },
      ],
    },
  ] as const) {
    expect(fitsCombatOutfit(look)).toBe(true);
    expect(fitsCombatOutfit({ ...look, attachments: look.attachments.slice(1) })).toBe(
      false,
    );
    expect(fitsCombatOutfit({ ...look, parts: [...look.parts, "scarf"] })).toBe(false);
    expect(fitsCombatOutfit(look, "drawn")).toBe(false);
    expect(fitsCombatOutfit(look, "throw")).toBe(false);
  }
});

it("requires the complete pack and both instruments on their own straps", () => {
  const look = {
    body: "male",
    hair: { profile: "hair-short", color: "black" },
    parts: [
      "loose-field-trousers",
      "boots",
      "long-sleeved-field-coat",
      "armarmour",
      "ragged-guard-sash",
      "fingerless-gloves",
    ],
    attachments: [
      { socket: "Head", profile: "mask", color: "black" },
      { socket: "Head", profile: "headband-tied", color: "black", secondary: "black" },
      {
        socket: "Spine2",
        profile: "long-field-scarf",
        color: "white",
        secondary: "gold",
      },
      {
        socket: "Spine2",
        profile: "industrial-tank-pack",
        color: "brown",
        secondary: "silver",
        grip: "blue",
        trim: "brown",
      },
      {
        socket: "RightStow",
        profile: "inspection-canister",
        color: "silver",
        secondary: "brown",
        grip: "blue",
        trim: "brown",
      },
      {
        socket: "LeftStow",
        profile: "ampoule-toolcase",
        color: "gray",
        secondary: "black",
        grip: "blue",
        trim: "brown",
      },
      { socket: "Spine2", profile: "prism-gauge", color: "gray", secondary: "gray" },
    ],
  } as const;
  expect(fitsCombatOutfit(look)).toBe(true);
  for (const item of look.attachments)
    expect(
      fitsCombatOutfit({
        ...look,
        attachments: look.attachments.filter((other) => other !== item),
      }),
    ).toBe(false);
  expect(fitsCombatOutfit(look, "drawn")).toBe(false);
});

it("requires the measured armour, headgear and back frame before a punch", () => {
  for (const look of [
    {
      body: "male",
      hair: null,
      parts: ["panelled-field-trousers", "footarmour", "plate", "gloves"],
      attachments: [
        { socket: "Head", profile: "relay-helm", color: "gray", secondary: "black" },
        {
          socket: "Spine2",
          profile: "long-field-scarf",
          color: "gray",
          secondary: "black",
        },
      ],
    },
    {
      body: "male",
      hair: null,
      parts: [
        "loose-training-trousers",
        "open-toe-training-sandals",
        "field-wrap-top",
        "field-sash-pouch",
      ],
      attachments: [
        {
          socket: "Head",
          profile: "conical-travel-hat",
          color: "gray",
          secondary: "black",
        },
        { socket: "Spine2", profile: "reed-basket", color: "gray", secondary: "black" },
      ],
    },
    {
      body: "male",
      parts: ["pants", "boots", "court-tailcoat", "neck-wrap", "gloves"],
      attachments: [
        {
          socket: "Head",
          profile: "skeletal-visage",
          color: "gray",
          secondary: "black",
        },
        {
          socket: "Spine2",
          profile: "gallery-frame",
          color: "gray",
          secondary: "black",
        },
      ],
      hair: { profile: "hair-windswept-skull", color: "black" },
    },
    {
      body: "female",
      parts: [
        "loose-field-trousers",
        "boots",
        "long-sleeved-field-wrap",
        "field-sash-pouch",
      ],
      attachments: [
        { socket: "Head", profile: "kerchief", color: "gray", secondary: "black" },
        {
          socket: "Spine2",
          profile: "salvage-reel",
          color: "gray",
          secondary: "black",
        },
      ],
      hair: { profile: "hair-low-knot", color: "black" },
    },
    {
      body: "female",
      parts: [
        "panelled-field-trousers",
        "boots",
        "sleeved-segmented-cuirass",
        "armarmour",
        "field-shoulder-guards",
        "gloves",
      ],
      attachments: [
        { socket: "Head", profile: "mask", color: "gray", secondary: "black" },
      ],
      hair: { profile: "hair-long", color: "black" },
    },
  ] as const) {
    expect(fitsCombatOutfit(look)).toBe(true);
    expect(fitsCombatOutfit(look, "drawn")).toBe(false);
    expect(fitsCombatOutfit({ ...look, parts: look.parts.slice(0, -1) })).toBe(false);
    for (const item of look.attachments)
      expect(
        fitsCombatOutfit({
          ...look,
          attachments: look.attachments.filter((other) => other !== item),
        }),
      ).toBe(false);
  }
});

it("pairs the flared sleeves with the correct head and back ornaments", () => {
  for (const look of [
    {
      body: "female",
      parts: ["pants", "tabi", "sash", "open-travel-kimono"],
      attachments: [],
      hair: { profile: "peach-spirit", color: "black" },
    },
    {
      body: "female",
      parts: ["pants", "boots", "celestial-wrap"],
      attachments: [
        {
          socket: "Head",
          profile: "echo-fan",
          color: "gray",
          secondary: "black",
          grip: "brown",
        },
      ],
      hair: { profile: "hair-flowing", color: "black" },
    },
    {
      body: "female",
      parts: ["pants", "sash", "boots", "celestial-wrap"],
      attachments: [
        {
          socket: "Head",
          profile: "echo-fan",
          color: "gray",
          secondary: "black",
          grip: "brown",
        },
      ],
      hair: { profile: "hair-flowing", color: "black" },
    },
    {
      body: "female",
      parts: ["loose-field-trousers", "boots", "celestial-wrap", "gloves"],
      attachments: [],
      hair: { profile: "hairstyle-0f0698794a", color: "black" },
    },
    {
      body: "female",
      parts: ["loose-training-trousers", "boots", "celestial-wrap"],
      attachments: [
        {
          socket: "Spine2",
          profile: "radiant-wheel",
          color: "gray",
          secondary: "black",
        },
        {
          socket: "LeftStow",
          profile: "ceremonial-lantern",
          color: "gray",
          secondary: "black",
          grip: "brown",
        },
      ],
      hair: { profile: "hair-wavy", color: "black" },
    },
  ] as const) {
    expect(fitsCombatOutfit(look)).toBe(true);
    expect(fitsCombatOutfit(look, "drawn")).toBe(false);
    expect(fitsCombatOutfit({ ...look, parts: look.parts.slice(0, -1) })).toBe(false);
    expect(fitsCombatOutfit({ ...look, hair: null })).toBe(false);
    for (const item of look.attachments)
      expect(
        fitsCombatOutfit({
          ...look,
          attachments: look.attachments.filter((other) => other !== item),
        }),
      ).toBe(false);
  }
});

it("matches both the face and the ordered garment set of the masked guards", () => {
  for (const look of [
    {
      body: "male",
      parts: [
        "field-wrap-trousers",
        "open-toe-training-sandals",
        "open-travel-kimono",
        "low-neck-wrap",
        "field-sash-pouch",
        "plain-travel-cloak",
      ],
      attachments: [
        { socket: "Head", profile: "thatch-hat", color: "gray", secondary: "black" },
      ],
    },
    {
      body: "male",
      parts: ["pants", "boots", "open-travel-kimono", "neck-wrap"],
      attachments: [
        {
          socket: "Head",
          profile: "smooth-face-mask",
          color: "gray",
          secondary: "black",
        },
      ],
      hair: { profile: "hair-parted", color: "black" },
    },
    {
      body: "female",
      parts: [
        "pants",
        "belt",
        "boots",
        "long-sleeved-field-coat",
        "neck-wrap",
        "ranger-fringe",
        "fingerless-gloves",
      ],
      attachments: [
        { socket: "Head", profile: "field-cowl", color: "gray", secondary: "black" },
      ],
    },
    {
      body: "female",
      parts: [
        "loose-training-trousers",
        "boots",
        "ceremonial-wrap",
        "cloak",
        "gloves-5a49182cce",
      ],
      attachments: [
        {
          socket: "Head",
          profile: "smooth-face-mask",
          color: "gray",
          secondary: "black",
        },
        {
          socket: "Head",
          profile: "headwear-1a68ad54cb",
          color: "gray",
          secondary: "black",
        },
      ],
      hair: { profile: "hair-low-knot", color: "black" },
    },
    {
      body: "male",
      parts: [
        "loose-training-trousers",
        "boots",
        "celestial-wrap",
        "crystal-guardian-armor",
        "ragged-guard-sash",
        "fingerless-gloves",
      ],
      attachments: [
        {
          socket: "Head",
          profile: "crystal-visage",
          color: "gray",
          secondary: "black",
        },
        { socket: "Head", profile: "hood", color: "gray", secondary: "black" },
      ],
    },
  ] as const) {
    expect(fitsCombatOutfit({ hair: null, ...look })).toBe(true);
    expect(fitsCombatOutfit({ hair: null, ...look }, "drawn")).toBe(false);
    expect(
      fitsCombatOutfit({ hair: null, ...look, parts: look.parts.slice(0, -1) }),
    ).toBe(false);
    expect(
      fitsCombatOutfit({ ...look, hair: { profile: "hair-short", color: "black" } }),
    ).toBe(false);
    for (const item of look.attachments)
      expect(
        fitsCombatOutfit({
          hair: null,
          ...look,
          attachments: look.attachments.filter((other) => other !== item),
        }),
      ).toBe(false);
  }
});

it("keeps the slung weapon with its matching unarmed uniform", () => {
  for (const look of [
    {
      body: "male",
      parts: [
        "loose-field-trousers",
        "boots",
        "single-shoulder-wrap",
        "cloth-wrist-wraps",
      ],
      attachments: [
        {
          socket: "Spine2",
          profile: "back-mounted-staff",
          color: "gray",
          secondary: "black",
          grip: "brown",
        },
      ],
      hair: null,
    },
    {
      body: "male",
      parts: [
        "trousers-8e1879c02a",
        "belt",
        "boots",
        "tunic-499b33e637",
        "lacquer-pauldrons",
        "gloves-9c4435c2dd",
      ],
      attachments: [
        { socket: "Head", profile: "headband", color: "gray", secondary: "black" },
        {
          socket: "Spine2",
          profile: "back-polearm",
          color: "gray",
          secondary: "black",
          grip: "brown",
        },
      ],
      hair: { profile: "hairstyle-524853730a", color: "black" },
    },
    {
      body: "male",
      parts: [
        "pants",
        "boots",
        "cellar-apron",
        "lacquer-pauldrons",
        "low-neck-wrap",
        "wrapped-forearm-plates",
        "gloves",
      ],
      attachments: [
        {
          socket: "Head",
          profile: "skeletal-visage",
          color: "gray",
          secondary: "black",
        },
        { socket: "Spine2", profile: "cask-hammer", color: "gray", secondary: "black" },
      ],
      hair: null,
    },
    {
      body: "male",
      parts: [
        "loose-field-trousers",
        "boots",
        "long-sleeved-field-coat",
        "belt-double",
        "lacquer-pauldrons",
        "neck-wrap",
      ],
      attachments: [
        {
          socket: "Spine2",
          profile: "swept-katana",
          color: "gray",
          secondary: "black",
        },
      ],
      hair: { profile: "hair-low-knot", color: "black" },
    },
  ] as const) {
    expect(fitsCombatOutfit(look)).toBe(true);
    expect(
      fitsCombatOutfit({
        ...look,
        attachments: [...look.attachments, ...look.attachments],
      }),
    ).toBe(false);
    expect(fitsCombatOutfit(look, "drawn")).toBe(false);
    expect(fitsCombatOutfit({ ...look, parts: look.parts.slice(0, -1) })).toBe(false);
    expect(
      fitsCombatOutfit({ ...look, hair: { profile: "hair-short", color: "black" } }),
    ).toBe(false);
    for (const item of look.attachments)
      expect(
        fitsCombatOutfit({
          ...look,
          attachments: look.attachments.filter((other) => other !== item),
        }),
      ).toBe(false);
  }
});

it("keeps the guard cloak or hand flames with the matching unarmed uniform", () => {
  for (const look of [
    {
      body: "male",
      parts: [
        "loose-training-trousers",
        "legarmour",
        "footarmour",
        "plate",
        "armarmour",
        "field-shoulder-guards",
        "ragged-guard-sash",
        "ragged-serpent-cloak",
        "gloves",
      ],
      attachments: [
        {
          socket: "Head",
          profile: "smooth-face-mask",
          color: "gray",
          secondary: "black",
        },
        {
          socket: "Spine2",
          profile: "long-field-scarf",
          color: "gray",
          secondary: "black",
        },
      ],
      hair: { profile: "hair-high-spikes", color: "black" },
    },
    {
      body: "male",
      parts: [
        "loose-field-trousers",
        "boots",
        "court-tailcoat",
        "neck-wrap",
        "fingerless-gloves",
      ],
      attachments: [
        { socket: "Head", profile: "jester-cap", color: "gray", secondary: "black" },
        {
          socket: "RightHand",
          profile: "single-hand-flames",
          color: "gray",
          secondary: "black",
        },
      ],
      hair: { profile: "hair-messy", color: "black" },
    },
    {
      body: "male",
      parts: [
        "loose-training-trousers",
        "footarmour",
        "long-sleeved-field-wrap",
        "armarmour",
        "ragged-guard-sash",
        "ragged-serpent-cloak",
        "gloves",
      ],
      attachments: [
        { socket: "Head", profile: "void-cowl", color: "gray", secondary: "black" },
        {
          socket: "Spine2",
          profile: "long-field-scarf",
          color: "gray",
          secondary: "black",
        },
        {
          socket: "RightHand",
          profile: "flame-fists",
          color: "gray",
          secondary: "black",
        },
        {
          socket: "LeftHand",
          profile: "flame-fists",
          color: "gray",
          secondary: "black",
        },
      ],
      hair: null,
    },
    {
      body: "male",
      parts: [
        "loose-training-trousers",
        "boots",
        "sleeved-segmented-cuirass",
        "bound-shin-guards",
        "ragged-guard-sash",
        "ragged-serpent-cloak",
        "scarf",
        "wrapped-forearm-plates",
        "gloves",
      ],
      attachments: [
        { socket: "Head", profile: "field-cowl", color: "gray", secondary: "black" },
        { socket: "Head", profile: "mask", color: "gray", secondary: "black" },
      ],
      hair: null,
    },
    {
      body: "male",
      parts: [
        "pants",
        "boots",
        "cinder-mail",
        "talon-pauldrons",
        "neck-wrap",
        "bound-shin-guards",
        "ragged-guard-sash",
        "ragged-serpent-cloak",
        "wrapped-forearm-plates",
        "gloves",
      ],
      attachments: [
        { socket: "Head", profile: "pyre-cowl", color: "gray", secondary: "black" },
        {
          socket: "RightHand",
          profile: "flame-fists",
          color: "gray",
          secondary: "black",
        },
        {
          socket: "LeftHand",
          profile: "flame-fists",
          color: "gray",
          secondary: "black",
        },
        { socket: "Spine2", profile: "pyre-scythe", color: "gray", secondary: "black" },
      ],
      hair: null,
    },
  ] as const) {
    expect(fitsCombatOutfit(look)).toBe(true);
    expect(
      fitsCombatOutfit({
        ...look,
        attachments: [...look.attachments, ...look.attachments],
      }),
    ).toBe(false);
    expect(fitsCombatOutfit(look, "drawn")).toBe(false);
    expect(fitsCombatOutfit({ ...look, parts: look.parts.slice(0, -1) })).toBe(false);
    expect(
      fitsCombatOutfit({ ...look, hair: { profile: "hair-short", color: "black" } }),
    ).toBe(false);
    for (const item of look.attachments)
      expect(
        fitsCombatOutfit({
          ...look,
          attachments: look.attachments.filter((other) => other !== item),
        }),
      ).toBe(false);
  }
});

it("keeps the stowed bow or shoulder mantle with the matching unarmed uniform", () => {
  for (const look of [
    {
      body: "male",
      parts: [
        "loose-training-trousers",
        "boots",
        "spiral-scout-wrap",
        "bound-shin-guards",
        "wrapped-forearm-plates",
        "fingerless-gloves",
      ],
      attachments: [
        { socket: "Head", profile: "field-cowl", color: "gray", secondary: "black" },
        { socket: "Head", profile: "mask", color: "gray", secondary: "black" },
        {
          socket: "Spine2",
          profile: "frayed-shoulder-mantle",
          color: "gray",
          secondary: "black",
        },
        {
          socket: "Spine2",
          profile: "long-field-scarf",
          color: "gray",
          secondary: "black",
        },
      ],
      hair: null,
    },
    {
      body: "male",
      parts: [
        "loose-training-trousers",
        "boots",
        "long-sleeved-field-coat",
        "armarmour",
        "field-shoulder-guards",
        "ragged-guard-sash",
        "fingerless-gloves",
      ],
      attachments: [
        {
          socket: "Spine2",
          profile: "long-field-scarf",
          color: "gray",
          secondary: "black",
        },
        {
          socket: "Spine2",
          profile: "archer-quiver",
          color: "gray",
          secondary: "black",
          grip: "brown",
        },
        {
          socket: "RightStow",
          profile: "field-archer-bow",
          color: "gray",
          secondary: "black",
          grip: "brown",
        },
      ],
      hair: { profile: "hair-messy", color: "black" },
    },
    {
      body: "male",
      parts: [
        "loose-field-trousers",
        "boots",
        "ragged-wrap-tunic",
        "neck-wrap",
        "ragged-guard-sash",
        "ranger-fringe",
        "fingerless-gloves",
      ],
      attachments: [
        { socket: "Head", profile: "mask", color: "gray", secondary: "black" },
        {
          socket: "Spine2",
          profile: "archer-quiver",
          color: "gray",
          secondary: "black",
          grip: "brown",
        },
        {
          socket: "RightStow",
          profile: "field-archer-bow",
          color: "gray",
          secondary: "black",
          grip: "brown",
        },
      ],
      hair: { profile: "hair-messy", color: "black" },
    },
    {
      body: "male",
      parts: [
        "pants",
        "boots",
        "sleeved-segmented-cuirass-neutral",
        "quill-mantle",
        "gloves",
      ],
      attachments: [
        { socket: "Head", profile: "mask", color: "gray", secondary: "black" },
        {
          socket: "Spine2",
          profile: "frayed-shoulder-mantle",
          color: "gray",
          secondary: "black",
        },
        {
          socket: "Head",
          profile: "icebranch-crown",
          color: "gray",
          secondary: "black",
        },
        {
          socket: "Spine2",
          profile: "archer-quiver",
          color: "gray",
          secondary: "black",
          grip: "brown",
        },
        {
          socket: "RightStow",
          profile: "field-archer-bow",
          color: "gray",
          secondary: "black",
          grip: "brown",
        },
      ],
      hair: { profile: "hair-messy", color: "black" },
    },
  ] as const) {
    expect(fitsCombatOutfit(look)).toBe(true);
    expect(
      fitsCombatOutfit({
        ...look,
        attachments: [...look.attachments, ...look.attachments],
      }),
    ).toBe(false);
    expect(fitsCombatOutfit(look, "drawn")).toBe(false);
    expect(fitsCombatOutfit({ ...look, parts: look.parts.slice(0, -1) })).toBe(false);
    expect(
      fitsCombatOutfit({ ...look, hair: { profile: "hair-short", color: "black" } }),
    ).toBe(false);
    for (const item of look.attachments)
      expect(
        fitsCombatOutfit({
          ...look,
          attachments: look.attachments.filter((other) => other !== item),
        }),
      ).toBe(false);
  }
});

it("requires the headwear and equipment matched to each unarmed guard", () => {
  for (const look of [
    {
      body: "male",
      parts: [
        "loose-training-trousers",
        "boots",
        "sleeved-segmented-cuirass",
        "bound-shin-guards",
        "ragged-guard-sash",
        "left-lapped-pauldron",
        "scarf",
        "wrapped-forearm-plates",
        "gloves",
      ],
      attachments: [
        {
          socket: "Head",
          profile: "conical-travel-hat",
          color: "gray",
          secondary: "black",
        },
        { socket: "Head", profile: "mask", color: "gray", secondary: "black" },
        {
          socket: "Spine2",
          profile: "long-field-scarf",
          color: "gray",
          secondary: "black",
        },
        {
          socket: "LeftStow",
          profile: "seal-card-fan",
          color: "gray",
          secondary: "black",
          grip: "brown",
        },
      ],
      hair: null,
    },
    {
      body: "male",
      parts: [
        "panelled-field-trousers",
        "shoes-9c8907d1e0",
        "leather-work-apron",
        "armarmour",
        "field-shoulder-guards",
        "gloves",
      ],
      attachments: [
        { socket: "Head", profile: "beard-full", color: "gray", secondary: "black" },
      ],
      hair: { profile: "hair-short", color: "black" },
    },
    {
      body: "male",
      parts: [
        "loose-training-trousers",
        "boots",
        "sleeved-segmented-cuirass",
        "bound-shin-guards",
        "ragged-guard-sash",
        "left-lapped-pauldron",
        "scarf",
        "wrapped-forearm-plates",
        "gloves",
      ],
      attachments: [
        { socket: "Head", profile: "field-cowl", color: "gray", secondary: "black" },
        { socket: "Head", profile: "mask", color: "gray", secondary: "black" },
        {
          socket: "Spine2",
          profile: "long-field-scarf",
          color: "gray",
          secondary: "black",
        },
        { socket: "Spine2", profile: "night-hooks", color: "gray", secondary: "black" },
      ],
      hair: null,
    },
    {
      body: "female",
      parts: ["pants", "open-travel-kimono"],
      attachments: [
        {
          socket: "Hips",
          profile: "thread-streamers",
          color: "gray",
          secondary: "black",
        },
      ],
      hair: { profile: "thread-doll-mask", color: "black" },
    },
    {
      body: "male",
      parts: ["cooper-regalia"],
      attachments: [
        { socket: "Head", profile: "cask-visage", color: "oak", secondary: "hoops" },
      ],
      hair: null,
    },
    {
      body: "male",
      parts: ["linen-wrappings"],
      attachments: [
        { socket: "Head", profile: "linen-visage", color: "gray", secondary: "black" },
      ],
      hair: null,
    },
    {
      body: "female",
      parts: ["pants", "tabi", "skirt", "open-travel-kimono-short"],
      attachments: [
        {
          socket: "Head",
          profile: "daybreak-crown",
          color: "gray",
          secondary: "black",
        },
        {
          socket: "Spine2",
          profile: "daybreak-train",
          color: "gray",
          secondary: "black",
        },
      ],
      hair: null,
    },
  ] as const) {
    expect(fitsCombatOutfit(look)).toBe(true);
    expect(
      fitsCombatOutfit({
        ...look,
        attachments: [...look.attachments, ...look.attachments],
      }),
    ).toBe(false);
    expect(fitsCombatOutfit(look, "drawn")).toBe(false);
    expect(fitsCombatOutfit({ ...look, parts: look.parts.slice(0, -1) })).toBe(false);
    expect(
      fitsCombatOutfit({
        ...look,
        hair: look.hair ? null : { profile: "hair-short", color: "black" },
      }),
    ).toBe(false);
    for (const item of look.attachments)
      expect(
        fitsCombatOutfit({
          ...look,
          attachments: look.attachments.filter((other) => other !== item),
        }),
      ).toBe(false);
  }
});

it("checks the complete cloak or stole before gathering a long hem", () => {
  for (const outfit of [
    {
      hair: { profile: "hair-bob", color: "black" },
      parts: [
        "loose-field-trousers",
        "boots",
        "long-sleeved-field-coat",
        "belt-double",
        "neck-wrap",
        "crosswind-stole",
        "fingerless-gloves",
      ],
    },
    {
      hair: { profile: "hair-wavy", color: "black" },
      parts: [
        "loose-training-trousers",
        "pleiades-robe",
        "sash",
        "boots",
        "plain-travel-cloak",
      ],
    },
  ] as const) {
    const look = { ...outfit, body: "female", attachments: [] } as const;
    expect(fitsCombatOutfit(look)).toBe(true);
    expect(
      fitsCombatOutfit({
        ...look,
        parts: look.parts.filter(
          (part) => part !== "crosswind-stole" && part !== "plain-travel-cloak",
        ),
      }),
    ).toBe(false);
    expect(fitsCombatOutfit(look, "throw")).toBe(false);
  }
});

it("matches the head, hair and every layer when field guards share empty sockets", () => {
  const suit = {
    body: "male",
    hair: { profile: "hair-parted", color: "black" },
    parts: ["pants", "boots", "court-tailcoat", "neck-wrap", "gloves"],
    attachments: [
      {
        socket: "Head",
        profile: "smooth-face-mask",
        color: "black",
        secondary: "gold",
      },
    ],
  } as const;
  expect(fitsCombatOutfit(suit)).toBe(true);
  const uncovered = { ...suit, attachments: [] };
  expect(fitsCombatOutfit(uncovered)).toBe(false);
  expect(
    fitsCombatOutfit({ ...uncovered, hair: { profile: "hair-wavy", color: "black" } }),
  ).toBe(true);
  expect(fitsCombatOutfit({ ...suit, parts: suit.parts.slice(0, -1) })).toBe(false);
  expect(fitsCombatOutfit({ ...suit, parts: [...suit.parts, "scarf"] })).toBe(false);
  expect(fitsCombatOutfit({ ...suit, body: "female" })).toBe(false);
  expect(fitsCombatOutfit(suit, "throw")).toBe(false);
  expect(fitsCombatOutfit(suit, "drawn")).toBe(false);
});

it("requires the complete exam tunic, face wrap and belt through an unarmed fall", () => {
  const look = {
    body: "male",
    hair: { profile: "hairstyle-8ce97878bc", color: "black" },
    parts: ["pants", "sandals", "belt", "tunic-aad010a02b", "scarf", "gloves"],
    attachments: [
      { socket: "Head", profile: "mask", color: "green" },
      { socket: "Head", profile: "headband", color: "black" },
    ],
  } as const;
  expect(fitsCombatOutfit(look)).toBe(true);
  expect(fitsCombatOutfit(look, "drawn")).toBe(false);
  expect(fitsCombatOutfit(look, "throw")).toBe(false);
  expect(fitsCombatOutfit({ ...look, attachments: look.attachments.slice(1) })).toBe(
    false,
  );
  expect(fitsCombatOutfit({ ...look, parts: [...look.parts, "armarmour"] })).toBe(
    false,
  );
  expect(fitsCombatOutfit({ ...look, hair: null })).toBe(false);
});

it("keeps a male axe on the back through a jab or throw", () => {
  const axe = {
    socket: "LeftStow",
    profile: "axe",
    color: "black",
    secondary: "brown",
    grip: "gray",
  } as const;
  const look = {
    body: "male",
    hair: { profile: "hair-long", color: "black" },
    parts: ["kitsune-armor", "pants", "armarmour", "boots"],
    attachments: [axe],
  } as const;
  expect(fitsCombatOutfit(look)).toBe(true);
  expect(fitsCombatOutfit(look, "drawn")).toBe(false);
  expect(fitsCombatOutfit(look, "throw")).toBe(false);
  expect(
    fitsCombatOutfit(
      {
        ...look,
        attachments: [
          axe,
          { socket: "Hips", profile: "shuriken", color: "black" },
          { ...axe, socket: "LeftForeArm", profile: "weapon-f08fab6aa1", trim: "gold" },
        ],
      },
      "throw",
    ),
  ).toBe(true);
  expect(fitsCombatOutfit({ ...look, body: "female" })).toBe(true);
  expect(
    fitsCombatOutfit({ ...look, hair: { profile: "hair-braid", color: "black" } }),
  ).toBe(false);
  expect(
    fitsCombatOutfit({ ...look, attachments: [{ ...axe, socket: "RightStow" }] }),
  ).toBe(true);
  expect(fitsCombatOutfit({ ...look, attachments: [axe, axe] })).toBe(false);
});

it("checks which shoulder can release each broad weapon during a volley", () => {
  const star = { socket: "Hips", profile: "shuriken", color: "black" } as const;
  const axe = {
    socket: "RightStow",
    profile: "axe",
    color: "black",
    secondary: "brown",
    grip: "gray",
  } as const;
  const sword = { socket: "LeftStow", profile: "sword", color: "gray" } as const;
  const base = {
    body: "female",
    hair: { profile: "hair-long", color: "black" },
    parts: ["shirt", "pants", "boots"],
  } as const;
  for (const attachments of [
    [axe, star],
    [axe, sword, star],
  ] as const) {
    const look = { ...base, attachments };
    expect(fitsCombatOutfit(look, "volley")).toBe(true);
    expect(fitsCombatOutfit(look, "throw")).toBe(true);
  }
  const reversed = {
    ...base,
    attachments: [
      { ...axe, socket: "LeftStow" },
      { ...sword, socket: "RightStow" },
      star,
    ],
  } as const;
  expect(fitsCombatOutfit(reversed, "volley")).toBe(true);
  expect(fitsCombatOutfit(reversed, "throw")).toBe(true);
  const blade = { ...sword, socket: "RightStow" } as const;
  const pair = { ...base, body: "male", attachments: [blade, sword, star] } as const;
  expect(fitsCombatOutfit(pair, "volley")).toBe(true);
  expect(fitsCombatOutfit(pair, "throw")).toBe(true);
  const dagger = { ...blade, profile: "dagger" } as const;
  const whip = { ...axe, socket: "LeftStow", profile: "whip" } as const;
  expect(
    fitsCombatOutfit({ ...pair, attachments: [dagger, whip, star] }, "volley"),
  ).toBe(true);
  expect(
    fitsCombatOutfit({ ...pair, attachments: [dagger, whip, star] }, "throw"),
  ).toBe(true);
});

it("checks long grips after the throwing belt determines their shoulder", () => {
  const armed: SpriteAppearance = {
    version: 1,
    body: "male",
    layers: [
      { slot: "body", profile: "body", color: "tan" },
      { slot: "HAND_1", profile: "bow", color: "brown" },
      { slot: "HAND_2", profile: "spear", color: "silver", mirror: true },
    ],
  };
  expect(unarmedGuard(armed, "stowed")).toBe(true);
  expect(unarmedGuard(armed, "bladeTarget")).toBe(false);
  expect(unarmedGuard(armed, "attacker")).toBe(false);
  const kunai: SpriteAppearance = {
    ...armed,
    layers: [
      ...armed.layers,
      { slot: "THROWN", profile: "weapon-c8b41947d7", color: "gray" },
    ],
  };
  expect(unarmedGuard(kunai, "volley")).toBe(true);
  expect(unarmedGuard(kunai, "stowed")).toBe(false);
  expect(wornFittedAttachments(kunai)).toContainEqual(
    expect.objectContaining({ socket: "RightStow", profile: "spear" }),
  );
});

it("keeps both hands free when the bow changes shoulders with paired daggers", () => {
  const saved: SpriteAppearance = {
    version: 1,
    body: "female",
    layers: [
      { slot: "body", profile: "body", color: "black" },
      { slot: "HAND_1", profile: "paired-daggers", color: "blue" },
      { slot: "HAND_2", profile: "bow", mirror: true, color: "brown" },
      { slot: "THROWN", profile: "shuriken", color: "gray" },
    ],
  };
  expect(unarmedGuard(saved, "volley")).toBe(true);
  expect(unarmedGuard(saved, "stowed")).toBe(true);
  expect(unarmedGuard(saved, "bladeTarget")).toBe(false);
  const attachments = wornFittedAttachments(saved);
  expect(attachments).toContainEqual(
    expect.objectContaining({ socket: "RightStow", profile: "bow" }),
  );
  expect(attachments).toContainEqual(
    expect.objectContaining({ socket: "LeftStow", profile: "paired-daggers" }),
  );
  expect(
    fitsCombatOutfit(
      {
        body: saved.body,
        hair: { profile: "hair-long", color: "red" },
        parts: ["shirt", "pants", "sandals"],
        attachments,
      },
      "volley",
    ),
  ).toBe(true);
});

it("checks the available grip before admitting jewellery and scarves", () => {
  const blade = { socket: "RightStow", profile: "dagger", color: "gray" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "black" } as const;
  const outfit = {
    body: "female",
    hair: { profile: "hair-short", color: "black" },
    attachments: [blade, star],
  } as const;
  for (const parts of [
    ["shirt", "pants", "belt", "boots", "armarmour", "scarf"],
    ["plate", "pants", "footarmour", "ring", "gem", "necklace"],
    ["plate", "pants", "footarmour", "bracelet"],
  ] as const) {
    const look = { ...outfit, parts };
    expect(fitsCombatOutfit(look, "drawn")).toBe(true);
    expect(fitsCombatOutfit(look, "volley")).toBe(true);
    expect(fitsCombatOutfit({ ...look, attachments: [blade] }, "volley")).toBe(false);
    const clearOfJab = !parts.some((part) => part === "scarf");
    expect(fitsCombatOutfit(look)).toBe(clearOfJab);
    expect(fitsCombatOutfit(look, "throw")).toBe(clearOfJab);
    expect(fitsCombatOutfit({ ...look, attachments: [star] }, "drawn")).toBe(false);
    expect(fitsCombatOutfit({ ...look, parts: [...parts, "sash"] }, "drawn")).toBe(
      false,
    );
  }
});

it("requires the full outfit to draw a pole from a fitted back mount", () => {
  const staff = {
    profile: "jewel-staff",
    socket: "RightStow",
    color: "blue",
    secondary: "gold",
    grip: "black",
  } as const;
  const carrier = {
    body: "female",
    hair: { profile: "hair-windswept", color: "black" },
    parts: ["celestial-wrap", "open-toe-training-sandals"],
    attachments: [staff],
  } as const;
  const guard = { ...carrier, parts: [...carrier.parts, "pants"] } as const;
  expect(fitsCombatOutfit(guard, "drawn")).toBe(true);
  expect(fitsCombatOutfit(carrier, "drawn")).toBe(false);
  expect(
    fitsCombatOutfit(
      { ...guard, attachments: [{ ...staff, profile: "elemental-staff" }] },
      "drawn",
    ),
  ).toBe(false);
  expect(
    fitsCombatOutfit({ ...guard, parts: [...guard.parts, "skirt"] }, "drawn"),
  ).toBe(false);
  expect(fitsCombatOutfit({ ...guard, hair: null }, "drawn")).toBe(false);
});
it("keeps the mounted spear and sickle clear of a volley on the fitted shoulder", () => {
  const star = { socket: "Hips", profile: "shuriken", color: "black" } as const;
  const spear = {
    socket: "RightStow",
    profile: "spear",
    color: "gray",
    secondary: "brown",
    grip: "black",
  } as const;
  const katana = { socket: "LeftStow", profile: "katana", color: "black" } as const;
  const sickle = { ...spear, profile: "sickle" } as const;
  const lancer = {
    body: "male",
    hair: { profile: "hair-short", color: "black" },
    parts: ["plate", "pants", "boots"],
    attachments: [spear],
  } as const;
  expect(fitsCombatOutfit(lancer, "drawn")).toBe(true);
  expect(fitsCombatOutfit({ ...lancer, body: "female" }, "drawn")).toBe(true);
  for (const profile of ["paired-daggers", "katana", "sword"] as const)
    expect(
      fitsCombatOutfit(
        {
          ...lancer,
          body: "female",
          attachments: [
            spear,
            { ...katana, profile, secondary: "gold", grip: "black" },
          ],
        },
        "drawn",
      ),
    ).toBe(profile !== "sword");
  const base = {
    body: "female",
    hair: { profile: "hair-short", color: "black" },
    parts: ["kitsune-armor", "pants", "boots"],
  } as const;
  for (const attachments of [
    [spear, star],
    [sickle, katana, star],
  ] as const) {
    const look = { ...base, attachments };
    expect(fitsCombatOutfit(look, "volley")).toBe(true);
    expect(fitsCombatOutfit(look, "throw")).toBe(true);
  }
  expect(
    fitsCombatOutfit({ ...base, attachments: [spear, katana, star] }, "volley"),
  ).toBe(false);
  expect(
    fitsCombatOutfit(
      { ...base, attachments: [{ ...spear, socket: "LeftStow" }, star] },
      "volley",
    ),
  ).toBe(false);
});

it("checks both katana straps against the throwing arm, sleeve and hair", () => {
  const katana = { socket: "LeftStow", profile: "katana", color: "black" } as const;
  const right = { ...katana, socket: "RightStow" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "black" } as const;
  const base = {
    body: "female",
    hair: { profile: "hair-short", color: "black" },
    parts: ["shirt", "pants", "boots"],
    attachments: [katana, star],
  } as const;
  expect(fitsCombatOutfit(base, "volley")).toBe(true);
  expect(fitsCombatOutfit(base, "throw")).toBe(true);
  expect(fitsCombatOutfit(base)).toBe(true);
  for (const look of [
    { ...base, attachments: [right, star] },
    { ...base, attachments: [right, katana, star] },
    { ...base, parts: ["kitsune-armor", "pants", "boots"] },
    { ...base, parts: [...base.parts, "scarf"] },
    { ...base, hair: { profile: "hair-long", color: "black" } },
  ] as const)
    expect(fitsCombatOutfit(look, "volley")).toBe(false);

  const pair = { ...base, body: "male", attachments: [katana, star, right] } as const;
  expect(fitsCombatOutfit(pair, "volley")).toBe(true);
  expect(fitsCombatOutfit(pair, "throw")).toBe(true);
  expect(
    fitsCombatOutfit({ ...pair, parts: [...base.parts, "gem", "ring"] }, "volley"),
  ).toBe(true);
  expect(
    fitsCombatOutfit(
      {
        ...pair,
        hair: null,
        parts: ["leather", "pants", "boots"],
        attachments: [
          katana,
          star,
          { ...right, profile: "axe", secondary: "gray", grip: "black" },
        ],
      },
      "volley",
    ),
  ).toBe(true);
  expect(
    fitsCombatOutfit(
      { ...base, attachments: [star], parts: [...base.parts, "scarf", "necklace"] },
      "volley",
    ),
  ).toBe(false);
});

it("keeps a single bow on the measured shoulder with room for short or long hair", () => {
  const bow = {
    socket: "RightStow",
    profile: "bow",
    color: "brown",
    secondary: "gray",
    grip: "brown",
  } as const;
  const left = { ...bow, socket: "LeftStow" } as const;
  const look = {
    body: "female",
    hair: { profile: "hair-long", color: "brown" },
    parts: ["plate", "pants", "armarmour", "boots"],
    attachments: [bow],
  } as const;
  expect(fitsCombatOutfit(look)).toBe(true);
  expect(fitsCombatOutfit(look, "drawn")).toBe(false);
  expect(fitsCombatOutfit({ ...look, attachments: [left] })).toBe(false);
  expect(fitsCombatOutfit({ ...look, body: "male", attachments: [left] })).toBe(true);
  expect(fitsCombatOutfit({ ...look, body: "male", attachments: [left, bow] })).toBe(
    true,
  );
  expect(
    fitsCombatOutfit({ ...look, hair: { profile: "hair-braid", color: "black" } }),
  ).toBe(false);
});

it("checks hair, hands and belt when carrying a single weapon", () => {
  for (const body of ["male", "female"] as const)
    for (const socket of ["LeftStow", "RightStow"] as const)
      for (const profile of [
        "paired-daggers",
        "sickle",
        "whip",
        "fan",
        "hachiwara",
      ] as const) {
        const item = {
          profile,
          socket,
          color: "black",
          secondary: "gold",
          grip: "brown",
        };
        const look = {
          body,
          hair: { profile: "hair-short", color: "black" },
          parts: ["plate", "pants", "boots"],
          attachments: [item],
        } as const;
        expect(fitsCombatOutfit(look)).toBe(true);
        expect(fitsCombatOutfit(look, "drawn")).toBe(socket === "RightStow");
        expect(
          fitsCombatOutfit({
            ...look,
            attachments: [item, { ...item, socket: "LeftStow" }],
          }),
        ).toBe(
          body === "male" &&
            socket === "RightStow" &&
            (profile === "fan" || profile === "whip"),
        );
        expect(
          fitsCombatOutfit({ ...look, hair: { profile: "hair-braid", color: "red" } }),
        ).toBe(false);
        expect(
          fitsCombatOutfit(
            {
              ...look,
              attachments: [
                item,
                { socket: "Hips", profile: "shuriken", color: "gray" },
              ],
            },
            "throw",
          ),
        ).toBe(true);
      }
});

it("checks the forearm mirror alongside a single back mount", () => {
  const mirror = {
    socket: "LeftForeArm",
    profile: "weapon-f08fab6aa1",
    color: "black",
    secondary: "gold",
    grip: "black",
    trim: "gray",
  } as const;
  for (const profile of ["sword", "dagger", "hachiwara", "bow"] as const) {
    const blade = {
      socket: "RightStow",
      profile,
      color: "gray",
      grip: "black",
      secondary: "gold",
    } as const;
    const look = {
      body: "male",
      parts: ["shirt", "pants", "boots", "armarmour"],
      hair: null,
      attachments: [blade, mirror],
    } as const;
    expect(fitsCombatOutfit(look)).toBe(true);
    expect(fitsCombatOutfit({ ...look, body: "female" })).toBe(true);
    const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
    const equipped = {
      ...look,
      body: "female",
      attachments: [blade, mirror, star],
    } as const;
    expect(fitsCombatOutfit(equipped, "volley")).toBe(true);
    expect(fitsCombatOutfit(equipped, "throw")).toBe(true);
    expect(
      fitsCombatOutfit({ ...equipped, attachments: [mirror, mirror, star] }, "volley"),
    ).toBe(false);
    expect(fitsCombatOutfit({ ...look, attachments: [mirror, blade, mirror] })).toBe(
      false,
    );
    expect(
      fitsCombatOutfit({
        ...look,
        attachments: [mirror, blade, { ...blade, socket: "LeftStow" }],
      }),
    ).toBe(profile === "sword" || profile === "bow");
  }
});

it("checks each socket after the throwing belt determines which shoulder holds the bow", () => {
  const bow = {
    socket: "RightStow",
    profile: "bow",
    color: "gray",
    secondary: "gold",
    grip: "black",
  } as const;
  const sword = { ...bow, socket: "LeftStow", profile: "sword" } as const;
  const belt = { socket: "Hips", profile: "weapon-c8b41947d7", color: "gray" } as const;
  const look = {
    body: "male",
    hair: { profile: "hair-long", color: "black" },
    parts: ["plate", "pants", "boots"],
    attachments: [bow, sword, belt],
  } as const;
  expect(fitsCombatOutfit(look)).toBe(true);
  expect(fitsCombatOutfit(look, "throw")).toBe(true);
  expect(fitsCombatOutfit(look, "drawn")).toBe(false);
  expect(
    fitsCombatOutfit(
      {
        ...look,
        attachments: [
          { ...bow, socket: "LeftStow" },
          { ...sword, socket: "RightStow" },
          belt,
        ],
      },
      "throw",
    ),
  ).toBe(true);
  expect(fitsCombatOutfit({ ...look, body: "female" })).toBe(false);
  expect(fitsCombatOutfit({ ...look, attachments: [sword, bow, sword] })).toBe(false);
  expect(
    fitsCombatOutfit({ ...look, attachments: [sword, { ...bow, profile: "sword" }] }),
  ).toBe(true);
});

it("keeps leather sleeves and horned helmets clear of free-hand actions", () => {
  const star = { socket: "Hips", profile: "shuriken", color: "black" } as const;
  const helmet = { socket: "Head", profile: "helmet-horned", color: "gray" } as const;
  const leather = {
    hair: null,
    body: "male",
    parts: ["leather", "boots", "pants"],
    attachments: [star],
  } as const;
  const guard = {
    hair: null,
    body: "female",
    parts: ["shirt", "boots", "pants"],
    attachments: [star, helmet],
  } as const;
  for (const outfit of [
    leather,
    guard,
    { ...leather, attachments: [helmet, star] },
  ] as const) {
    expect(fitsCombatOutfit(outfit, "volley")).toBe(true);
    expect(fitsCombatOutfit(outfit, "combat")).toBe(true);
    expect(fitsCombatOutfit(outfit, "drawn")).toBe(false);
    expect(fitsCombatOutfit(outfit, "throw")).toBe(true);
    const skirt = { ...outfit, parts: [...outfit.parts, "skirt"] } as const;
    expect(fitsCombatOutfit(skirt, "volley")).toBe(outfit.body === "male");
    expect(fitsCombatOutfit(skirt, "combat")).toBe(outfit.body === "male");
    expect(fitsCombatOutfit(skirt, "throw")).toBe(outfit.body === "male");
    expect(fitsCombatOutfit(skirt, "drawn")).toBe(false);
  }
  expect(fitsCombatOutfit({ ...leather, body: "female" }, "volley")).toBe(false);
  const split = { ...guard, parts: ["leather", "boots", "pants", "skirt"] } as const;
  expect(fitsCombatOutfit(split, "volley")).toBe(true);
  expect(fitsCombatOutfit({ ...split, attachments: [star] }, "volley")).toBe(false);
  expect(fitsCombatOutfit(split, "throw")).toBe(true);
  expect(fitsCombatOutfit(split)).toBe(true);
  expect(
    fitsCombatOutfit({ ...guard, attachments: [star, helmet, helmet] }, "volley"),
  ).toBe(false);
  expect(
    fitsCombatOutfit(
      { ...guard, hair: { profile: "hair-long", color: "black" } },
      "volley",
    ),
  ).toBe(false);
});

it("keeps the sheathed second katana clear of the draw and checks the loose panel", () => {
  const grip = { socket: "RightStow", profile: "katana", color: "black" } as const;
  const spare = { ...grip, socket: "LeftStow" } as const;
  const pair = {
    body: "male",
    hair: null,
    parts: ["leather", "pants", "boots", "skirt"],
    attachments: [grip, spare],
  } as const;
  expect(fitsCombatOutfit(pair, "drawn")).toBe(true);
  expect(fitsCombatOutfit({ ...pair, body: "female" }, "drawn")).toBe(true);
  expect(
    fitsCombatOutfit(
      { ...pair, attachments: [{ ...grip, profile: "sword" }] },
      "drawn",
    ),
  ).toBe(true);
  expect(
    fitsCombatOutfit(
      { ...pair, attachments: [{ ...grip, profile: "dagger" }] },
      "drawn",
    ),
  ).toBe(false);
  expect(
    fitsCombatOutfit({ ...pair, parts: ["shirt", "pants", "boots", "skirt"] }, "drawn"),
  ).toBe(false);
});

it("checks each crown seat and the throwing forearm before a volley", () => {
  const star = { socket: "Hips", profile: "shuriken", color: "black" } as const;
  const crown = {
    socket: "Head",
    profile: "crown",
    color: "gold",
    fit: "ordinary",
  } as const;
  const shield = {
    socket: "RightForeArm",
    profile: "shield",
    color: "silver",
    secondary: "gold",
    grip: "black",
    trim: "gold",
  } as const;
  const outfit = {
    body: "female",
    hair: { profile: "hair-long", color: "black" },
    parts: ["shirt", "pants", "boots"],
    attachments: [crown, shield, star],
  } as const;
  expect(fitsCombatOutfit(outfit, "volley")).toBe(true);
  expect(fitsCombatOutfit(outfit, "throw")).toBe(true);
  expect(fitsCombatOutfit({ ...outfit, attachments: [shield, star] })).toBe(true);
  const mirror = {
    ...shield,
    socket: "LeftForeArm",
    profile: "weapon-f08fab6aa1",
  } as const;
  const braced = { ...outfit, attachments: [shield, mirror, star] } as const;
  expect(fitsCombatOutfit(braced, "volley")).toBe(true);
  expect(fitsCombatOutfit(braced, "combat")).toBe(false);
  expect(fitsCombatOutfit(braced, "throw")).toBe(false);
  expect(fitsCombatOutfit({ ...braced, body: "male" }, "combat")).toBe(true);
  expect(fitsCombatOutfit({ ...braced, body: "male" }, "throw")).toBe(true);
  const saved: SpriteAppearance = {
    body: "male",
    version: 1,
    layers: [
      { slot: "body", profile: "body", color: "black" },
      { slot: "ITEM_2", profile: "shield", color: "gray" },
    ],
  };
  expect(unarmedGuard(saved, "stowed")).toBe(true);
  expect(unarmedGuard(saved, "bladeTarget")).toBe(true);
  expect(fitsCombatOutfit({ ...outfit, hair: null }, "volley")).toBe(false);
  for (const extra of [shield, crown])
    expect(
      fitsCombatOutfit(
        { ...outfit, attachments: [...outfit.attachments, extra] },
        "volley",
      ),
    ).toBe(false);
  expect(
    fitsCombatOutfit(
      {
        ...outfit,
        body: "male",
        hair: null,
        attachments: [{ ...crown, fit: "base" }, star],
      },
      "volley",
    ),
  ).toBe(true);
});

it("checks hair against the stowed side and headgear for a volley", () => {
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const fan = {
    socket: "RightStow",
    profile: "fan",
    color: "green",
    secondary: "silver",
    grip: "gray",
  } as const;
  const look = {
    body: "male",
    hair: { profile: "hair-cowlick", color: "black" },
    parts: ["shirt", "pants", "sandals"],
    attachments: [fan, star],
  } as const;
  expect(fitsCombatOutfit(look, "volley")).toBe(true);
  expect(fitsCombatOutfit(look, "throw")).toBe(true);
  expect(fitsCombatOutfit(look, "combat")).toBe(true);
  expect(
    fitsCombatOutfit(
      { ...look, attachments: [{ ...fan, profile: "bow" }, star] },
      "volley",
    ),
  ).toBe(false);
  const crown = {
    socket: "Head",
    profile: "crown",
    color: "gold",
    fit: "ordinary",
  } as const;
  const guard = {
    body: "female",
    hair: { profile: "hair-short", color: "black" },
    parts: ["plate", "pants", "boots"],
    attachments: [crown, star],
  } as const;
  expect(fitsCombatOutfit(guard, "volley")).toBe(true);
  expect(fitsCombatOutfit(guard, "throw")).toBe(false);
});

it("keeps longer facial hair out of the throwing arm's path", () => {
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const trim = {
    socket: "Head",
    profile: "facial-hair-3e688d45cf",
    color: "black",
  } as const;
  const look = {
    body: "male",
    hair: { profile: "hair-messy", color: "black" },
    parts: ["shirt", "pants", "sandals"],
    attachments: [trim, star],
  } as const;
  expect(fitsCombatOutfit(look, "volley")).toBe(true);
  expect(fitsCombatOutfit(look, "throw")).toBe(true);
  expect(fitsCombatOutfit(look, "combat")).toBe(true);
  expect(
    fitsCombatOutfit(
      { ...look, attachments: [{ ...trim, profile: "facial-hair-e5f850fd49" }, star] },
      "volley",
    ),
  ).toBe(false);
});

it.each([
  ["hair-short", "facial-hair-de1a02c754"],
  ["hairstyle-d76aa40f87", "facial-hair-9529f249a0"],
  ["hairstyle-d76aa40f87", "facial-hair-f471dfa0a1"],
  ["hairstyle-1dc4737040", "facial-hair-e5f850fd49"],
  ["hairstyle-ebae4419ab", "facial-hair-e5f850fd49"],
] as const)("checks clearance at the shirt collar for %s and %s", (cut, profile) => {
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const look = {
    body: "male",
    hair: { profile: cut, color: "black" },
    parts: ["shirt", "pants", "sandals"],
    attachments: [{ socket: "Head", profile, color: "black" }, star],
  } as const;
  expect(fitsCombatOutfit(look, "volley")).toBe(true);
  expect(fitsCombatOutfit(look, "throw")).toBe(true);
  expect(fitsCombatOutfit(look, "combat")).toBe(true);
  expect(fitsCombatOutfit({ ...look, parts: [...look.parts, "scarf"] }, "volley")).toBe(
    false,
  );
  if (cut === "hairstyle-d76aa40f87") {
    const bow = {
      socket: "LeftStow",
      profile: "bow",
      color: "blue",
      secondary: "white",
      grip: "black",
    } as const;
    expect(fitsCombatOutfit({ ...look, attachments: [bow, star] }, "volley")).toBe(
      true,
    );
  }
});

it("checks the mounted replica independently of the dropped weapon", () => {
  const bow = {
    socket: "LeftStow",
    profile: "bow",
    color: "blue",
    secondary: "gray",
    grip: "brown",
  } as const;
  const replica = { ...bow, socket: "ReplicaStow" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const look = {
    body: "male",
    hair: { profile: "hair-short", color: "black" },
    parts: ["plate", "pants", "boots"],
    attachments: [bow, replica, star],
  } as const;
  expect(fitsCombatOutfit(look, "volley")).toBe(true);
  expect(fitsCombatOutfit(look, "throw")).toBe(true);
  expect(fitsCombatOutfit(look)).toBe(true);
  expect(fitsCombatOutfit({ ...look, body: "female" }, "volley")).toBe(false);
  expect(
    fitsCombatOutfit({ ...look, attachments: [replica, bow, replica, star] }, "volley"),
  ).toBe(false);
  const sickle = { ...bow, profile: "sickle" } as const;
  const miniature = { ...replica, profile: "sickle" } as const;
  expect(
    fitsCombatOutfit({ ...look, attachments: [miniature, sickle, star] }, "volley"),
  ).toBe(true);
  expect(
    fitsCombatOutfit({ ...look, attachments: [miniature, bow, star] }, "volley"),
  ).toBe(false);
});

it("keeps the hood opening over the brow for a volley", () => {
  const hood = { socket: "Head", profile: "hood-horned", color: "brown" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const uniform = {
    body: "female",
    hair: null,
    parts: ["plate", "armarmour", "pants", "boots"],
    attachments: [hood, star],
  } as const;
  const leather = {
    ...uniform,
    body: "male",
    parts: ["leather", "pants", "boots"],
  } as const;
  for (const outfit of [uniform, leather]) {
    expect(fitsCombatOutfit(outfit, "volley")).toBe(true);
    expect(fitsCombatOutfit(outfit, "throw")).toBe(false);
    expect(
      fitsCombatOutfit(
        { ...outfit, hair: { profile: "hair-short", color: "black" } },
        "volley",
      ),
    ).toBe(false);
    expect(
      fitsCombatOutfit({ ...outfit, parts: [...outfit.parts, "skirt"] }, "volley"),
    ).toBe(outfit.body === "female");
  }
  expect(fitsCombatOutfit({ ...uniform, body: "male" }, "volley")).toBe(false);
});

it("checks leather katana mounts through guard and throw on the supported shoulder", () => {
  const katana = { socket: "LeftStow", profile: "katana", color: "black" } as const;
  const star = { socket: "Hips", profile: "weapon-c8b41947d7", color: "gray" } as const;
  const hood = { socket: "Head", profile: "hood-horned", color: "brown" } as const;
  const fan = {
    socket: "RightStow",
    profile: "fan",
    color: "green",
    secondary: "silver",
    grip: "gray",
  } as const;
  const light = {
    body: "female",
    hair: null,
    parts: ["leather", "boots", "pants"],
    attachments: [hood, katana, star],
  } as const;
  const split = { ...light, parts: [...light.parts, "skirt"] } as const;
  const helmet = { ...hood, profile: "helmet-horned" } as const;
  const right = { ...katana, socket: "RightStow" } as const;
  const sword = { ...right, profile: "sword" } as const;
  for (const outfit of [
    light,
    { ...split, attachments: [helmet, right, star] },
    { ...split, attachments: [hood, right, katana, star] },
    { ...light, attachments: [katana, helmet, right, star] },
    { ...split, attachments: [hood, sword, katana, star] },
    { ...light, attachments: [hood, fan, katana, star] },
    { ...split, attachments: [helmet, fan, katana, star] },
    { ...split, body: "male", attachments: [hood, katana, star] },
    {
      ...split,
      body: "male",
      attachments: [helmet, { ...fan, profile: "club" }, katana, star],
    },
    {
      ...split,
      body: "male",
      attachments: [helmet, { ...fan, profile: "dagger" }, katana, star],
    },
  ] as const) {
    expect(fitsCombatOutfit(outfit, "volley")).toBe(true);
    expect(fitsCombatOutfit(outfit, "throw")).toBe(true);
    expect(fitsCombatOutfit(outfit)).toBe(true);
  }
  for (const outfit of [
    { ...split, attachments: [hood, right, { ...katana, profile: "sword" }, star] },
    { ...light, attachments: [hood, { ...fan, profile: "bow" }, katana, star] },
    { ...light, attachments: [right, katana, star] },
    {
      ...light,
      attachments: [fan, katana, star],
      hair: { profile: "hair-long", color: "black" },
    },
    {
      ...split,
      body: "male",
      attachments: [katana, { ...fan, profile: "club" }, star],
    },
  ] as const)
    expect(fitsCombatOutfit(outfit, "volley")).toBe(false);
});

it("checks the carry side against a hooded skirt during a volley", () => {
  const hood = { socket: "Head", profile: "hood-horned", color: "brown" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const dagger = { socket: "LeftStow", profile: "dagger", color: "gray" } as const;
  const sword = { socket: "RightStow", profile: "sword", color: "gray" } as const;
  const shield = {
    socket: "RightForeArm",
    profile: "shield",
    color: "silver",
    secondary: "gold",
    grip: "black",
    trim: "gold",
  } as const;
  const mirror = {
    ...shield,
    socket: "LeftForeArm",
    profile: "weapon-f08fab6aa1",
  } as const;
  const leather = {
    body: "female",
    hair: null,
    parts: ["leather", "armarmour", "pants", "boots", "skirt", "necklace"],
  } as const;
  const plate = {
    ...leather,
    parts: ["plate", "armarmour", "pants", "boots", "skirt", "necklace"],
  } as const;
  for (const [outfit, gear] of [
    [leather, [sword]],
    [leather, [shield, mirror]],
    [plate, [dagger]],
  ] as const) {
    const look = { ...outfit, attachments: [hood, star, ...gear] } as const;
    expect(fitsCombatOutfit(look, "volley")).toBe(true);
    expect(fitsCombatOutfit(look, "throw")).toBe(false);
  }
  for (const [outfit, gear] of [
    [leather, [dagger]],
    [leather, [sword, shield]],
    [plate, [sword]],
    [plate, [shield]],
  ] as const) {
    expect(
      fitsCombatOutfit({ ...outfit, attachments: [hood, star, ...gear] }, "volley"),
    ).toBe(false);
  }
  const short = {
    ...leather,
    hair: { profile: "hair-short", color: "black" },
    parts: ["leather", "armarmour", "pants", "footarmour", "gem", "bracelet"],
    attachments: [star, mirror, { ...sword, socket: "LeftStow" }],
  } as const;
  expect(fitsCombatOutfit(short, "volley")).toBe(true);
  expect(fitsCombatOutfit(short, "throw")).toBe(false);
  expect(
    fitsCombatOutfit({ ...short, attachments: [star, mirror, sword] }, "volley"),
  ).toBe(false);
});

it("keeps the throwing dagger on the belt independently of the off-hand blade", () => {
  const saved: SpriteAppearance = {
    version: 1,
    body: "male",
    layers: [
      { slot: "body", profile: "body", color: "black" },
      { slot: "HAND_2", profile: "dagger", mirror: true, color: "gray" },
      {
        slot: "THROWN",
        profile: "dagger",
        color: "silver",
        materialColors: { metal: "gold", leather: "black", trim: "red" },
      },
    ],
  };
  const attachments = wornFittedAttachments(saved, true);
  expect(attachments).toContainEqual(
    expect.objectContaining({
      profile: "dagger",
      socket: "Hips",
      color: "gold",
      grip: "black",
      secondary: "red",
    }),
  );
  expect(attachments).toContainEqual(
    expect.objectContaining({ profile: "dagger", socket: "LeftStow", color: "gray" }),
  );
  expect(wornFittedAttachments(saved)).toContainEqual(
    expect.objectContaining({ profile: "dagger", socket: "RightStow", color: "gold" }),
  );
  const look = {
    body: "male",
    hair: null,
    parts: ["leather", "boots", "pants", "skirt"],
    attachments,
  } as const;
  expect(fitsCombatOutfit(look, "volley")).toBe(true);
  expect(fitsCombatOutfit(look, "throw")).toBe(false);
  expect(fitsCombatOutfit(look, "combat")).toBe(false);
  expect(fitsCombatOutfit({ ...look, body: "female" }, "volley")).toBe(false);
  const helmet = { socket: "Head", profile: "helmet-horned", color: "gray" } as const;
  const guard = { ...look, attachments: [...attachments, helmet] };
  expect(fitsCombatOutfit(guard, "throw")).toBe(true);
  expect(fitsCombatOutfit(guard, "combat")).toBe(true);
  expect(fitsCombatOutfit({ ...guard, body: "female" }, "throw")).toBe(false);
  const shirt = { ...look, parts: ["shirt", "pants", "sandals"] } as const;
  expect(fitsCombatOutfit(shirt, "throw")).toBe(true);
  expect(
    fitsCombatOutfit({ ...shirt, parts: [...shirt.parts, "scarf"] }, "throw"),
  ).toBe(false);
  expect(
    fitsCombatOutfit(
      { ...shirt, attachments: [...attachments, ...attachments] },
      "throw",
    ),
  ).toBe(false);
});

it("keeps loose locks tucked on shirts when the throwing motion is loaded", () => {
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const base = {
    parts: ["shirt", "pants", "sandals"],
    attachments: [star],
  } as const;
  for (const [body, profile] of [
    ["male", "hairstyle-9ccd189326"],
    ["male", "hairstyle-484f0b39fa"],
    ["female", "hairstyle-0f0698794a"],
  ] as const) {
    const kit = { ...base, body, hair: { profile, color: "black" } };
    expect(fitsCombatOutfit(kit, "volley")).toBe(true);
    expect(fitsCombatOutfit(kit, "throw")).toBe(true);
    expect(fitsCombatOutfit(kit)).toBe(false);
    expect(fitsCombatOutfit({ ...kit, parts: [...base.parts, "scarf"] }, "throw")).toBe(
      false,
    );
    expect(fitsCombatOutfit({ ...kit, attachments: [] }, "throw")).toBe(false);
    expect(
      fitsCombatOutfit({ ...kit, body: body === "male" ? "female" : "male" }, "volley"),
    ).toBe(profile === "hairstyle-0f0698794a");
    expect(
      fitsCombatOutfit({ ...kit, parts: [...base.parts, "scarf"] }, "volley"),
    ).toBe(false);
    const beard = { socket: "Head", profile: "beard-long", color: "black" } as const;
    expect(fitsCombatOutfit({ ...kit, attachments: [star, beard] }, "volley")).toBe(
      body === "male",
    );
  }
});

it("keeps the high left katana clear of the paired sword and throwing arm", () => {
  const grip = { color: "gray", grip: "black" } as const;
  const katana = { ...grip, socket: "LeftStow", profile: "katana" } as const;
  const sword = { ...grip, socket: "RightStow", profile: "sword" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const base = {
    body: "female",
    hair: { profile: "hair-long", color: "black" },
    parts: ["plate", "pants", "boots"],
    attachments: [sword, katana, star],
  } as const;
  const single = { ...base, attachments: [katana, star] } as const;
  for (const look of [
    base,
    { ...base, hair: { profile: "hair-short", color: "black" } },
    { ...single, parts: ["kitsune-armor", "pants", "boots"] },
    { ...single, parts: ["leather", "skirt", "pants", "boots"] },
  ] as const) {
    expect(fitsCombatOutfit(look, "volley")).toBe(true);
    expect(fitsCombatOutfit(look, "throw")).toBe(false);
    expect(fitsCombatOutfit(look, "combat")).toBe(false);
  }
  expect(fitsCombatOutfit(single, "volley")).toBe(false);
  expect(fitsCombatOutfit({ ...base, attachments: [sword, katana] }, "volley")).toBe(
    false,
  );
});

it("allows a long-haired guard with the spear alone or opposite a knife", () => {
  const spear = {
    socket: "RightStow",
    profile: "spear",
    color: "gray",
    secondary: "silver",
    grip: "black",
  } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const look = {
    body: "male",
    hair: { profile: "hair-long", color: "black" },
    parts: ["shirt", "pants", "boots"],
  } as const;
  const dagger = { socket: "LeftStow", profile: "dagger", color: "silver" } as const;
  for (const attachments of [
    [spear, star],
    [spear, dagger, star],
  ] as const) {
    const outfit = { ...look, attachments };
    expect(fitsCombatOutfit(outfit, "volley")).toBe(true);
    expect(fitsCombatOutfit(outfit, "throw")).toBe(true);
    expect(fitsCombatOutfit(outfit, "combat")).toBe(true);
  }
  const armed: SpriteAppearance = {
    version: 1,
    body: "male",
    layers: [
      { slot: "body", profile: "body", color: "tan" },
      { slot: "HAND_1", profile: "spear", color: "silver" },
      { slot: "HAND_2", profile: "dagger", color: "gray", mirror: true },
    ],
  };
  expect(unarmedGuard(armed, "volley")).toBe(true);
  expect(unarmedGuard(armed, "stowed")).toBe(true);
  expect(unarmedGuard(armed, "bladeTarget")).toBe(false);
});

it.each([
  ["trident", "katana", "hair-short"],
  ["spear", "sickle", "hair-long"],
  ["spear", "sword", "hair-short"],
  ["spear", "fan", "hairstyle-ebae4419ab"],
  ["spear", "bow", "hair-messy"],
] as const)("seats the %s over the %s during a volley", (main, spare, profile) => {
  const appearance: SpriteAppearance = {
    version: 1,
    body: "male",
    layers: [
      { slot: "body", profile: "body", color: "tan" },
      { slot: "HAND_1", profile: main, color: "gray" },
      { slot: "HAND_2", profile: spare, color: "blue", mirror: true },
      { slot: "THROWN", profile: "shuriken", color: "gray" },
    ],
  };
  const attachments = wornFittedAttachments(appearance);
  const mounted = volleyStraps(attachments, profile);
  expect(mounted).toEqual(
    attachments.map((item) =>
      item.socket === "RightStow"
        ? { ...item, socket: "LeftStow" }
        : item.socket === "LeftStow"
          ? { ...item, socket: "RightStow" }
          : item,
    ),
  );
  expect(volleyStraps(mounted, profile)).toBe(mounted);
  expect(attachments.find((item) => item.socket === "RightStow")?.profile).toBe(main);
  expect(unarmedGuard(appearance, "volley")).toBe(true);
  expect(unarmedGuard(appearance, "stowed")).toBe(main === "spear" && spare !== "bow");
  const look = {
    body: "male",
    hair: { profile, color: "red" },
    parts: [spare === "fan" ? "kitsune-armor" : "plate", "pants", "boots"],
    attachments,
  } as const;
  expect(fitsCombatOutfit(look, "volley")).toBe(true);
  expect(fitsCombatOutfit(look, "throw")).toBe(spare === "sickle" || spare === "sword");
});

it("keeps the lone fork and bow above their respective cuffs", () => {
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const gear = {
    socket: "RightStow",
    color: "red",
    secondary: "gold",
    grip: "black",
  } as const;
  for (const [profile, cut] of [
    ["trident", "hair-short"],
    ["bow", "hairstyle-ebae4419ab"],
  ] as const) {
    const look = {
      body: "male",
      hair: { profile: cut, color: "black" },
      parts: ["kitsune-armor", "pants", "boots", "armarmour"],
      attachments: [{ ...gear, profile }, star],
    } as const;
    expect(volleyStraps(look.attachments, cut)[0]?.socket).toBe("LeftStow");
    expect(fitsCombatOutfit(look, "volley")).toBe(true);
    expect(fitsCombatOutfit(look, "throw")).toBe(false);
  }
  const ordinary = [{ ...gear, profile: "bow" }, star] as const;
  expect(volleyStraps(ordinary, "hair-short")).toBe(ordinary);
});

it("distinguishes guarded twin knives from volley-only polearms", () => {
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const gear = { color: "gray", grip: "black", secondary: "gold" } as const;
  for (const [main, spare, guard] of [
    ["paired-daggers", "spear", true],
    ["sword", "paired-daggers", true],
    ["sword", "weapon-a40f5c2bc7", false],
    ["katana", "trident", false],
  ] as const) {
    const appearance: SpriteAppearance = {
      version: 1,
      body: "male",
      layers: [
        { slot: "body", profile: "body", color: "tan" },
        { slot: "HAND_1", profile: main, color: "gray" },
        { slot: "HAND_2", profile: spare, color: "gray", mirror: true },
      ],
    };
    const look = {
      body: "male",
      parts: ["plate", "pants", "footarmour"],
      hair: { profile: "hair-short", color: "black" },
      attachments: [
        star,
        { ...gear, socket: "RightStow", profile: main },
        { ...gear, socket: "LeftStow", profile: spare },
      ],
    } as const;
    expect(unarmedGuard(appearance, "volley")).toBe(true);
    expect(unarmedGuard(appearance, "stowed")).toBe(guard);
    expect(fitsCombatOutfit(look, "volley")).toBe(true);
    expect(fitsCombatOutfit(look, "throw")).toBe(guard);
    expect(fitsCombatOutfit(look, "combat")).toBe(guard);
  }
  const trident = { ...gear, profile: "trident", socket: "LeftStow" } as const;
  const base = {
    body: "male",
    parts: ["plate", "pants", "footarmour"],
    hair: { profile: "hair-short", color: "black" },
  } as const;
  expect(fitsCombatOutfit({ ...base, attachments: [star, trident] }, "volley")).toBe(
    false,
  );
  expect(
    fitsCombatOutfit(
      { ...base, attachments: [star, { ...trident, socket: "RightStow" }] },
      "volley",
    ),
  ).toBe(false);
});

it("keeps the hood and scarf clear of the stowed katana during volleys", () => {
  const grip = { color: "gray", grip: "black", secondary: "gold" } as const;
  const katana = { ...grip, socket: "RightStow", profile: "katana" } as const;
  const whip = { ...grip, socket: "LeftStow", profile: "whip" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const hood = { socket: "Head", profile: "hood-horned", color: "black" } as const;
  const crown = {
    socket: "Head",
    profile: "crown",
    color: "gold",
    fit: "hood-horned",
  } as const;
  const leather = {
    body: "male",
    parts: ["leather", "pants", "skirt", "boots"],
    hair: null,
    attachments: [star, katana, whip, hood, crown],
  } as const;
  const plate = {
    body: "male",
    parts: ["plate", "pants", "footarmour", "scarf", "bracelet"],
    hair: { profile: "hair-short", color: "black" },
    attachments: [star, katana, whip],
  } as const;
  for (const outfit of [leather, plate]) {
    expect(fitsCombatOutfit(outfit, "volley")).toBe(true);
    expect(fitsCombatOutfit(outfit, "combat")).toBe(false);
    expect(fitsCombatOutfit(outfit, "throw")).toBe(false);
  }
  expect(
    fitsCombatOutfit(
      { ...leather, attachments: [star, katana, whip, crown] },
      "volley",
    ),
  ).toBe(false);
  expect(fitsCombatOutfit({ ...plate, attachments: [star, katana] }, "volley")).toBe(
    false,
  );
});

it("checks a bow and katana against both the resolved straps and covered sleeves", () => {
  const gear = { color: "silver", secondary: "gold", grip: "black" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const bow = { ...gear, socket: "RightStow", profile: "bow" } as const;
  const katana = { ...gear, socket: "LeftStow", profile: "katana" } as const;
  const hood = { socket: "Head", profile: "hood-horned", color: "black" } as const;
  const look = {
    body: "female",
    parts: ["pants", "boots", "skirt", "leather"],
    hair: null,
    attachments: [star, bow, katana, hood],
  } as const;
  expect(fitsCombatOutfit(look, "volley")).toBe(true);
  expect(fitsCombatOutfit(look, "throw")).toBe(false);
  expect(fitsCombatOutfit(look, "combat")).toBe(false);
  expect(
    fitsCombatOutfit({ ...look, parts: [...look.parts, "armarmour"] }, "volley"),
  ).toBe(false);
  expect(
    fitsCombatOutfit({ ...look, attachments: [star, bow, katana] }, "volley"),
  ).toBe(false);
  const source: SpriteAppearance = {
    version: 1,
    body: "female",
    layers: [
      { slot: "body", profile: "body", color: "tan" },
      { slot: "HAND_1", profile: "katana", color: "gray" },
      { slot: "HAND_2", profile: "bow", color: "black", mirror: true },
    ],
  };
  expect(unarmedGuard(source, "volley")).toBe(true);
  expect(unarmedGuard(source, "stowed")).toBe(false);
  expect(
    unarmedGuard(
      {
        ...source,
        layers: [...source.layers, { slot: "HEAD", profile: "crown", color: "gold" }],
      },
      "volley",
    ),
  ).toBe(false);
});

it("keeps the folded brim on its cleared armoured volleys", () => {
  const grip = { color: "red", grip: "brown", secondary: "gold" } as const;
  const hat = { socket: "Head", profile: "wide-hat", color: "blue" } as const;
  const crown = {
    socket: "Head",
    profile: "crown",
    fit: "wide-hat",
    color: "gold",
  } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const bow = { ...grip, socket: "RightStow", profile: "bow" } as const;
  const axe = { ...grip, socket: "LeftStow", profile: "axe" } as const;
  const blade = { ...grip, socket: "LeftStow", profile: "katana" } as const;
  const plate = {
    body: "male",
    hair: null,
    parts: ["plate", "pants", "boots"],
  } as const;
  const pair = { ...plate, attachments: [hat, star, bow, blade] } as const;
  const shield = {
    ...grip,
    trim: "gold",
    socket: "RightForeArm",
    profile: "shield",
  } as const;
  const guarded = { ...plate, attachments: [hat, crown, shield, axe] } as const;
  expect(fitsCombatOutfit(guarded, "combat")).toBe(true);
  expect(fitsCombatOutfit(guarded, "throw")).toBe(false);
  const armoured = {
    ...plate,
    parts: ["plate", "pants", "legarmour", "footarmour"],
    attachments: [hat, bow, blade],
  } as const;
  expect(fitsCombatOutfit(armoured)).toBe(true);
  expect(
    fitsCombatOutfit({ ...armoured, attachments: [hat, bow, blade, shield] }),
  ).toBe(false);
  expect(fitsCombatOutfit({ ...guarded, attachments: [hat, bow, blade] })).toBe(false);
  expect(fitsCombatOutfit({ ...guarded, attachments: [hat, crown, axe] })).toBe(false);
  expect(fitsCombatOutfit(pair, "volley")).toBe(true);
  expect(
    fitsCombatOutfit({ ...plate, attachments: [crown, star, axe, hat] }, "volley"),
  ).toBe(true);
  expect(
    fitsCombatOutfit({ ...plate, attachments: [crown, star, axe] }, "volley"),
  ).toBe(false);
  expect(
    fitsCombatOutfit({ ...pair, attachments: [...pair.attachments, crown] }, "volley"),
  ).toBe(false);
  expect(
    fitsCombatOutfit(
      { ...pair, hair: { profile: "hair-short", color: "brown" } },
      "volley",
    ),
  ).toBe(false);
  expect(fitsCombatOutfit({ ...pair, body: "female" }, "volley")).toBe(false);
  expect(
    fitsCombatOutfit({ ...pair, parts: ["shirt", "pants", "boots"] }, "volley"),
  ).toBe(false);
  expect(fitsCombatOutfit(pair, "throw")).toBe(false);
  expect(fitsCombatOutfit(pair, "combat")).toBe(false);
});

it("keeps the raised waist wrap clear of a single stowed blade during volleys", () => {
  const grip = { color: "black", secondary: "gold", grip: "brown" } as const;
  const katana = { ...grip, socket: "LeftStow", profile: "katana" } as const;
  const sword = { ...grip, socket: "RightStow", profile: "sword" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "black" } as const;
  const look = {
    body: "male",
    hair: { profile: "hair-short", color: "black" },
    parts: ["shirt", "pants", "sandals", "sash", "legarmour", "armarmour"],
    attachments: [katana, { ...star, profile: "weapon-c8b41947d7" }],
  } as const;
  expect(fitsCombatOutfit(look, "volley")).toBe(true);
  expect(
    fitsCombatOutfit(
      {
        ...look,
        parts: ["plate", "pants", "sash", "footarmour"],
        attachments: [sword, star],
      },
      "volley",
    ),
  ).toBe(true);
  expect(fitsCombatOutfit(look)).toBe(false);
  expect(fitsCombatOutfit(look, "throw")).toBe(true);
  expect(fitsCombatOutfit({ ...look, body: "female" }, "volley")).toBe(false);
  expect(
    fitsCombatOutfit({ ...look, attachments: [sword, katana, star] }, "volley"),
  ).toBe(false);
  expect(fitsCombatOutfit({ ...look, parts: [...look.parts, "belt"] }, "volley")).toBe(
    false,
  );
});

it("allows only measured hooded volley carriers while the mantle can gather", () => {
  const grip = { color: "black", secondary: "gold", grip: "brown" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "black" } as const;
  const hood = {
    socket: "Head",
    profile: "hood",
    color: "black",
    secondary: "blue",
  } as const;
  const sickle = { ...grip, socket: "LeftStow", profile: "sickle" } as const;
  const whip = { ...grip, socket: "RightStow", profile: "whip" } as const;
  const bow = { ...grip, socket: "ReplicaStow", profile: "bow" } as const;
  const base = {
    body: "male",
    parts: ["shirt", "pants", "boots", "hooded-cloak"],
    hair: null,
    attachments: [star, hood, sickle],
  } as const;
  const band = { ...hood, profile: "headband" } as const;
  const beard = { ...hood, profile: "beard-long" } as const;
  expect(fitsCombatOutfit({ ...base, attachments: [hood, band, sickle] })).toBe(true);
  expect(fitsCombatOutfit({ ...base, attachments: [hood, beard, sickle] })).toBe(false);
  expect(fitsCombatOutfit({ ...base, attachments: [hood, whip, sickle] })).toBe(false);
  expect(fitsCombatOutfit(base, "volley")).toBe(true);
  expect(
    fitsCombatOutfit({ ...base, attachments: [star, hood, sickle, whip] }, "volley"),
  ).toBe(true);
  expect(
    fitsCombatOutfit({ ...base, attachments: [star, hood, whip, bow] }, "volley"),
  ).toBe(true);
  expect(
    fitsCombatOutfit(
      { ...base, attachments: [star, hood, { ...sickle, profile: "sword" }] },
      "volley",
    ),
  ).toBe(false);
  expect(fitsCombatOutfit({ ...base, attachments: [star, sickle] }, "volley")).toBe(
    false,
  );
  expect(fitsCombatOutfit({ ...base, body: "female" }, "volley")).toBe(false);
  expect(fitsCombatOutfit(base, "combat")).toBe(false);
  expect(fitsCombatOutfit(base, "throw")).toBe(false);
  expect(fitsCombatOutfit(base, "drawn")).toBe(false);
});

it("keeps the short blade under the casting elbow without changing either grip's dye", () => {
  const appearance: SpriteAppearance = {
    version: 1,
    body: "female",
    layers: [
      { slot: "body", profile: "body", color: "olive" },
      { slot: "HAND_1", profile: "katana", color: "black" },
      { slot: "HAND_2", profile: "dagger", color: "blue", mirror: true },
    ],
  };
  expect(unarmedGuard(appearance, "volley")).toBe(true);
  expect(unarmedGuard(appearance, "stowed")).toBe(false);
  const blade = { socket: "RightStow", profile: "katana", color: "black" } as const;
  const dagger = { socket: "LeftStow", profile: "dagger", color: "blue" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "gold" } as const;
  const crown = {
    socket: "Head",
    profile: "crown",
    color: "gold",
    fit: "ordinary",
  } as const;
  const look = {
    body: "female",
    parts: ["shirt", "pants", "sandals"],
    hair: { profile: "hair-ponytail", color: "brown" },
    attachments: [blade, dagger, star, crown],
  } as const;
  const mounted = volleyStraps(look.attachments, look.hair.profile, look.body);
  expect(mounted).toEqual([
    { ...blade, socket: "LeftStow" },
    { ...dagger, socket: "RightStow" },
    star,
    crown,
  ]);
  expect(volleyStraps(mounted, look.hair.profile, look.body)).toBe(mounted);
  expect(fitsCombatOutfit(look, "volley")).toBe(true);
  expect(fitsCombatOutfit({ ...look, attachments: mounted }, "volley")).toBe(true);
  expect(fitsCombatOutfit(look, "combat")).toBe(false);
  expect(fitsCombatOutfit(look, "throw")).toBe(false);
  expect(
    fitsCombatOutfit(
      { ...look, hair: { profile: "hair-long", color: "brown" } },
      "volley",
    ),
  ).toBe(false);
});

it("limits twin light katanas to the measured collar, brim and kunai", () => {
  const left = { socket: "LeftStow", profile: "katana", color: "blue" } as const;
  const right = { ...left, socket: "RightStow", color: "red" } as const;
  const kunai = {
    socket: "Hips",
    profile: "weapon-c8b41947d7",
    color: "gold",
  } as const;
  const hat = { socket: "Head", profile: "wide-hat", color: "gold" } as const;
  const fitted = {
    body: "female",
    parts: ["shirt", "pants", "sandals"],
    hair: { profile: "hairstyle-f445bebee2", color: "black" },
    attachments: [left, right, kunai],
  } as const;
  const armoured = {
    body: "female",
    parts: ["kitsune-armor", "pants", "sandals"],
    hair: null,
    attachments: [left, right, kunai, hat],
  } as const;
  expect(fitsCombatOutfit(fitted, "volley")).toBe(true);
  expect(fitsCombatOutfit(armoured, "volley")).toBe(true);
  expect(
    fitsCombatOutfit({ ...armoured, attachments: fitted.attachments }, "volley"),
  ).toBe(false);
  for (const look of [fitted, armoured]) {
    expect(fitsCombatOutfit(look, "combat")).toBe(false);
    expect(fitsCombatOutfit(look, "throw")).toBe(true);
    expect(
      fitsCombatOutfit({ ...look, parts: [...look.parts, "armarmour"] }, "volley"),
    ).toBe(false);
    expect(
      fitsCombatOutfit(
        { ...look, attachments: [left, right, { ...kunai, profile: "shuriken" }] },
        "volley",
      ),
    ).toBe(false);
  }
});

it("keeps the throwing strap clear of the loose tail without moving any paired grips", () => {
  const dagger = { socket: "LeftStow", profile: "dagger", color: "red" } as const;
  const bow = {
    socket: "RightStow",
    profile: "bow",
    color: "brown",
    grip: "black",
    secondary: "gold",
  } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "silver" } as const;
  for (const [body, profile, gear, side] of [
    ["male", "hairstyle-fc1d81d2e1", dagger, "RightStow"],
    ["female", "hair-braid", dagger, "RightStow"],
    ["male", "hairstyle-d9e536d1a4", bow, "LeftStow"],
  ] as const) {
    const look = {
      body,
      hair: { profile, color: "black" },
      parts: ["shirt", "pants", "boots"],
      attachments: [gear, star],
    } as const;
    const mounted = volleyStraps(look.attachments, profile, body);
    expect(mounted).toEqual([{ ...gear, socket: side }, star]);
    expect(volleyStraps(mounted, profile, body)).toBe(mounted);
    expect(fitsCombatOutfit(look, "volley")).toBe(true);
    expect(fitsCombatOutfit({ ...look, attachments: mounted }, "volley")).toBe(true);
    expect(fitsCombatOutfit(look, "throw")).toBe(false);
    const pair = [bow, dagger, star] as const;
    expect(volleyStraps(pair, profile, body)).toBe(pair);
  }
  const loose = {
    body: "male",
    hair: { profile: "hairstyle-0f0698794a", color: "white" },
    parts: ["shirt", "pants", "sandals", "armarmour"],
    attachments: [star],
  } as const;
  expect(fitsCombatOutfit(loose, "volley")).toBe(true);
  expect(fitsCombatOutfit(loose, "combat")).toBe(false);
  const beard = { socket: "Head", profile: "beard-long", color: "black" } as const;
  expect(fitsCombatOutfit({ ...loose, attachments: [star, beard] }, "volley")).toBe(
    false,
  );
  expect(fitsCombatOutfit({ ...loose, attachments: [star, dagger] }, "volley")).toBe(
    false,
  );
});

it("keeps the light sword across the coil only under the folded hat", () => {
  const grip = { color: "black", secondary: "gold", grip: "brown" } as const;
  const sword = { ...grip, socket: "RightStow", profile: "sword" } as const;
  const coil = { ...grip, socket: "LeftStow", profile: "whip" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const hat = { socket: "Head", profile: "wide-hat", color: "gold" } as const;
  const look = {
    body: "male",
    hair: null,
    parts: ["shirt", "pants", "sandals", "gem"],
    attachments: [sword, coil, star, hat],
  } as const;
  const shield = {
    ...grip,
    trim: "gold",
    socket: "RightForeArm",
    profile: "shield",
  } as const;
  const mirror = {
    ...grip,
    trim: "gold",
    socket: "LeftForeArm",
    profile: "weapon-f08fab6aa1",
  } as const;
  const guard = { ...look, attachments: [sword, coil, hat, shield, mirror] } as const;
  expect(fitsCombatOutfit(guard, "combat")).toBe(true);
  expect(fitsCombatOutfit(guard, "throw")).toBe(false);
  expect(fitsCombatOutfit({ ...guard, parts: [...guard.parts, "armarmour"] })).toBe(
    false,
  );
  expect(fitsCombatOutfit(look, "volley")).toBe(true);
  expect(fitsCombatOutfit(look, "throw")).toBe(false);
  expect(
    fitsCombatOutfit({ ...look, parts: [...look.parts, "armarmour"] }, "volley"),
  ).toBe(false);
  expect(fitsCombatOutfit({ ...look, attachments: [sword, hat, star] }, "volley")).toBe(
    false,
  );
});

it("reserves the belt clasp under the hood for the coil and straight sword", () => {
  const grip = { color: "black", secondary: "gold", grip: "brown" } as const;
  const sword = { ...grip, socket: "LeftStow", profile: "sword" } as const;
  const coil = { ...grip, socket: "RightStow", profile: "whip" } as const;
  const bow = { ...coil, profile: "bow" } as const;
  const fan = { ...coil, profile: "fan" } as const;
  const replica = { ...bow, socket: "ReplicaStow" } as const;
  const kunai = {
    socket: "Hips",
    profile: "weapon-c8b41947d7",
    color: "gray",
  } as const;
  const hood = { socket: "Head", profile: "hood-horned", color: "gray" } as const;
  const look = {
    body: "female",
    hair: null,
    parts: ["leather", "pants", "belt", "skirt", "boots"],
    attachments: [sword, hood, kunai],
  } as const;
  for (const main of [coil, bow, fan]) {
    const plain = { ...look, attachments: [...look.attachments, main] };
    const clasp = { ...look, attachments: [...plain.attachments, replica] };
    expect(fitsCombatOutfit(plain, "volley")).toBe(main !== coil);
    expect(fitsCombatOutfit(clasp, "volley")).toBe(main === coil);
    expect(fitsCombatOutfit(plain, "combat")).toBe(false);
    expect(fitsCombatOutfit(clasp, "throw")).toBe(false);
  }
  expect(
    fitsCombatOutfit({ ...look, attachments: [coil, sword, replica, kunai] }, "volley"),
  ).toBe(false);
  const saved: SpriteAppearance = {
    version: 1,
    body: "female",
    layers: [
      { slot: "body", profile: "body", color: "black" },
      { slot: "HAND_1", profile: "whip", color: "gold" },
      { slot: "HAND_2", profile: "sword", mirror: true, color: "gray" },
    ],
  };
  expect(unarmedGuard(saved, "volley")).toBe(true);
  expect(unarmedGuard(saved, "stowed")).toBe(false);
});

it("keeps the flail on the measured belt and shoulder mounts", () => {
  const grip = { color: "gray", secondary: "brown", grip: "black" } as const;
  const left = { ...grip, socket: "LeftStow", profile: "flail" } as const;
  const right = { ...left, socket: "RightStow" } as const;
  const whip = { ...left, profile: "whip" } as const;
  const sickle = { ...left, profile: "sickle" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const kunai = { ...star, profile: "weapon-c8b41947d7" } as const;
  const helmet = {
    socket: "Head",
    profile: "helmet-horned",
    color: "gray",
    secondary: "gold",
  } as const;
  const hood = { ...helmet, profile: "hood-horned" } as const;
  const plate = {
    body: "male",
    hair: { profile: "hair-short", color: "black" },
    parts: ["pants", "plate", "belt", "footarmour", "legarmour"],
  } as const;
  const skirt = {
    body: "male",
    hair: null,
    parts: ["pants", "leather", "skirt", "boots"],
  } as const;
  const pair = {
    body: "female",
    hair: null,
    parts: ["pants", "leather", "skirt", "footarmour", "belt"],
  } as const;
  for (const outfit of [
    { ...plate, attachments: [left, kunai] },
    { ...plate, attachments: [right, whip, star] },
    { ...skirt, attachments: [helmet, right, sickle, star] },
    { ...pair, attachments: [hood, right, left, kunai] },
  ] as const) {
    expect(fitsCombatOutfit(outfit, "volley")).toBe(true);
    for (const action of ["combat", "drawn", "throw"] as const)
      expect(fitsCombatOutfit(outfit, action)).toBe(
        action === "drawn"
          ? outfit.attachments.some((item) => item === right)
          : action === "throw" &&
              outfit.attachments.some((item) => item.profile === "weapon-c8b41947d7"),
      );
  }
  expect(
    fitsCombatOutfit({ ...plate, attachments: [right, sickle, star] }, "volley"),
  ).toBe(false);
  expect(
    fitsCombatOutfit({ ...pair, attachments: [helmet, right, left, kunai] }, "volley"),
  ).toBe(false);
  const saved: SpriteAppearance = {
    version: 1,
    body: "female",
    layers: [
      { slot: "body", profile: "body", color: "black" },
      { slot: "HAND_1", profile: "flail", color: "gold" },
      { slot: "HAND_2", profile: "flail", color: "gray", mirror: true },
    ],
  };
  expect(unarmedGuard(saved, "volley")).toBe(true);
  expect(unarmedGuard(saved, "stowed")).toBe(false);
});

it("puts the curved sheath outside a straight blade for a volley", () => {
  const katana = { socket: "RightStow", profile: "katana", color: "red" } as const;
  const sword = { socket: "LeftStow", profile: "sword", color: "blue" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const look = {
    body: "female",
    hair: { profile: "hair-long", color: "black" },
    parts: ["kitsune-armor", "pants", "belt", "footarmour", "legarmour"],
    attachments: [katana, sword, star],
  } as const;
  const mounted = volleyStraps(look.attachments, look.hair.profile, look.body);
  expect(mounted).toEqual([
    { ...katana, socket: "LeftStow" },
    { ...sword, socket: "RightStow" },
    star,
  ]);
  expect(volleyStraps(mounted, look.hair.profile, look.body)).toBe(mounted);
  expect(fitsCombatOutfit(look, "volley")).toBe(true);
  expect(
    fitsCombatOutfit({ ...look, parts: [...look.parts, "armarmour"] }, "volley"),
  ).toBe(false);
  expect(fitsCombatOutfit(look, "combat")).toBe(false);
  const armed: SpriteAppearance = {
    version: 1,
    body: "female",
    layers: [
      { slot: "body", profile: "body", color: "tan" },
      { slot: "hair", profile: "hair-long", color: "black" },
      { slot: "HAND_1", profile: "katana", color: "red" },
      { slot: "HAND_2", profile: "sword", mirror: true, color: "blue" },
    ],
  };
  expect(unarmedGuard(armed, "volley")).toBe(true);
  expect(unarmedGuard(armed, "stowed")).toBe(false);
});

it("clears the hood and sleeves before releasing a katana past the shield", () => {
  const katana = { socket: "LeftStow", profile: "katana", color: "black" } as const;
  const spear = {
    socket: "RightStow",
    profile: "spear",
    color: "gray",
    secondary: "gold",
    grip: "black",
  } as const;
  const shield = {
    socket: "RightForeArm",
    profile: "shield",
    color: "silver",
    secondary: "gold",
    grip: "black",
    trim: "gold",
  } as const;
  const attachments = [
    katana,
    { socket: "Head", profile: "hood-horned", color: "brown" },
    { socket: "Hips", profile: "weapon-c8b41947d7", color: "gold" },
  ] as const;
  const skirt = ["pants", "belt", "skirt", "boots"] as const;
  const plate = {
    body: "female",
    hair: null,
    parts: [...skirt, "plate", "armarmour"],
    attachments,
  } as const;
  const paired = {
    ...plate,
    parts: [...skirt, "leather"],
    attachments: [...attachments, spear, shield],
  } as const;
  for (const outfit of [plate, paired]) {
    expect(fitsCombatOutfit(outfit, "volley")).toBe(true);
    expect(fitsCombatOutfit(outfit, "throw")).toBe(outfit === plate);
  }
  expect(
    fitsCombatOutfit({ ...plate, attachments: paired.attachments }, "volley"),
  ).toBe(false);
  expect(
    fitsCombatOutfit({ ...paired, parts: [...paired.parts, "armarmour"] }, "volley"),
  ).toBe(false);
});

it("keeps the throwing dagger on armoured belts with a clear roll path", () => {
  const grip = { color: "blue", secondary: "gold", grip: "brown" } as const;
  const dagger = { ...grip, socket: "Hips", profile: "dagger" } as const;
  const hood = { socket: "Head", profile: "hood-horned", color: "brown" } as const;
  const blade = { ...grip, socket: "LeftStow", profile: "katana" } as const;
  const second = { ...blade, socket: "RightStow" } as const;
  const shield = {
    ...grip,
    socket: "RightForeArm",
    profile: "shield",
    trim: "black",
  } as const;
  const coil = { ...grip, socket: "RightStow", profile: "whip" } as const;
  const male = {
    body: "male",
    hair: null,
    parts: ["pants", "belt", "boots", "leather", "armarmour"],
    attachments: [hood, blade, dagger],
  } as const;
  const plate = {
    ...male,
    parts: ["pants", "skirt", "footarmour", "plate"],
    attachments: [
      { ...hood, profile: "helmet-horned" },
      second,
      { ...blade, profile: "trident" },
      dagger,
    ],
  } as const;
  const female = {
    body: "female",
    hair: null,
    parts: ["pants", "skirt", "boots", "leather"],
    attachments: [hood, blade, second, dagger],
  } as const;
  const guarded = {
    ...female,
    parts: [...female.parts, "armarmour"],
    attachments: [hood, shield, dagger],
  } as const;
  for (const outfit of [
    male,
    plate,
    female,
    guarded,
    { ...guarded, attachments: [...guarded.attachments, coil] as const },
  ]) {
    expect(fitsCombatOutfit(outfit, "volley")).toBe(true);
    expect(fitsCombatOutfit(outfit, "throw")).toBe(false);
  }
  expect(fitsCombatOutfit({ ...female, parts: guarded.parts }, "volley")).toBe(false);
  expect(
    fitsCombatOutfit({ ...guarded, attachments: [hood, coil, dagger] }, "volley"),
  ).toBe(false);
  expect(
    fitsCombatOutfit({ ...female, attachments: plate.attachments }, "volley"),
  ).toBe(false);
});

it.each([
  ["male", "axe", "sickle"],
  ["male", "axe", "spear"],
  ["male", "club", "sword"],
  ["female", "whip", "trident"],
  ["female", "sword", "trident"],
  ["female", "katana", "trident"],
] as const)(
  "checks the %s %s and %s straps separately for guard and volley",
  (body, main, spare) => {
    const appearance: SpriteAppearance = {
      version: 1,
      body,
      layers: [
        { slot: "body", profile: "body", color: "tan" },
        { slot: "HAND_2", profile: spare, color: "gray", mirror: true },
        { slot: "HAND_1", profile: main, color: "gray" },
      ],
    };
    expect(unarmedGuard(appearance, "volley")).toBe(true);
    expect(unarmedGuard(appearance, "stowed")).toBe(spare === "spear");
    expect(unarmedGuard(appearance, "bladeTarget")).toBe(false);
  },
);

it("checks the plated collar, hair and forearm beside the spare grip", () => {
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const kunai = { ...star, profile: "weapon-c8b41947d7" } as const;
  const grip = { color: "gray", secondary: "gold", grip: "black" } as const;
  const axe = { ...grip, socket: "RightStow", profile: "axe" } as const;
  const spear = { ...grip, socket: "LeftStow", profile: "spear" } as const;
  const mirror = {
    ...grip,
    socket: "LeftForeArm",
    profile: "weapon-f08fab6aa1",
    trim: "gold",
  } as const;
  const guarded = {
    body: "male",
    hair: { profile: "hair-short", color: "blue" },
    parts: ["pants", "belt", "footarmour", "legarmour", "plate"],
    attachments: [axe, spear, mirror, star],
  } as const;
  const club = {
    ...guarded,
    hair: { profile: "hair-long", color: "blue" },
    attachments: [
      { ...axe, profile: "club" },
      { ...spear, profile: "sword" },
      { socket: "Head", profile: "mask", color: "blue" },
      kunai,
    ],
  } as const;
  const scarf = {
    ...club,
    parts: [...club.parts, "scarf"],
    attachments: [axe, { ...spear, profile: "sickle" }, star],
  } as const;
  for (const outfit of [guarded, club, scarf]) {
    expect(fitsCombatOutfit(outfit, "volley")).toBe(true);
    expect(fitsCombatOutfit(outfit, "throw")).toBe(outfit === guarded);
    expect(
      fitsCombatOutfit({ ...outfit, parts: [...outfit.parts, "armarmour"] }, "volley"),
    ).toBe(false);
  }
  expect(fitsCombatOutfit({ ...scarf, parts: club.parts }, "volley")).toBe(false);
  expect(fitsCombatOutfit({ ...club, hair: guarded.hair }, "volley")).toBe(false);
  expect(
    fitsCombatOutfit({ ...guarded, attachments: [axe, spear, star] }, "volley"),
  ).toBe(false);
});

it("keeps the fork behind the horns and the saber over the armoured skirt", () => {
  const kunai = {
    socket: "Hips",
    profile: "weapon-c8b41947d7",
    color: "gray",
  } as const;
  const hood = { socket: "Head", profile: "hood-horned", color: "brown" } as const;
  const whip = {
    socket: "RightStow",
    profile: "whip",
    color: "black",
    secondary: "gray",
    grip: "blue",
  } as const;
  const fork = { ...whip, socket: "LeftStow", profile: "trident" } as const;
  const leather = {
    body: "female",
    hair: null,
    parts: ["pants", "skirt", "boots", "leather", "belt"],
    attachments: [hood, kunai, whip, fork],
  } as const;
  const plate = {
    ...leather,
    parts: ["pants", "skirt", "footarmour", "plate", "armarmour"],
    attachments: [
      hood,
      kunai,
      { ...whip, profile: "saber" },
      { socket: "Head", profile: "mask", color: "blue" },
    ],
  } as const;
  for (const outfit of [leather, plate]) {
    expect(fitsCombatOutfit(outfit, "volley")).toBe(true);
    expect(fitsCombatOutfit(outfit, "throw")).toBe(outfit === plate);
  }
  expect(fitsCombatOutfit({ ...plate, parts: leather.parts }, "volley")).toBe(false);
  expect(
    fitsCombatOutfit(
      { ...leather, attachments: [hood, kunai, { ...whip, profile: "sword" }, fork] },
      "volley",
    ),
  ).toBe(false);
});

it("checks the hem and ear height alongside the throwing belt", () => {
  const grip = { color: "black", secondary: "gold", grip: "black" } as const;
  const left = { ...grip, socket: "LeftStow", profile: "katana" } as const;
  const right = { ...left, socket: "RightStow" } as const;
  const kunai = {
    color: "black",
    socket: "Hips",
    profile: "weapon-c8b41947d7",
  } as const;
  const ears = { ...grip, socket: "Head", profile: longFoxEars } as const;
  const tail = { ...grip, socket: "Hips", profile: foxTailSkirt } as const;
  const mask = { color: "blue", socket: "Head", profile: "mask" } as const;
  const guard = {
    body: "female",
    hair: { profile: "hair-ponytail", color: "black" },
    parts: [
      "pants",
      "belt",
      "legarmour",
      "footarmour",
      "kitsune-armor",
      "armarmour",
      "beads",
    ],
    attachments: [kunai, ears, { ...mask, profile: "bandana" }],
  } as const;
  const fan = {
    ...guard,
    parts: ["belt", "skirt", "boots", "leather", "ring"],
    attachments: [kunai, ears, mask, tail, { ...right, profile: "fan" }, left],
  } as const;
  const swords = {
    ...guard,
    hair: { ...guard.hair, profile: "hair-short" },
    parts: ["belt", "skirt", "boots", "leather", "necklace"],
    attachments: [
      kunai,
      { ...ears, profile: shortFoxEars },
      { ...mask, profile: "piercing" },
      tail,
      right,
      left,
    ],
  } as const;
  const knives = {
    ...guard,
    hair: { ...guard.hair, profile: "hair-long" },
    parts: ["shirt", "shorts", "belt", "boots"],
    attachments: [
      kunai,
      mask,
      { ...ears, profile: "headband" },
      { ...tail, profile: foxTailShorts },
      { ...right, profile: "dagger" },
      { ...left, profile: "dagger" },
    ],
  } as const;
  for (const outfit of [fan, swords, knives]) {
    expect(fitsCombatOutfit(outfit, "drawn")).toBe(true);
    expect(
      fitsCombatOutfit({ ...outfit, parts: [...outfit.parts, "scarf"] }, "drawn"),
    ).toBe(false);
  }
  expect(fitsCombatOutfit({ ...fan, parts: knives.parts }, "drawn")).toBe(false);
  expect(fitsCombatOutfit({ ...knives, hair: fan.hair }, "drawn")).toBe(false);
  for (const outfit of [guard, fan, swords, knives]) {
    expect(fitsCombatOutfit(outfit, "volley")).toBe(true);
    expect(fitsCombatOutfit(outfit, "throw")).toBe(true);
    expect(
      fitsCombatOutfit({ ...outfit, parts: [...outfit.parts, "scarf"] }, "throw"),
    ).toBe(false);
    expect(
      fitsCombatOutfit({ ...outfit, parts: [...outfit.parts, "scarf"] }, "volley"),
    ).toBe(false);
  }
  expect(
    fitsCombatOutfit(
      { ...swords, attachments: [...swords.attachments, ears] },
      "volley",
    ),
  ).toBe(false);
  expect(fitsCombatOutfit({ ...fan, parts: knives.parts }, "volley")).toBe(false);
  expect(fitsCombatOutfit({ ...knives, hair: fan.hair }, "volley")).toBe(false);
});

it("limits the paired short blades to the tail mount through the volley", () => {
  const armed: SpriteAppearance = {
    version: 1,
    body: "female",
    layers: [
      { slot: "body", profile: "body", color: "tan" },
      { slot: "HAND_1", profile: "dagger", color: "gray" },
      { slot: "HAND_2", profile: "dagger", color: "gray", mirror: true },
    ],
  };
  const mounted: SpriteAppearance = {
    ...armed,
    layers: [
      ...armed.layers,
      { slot: "CHEST", profile: foxTailShorts, color: "black" },
    ],
  };
  expect(unarmedGuard(armed, "volley")).toBe(false);
  expect(unarmedGuard(mounted, "volley")).toBe(true);
  expect(unarmedGuard(mounted, "stowed")).toBe(false);
});

it("checks a cloaked blade against the belt, collar and opposite strap", () => {
  const grip = {
    color: "black",
    secondary: "gray",
    grip: "black",
    trim: "gold",
  } as const;
  const sword = { ...grip, socket: "LeftStow", profile: "sword" } as const;
  const katana = { ...grip, socket: "RightStow", profile: "katana" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const kunai = { ...star, profile: "weapon-c8b41947d7" } as const;
  const hood = { socket: "Head", profile: "hood", color: "black" } as const;
  const crown = { ...hood, profile: "crown", fit: "hood" } as const;
  const beard = { ...hood, profile: "beard-full" } as const;
  const mirror = {
    ...grip,
    socket: "LeftForeArm",
    profile: "weapon-f08fab6aa1",
  } as const;
  const shield = { ...grip, socket: "RightForeArm", profile: "shield" } as const;
  const base = {
    body: "male",
    hair: null,
    parts: ["shirt", "pants", "hooded-cloak"],
  } as const;
  const crowned = {
    ...base,
    parts: [...base.parts, "boots", "bracelet", "gem"],
    attachments: [katana, kunai, hood, beard, crown],
  } as const;
  const paired = {
    ...base,
    parts: [...base.parts, "footarmour", "belt", "necklace"],
    attachments: [sword, katana, kunai, hood, { ...hood, profile: "mask" }],
  } as const;
  const guarded = {
    ...base,
    parts: [...base.parts, "footarmour", "necklace", "beads"],
    attachments: [sword, shield, star, hood, { ...hood, profile: "headband" }],
  } as const;
  const hat = {
    ...base,
    parts: [...base.parts, "sandals", "gem"],
    attachments: [sword, shield, star, mirror, { ...hood, profile: "wide-hat" }],
  } as const;
  const archer = {
    ...base,
    parts: [...hat.parts, "legarmour"],
    attachments: [
      { ...sword, profile: "dagger" },
      hood,
      star,
      mirror,
      { ...grip, profile: "bow", socket: "ReplicaStow" },
    ],
  } as const;
  for (const look of [crowned, paired, guarded, hat, archer]) {
    const kunaiBelt = look === crowned || look === paired;
    expect(fitsCombatOutfit(look, "volley")).toBe(true);
    expect(fitsCombatOutfit(look, "throw")).toBe(kunaiBelt);
    expect(fitsCombatOutfit(look, "combat")).toBe(kunaiBelt);
    const stowed = {
      ...look,
      attachments: look.attachments.filter((item) => item.socket !== "Hips"),
    };
    expect(fitsCombatOutfit(stowed, "combat")).toBe(
      look === hat || look === archer || look === guarded,
    );
    expect(fitsCombatOutfit(stowed, "volley")).toBe(false);
    expect(fitsCombatOutfit(stowed, "throw")).toBe(false);
    expect(fitsCombatOutfit({ ...look, body: "female" }, "volley")).toBe(false);
    expect(
      fitsCombatOutfit({ ...look, parts: [...look.parts, "scarf"] }, "volley"),
    ).toBe(false);
  }
  expect(
    fitsCombatOutfit(
      {
        ...crowned,
        attachments: [katana, kunai, hood, beard, { ...crown, fit: "ordinary" }],
      },
      "volley",
    ),
  ).toBe(false);
  expect(
    fitsCombatOutfit(
      {
        ...crowned,
        attachments: [katana, { ...kunai, fit: "side" }, hood, beard, crown],
      },
      "volley",
    ),
  ).toBe(false);
  expect(fitsCombatOutfit({ ...guarded, attachments: hat.attachments }, "volley")).toBe(
    false,
  );
});

it("keeps the robe's left sheath clear of the casting sleeve and walking shield", () => {
  const grip = {
    color: "black",
    secondary: "gray",
    grip: "black",
    trim: "gold",
  } as const;
  const katana = { ...grip, socket: "LeftStow", profile: "katana" } as const;
  const robe = {
    body: "female",
    hair: null,
    parts: ["pants", "robe", "tabi", "belt", "armarmour", "necklace"],
    attachments: [
      { socket: "Head", profile: "piercing", color: "silver" },
      { socket: "Head", profile: "hood", color: "black" },
      { socket: "Head", profile: "mask", color: "purple" },
      { ...grip, socket: "RightForeArm", profile: "shield" },
      { socket: "Hips", profile: "weapon-c8b41947d7", color: "gray" },
      katana,
    ],
  } as const;
  expect(fitsCombatOutfit(robe, "volley")).toBe(true);
  expect(fitsCombatOutfit(robe, "throw")).toBe(true);
  expect(prepareCombatOutfit({ ...robe, dyes: {} }, "combat")?.throwingGuard).toBe(
    true,
  );
  expect(
    fitsCombatOutfit({ ...robe, attachments: robe.attachments.slice(1) }, "throw"),
  ).toBe(false);
  expect(fitsCombatOutfit(robe)).toBe(false);
  expect(fitsCombatOutfit({ ...robe, body: "male" }, "volley")).toBe(false);
  expect(fitsCombatOutfit({ ...robe, parts: [...robe.parts, "scarf"] }, "volley")).toBe(
    false,
  );
  expect(
    fitsCombatOutfit(
      {
        ...robe,
        attachments: [
          ...robe.attachments.slice(0, -1),
          { ...katana, socket: "RightStow" },
        ],
      },
      "volley",
    ),
  ).toBe(false);
});

it("carries the fork over the sword during the armoured volley", () => {
  const grip = {
    color: "gray",
    secondary: "gold",
    grip: "brown",
    trim: "blue",
  } as const;
  const outfit = {
    body: "female",
    hair: { profile: "hair-short", color: "black" },
    parts: ["pants", "belt", "legarmour", "footarmour", "leather", "gem"],
    attachments: [
      { ...grip, socket: "RightStow", profile: "sword" },
      { ...grip, socket: "LeftStow", profile: "trident" },
      { ...grip, socket: "RightForeArm", profile: "shield" },
      { socket: "Hips", profile: "weapon-c8b41947d7", color: "gray" },
      { socket: "Head", profile: "glasses", color: "black" },
      { socket: "Head", profile: "mask", color: "brown" },
      { socket: "Head", profile: "headband", color: "blue", secondary: "silver" },
    ],
  } as const;
  expect(fitsCombatOutfit(outfit, "volley")).toBe(true);
  expect(fitsCombatOutfit(outfit, "throw")).toBe(true);
  expect(
    fitsCombatOutfit(
      { ...outfit, hair: { profile: "hair-long", color: "black" } },
      "throw",
    ),
  ).toBe(false);
  expect(
    fitsCombatOutfit(
      { ...outfit, hair: { profile: "hair-long", color: "black" } },
      "volley",
    ),
  ).toBe(false);
  expect(
    fitsCombatOutfit({ ...outfit, parts: [...outfit.parts, "armarmour"] }, "volley"),
  ).toBe(false);
  expect(
    fitsCombatOutfit(
      {
        ...outfit,
        attachments: [
          ...outfit.attachments.slice(1),
          { ...grip, socket: "RightStow", profile: "katana" },
        ],
      },
      "volley",
    ),
  ).toBe(false);
});

it("keeps crossed katana grips clear of the long locks on a volley", () => {
  const grip = { color: "gray", secondary: "gold", grip: "brown" } as const;
  const katana = { ...grip, socket: "RightStow", profile: "katana" } as const;
  const bow = { ...grip, socket: "LeftStow", profile: "bow" } as const;
  const archer = {
    body: "female",
    hair: { profile: "hair-long", color: "black" },
    parts: ["shirt", "pants", "belt", "boots"],
    attachments: [
      katana,
      bow,
      { socket: "Hips", profile: "shuriken", color: "gray" },
      { socket: "Head", profile: "glasses", color: "black" },
      { socket: "Head", profile: "crown", color: "gold", fit: "ordinary" },
    ],
  } as const;
  const fork = {
    body: "female",
    hair: { profile: "hairstyle-1cfcf00a94", color: "black" },
    parts: ["shirt", "pants", "sandals"],
    attachments: [
      katana,
      { ...bow, profile: "trident" },
      { ...grip, socket: "Hips", profile: "dagger" },
      { socket: "Head", profile: "mask", color: "black" },
    ],
  } as const;
  const mounted = volleyStraps(archer.attachments, archer.hair.profile, archer.body);
  expect(mounted[0]).toEqual({ ...katana, socket: "LeftStow" });
  expect(mounted[1]).toEqual({ ...bow, socket: "RightStow" });
  expect(volleyStraps(mounted, archer.hair.profile, archer.body)).toBe(mounted);
  for (const outfit of [archer, fork]) {
    expect(fitsCombatOutfit(outfit, "volley")).toBe(true);
    expect(fitsCombatOutfit(outfit, "throw")).toBe(false);
    expect(
      fitsCombatOutfit(
        { ...outfit, hair: { profile: "hair-short", color: "black" } },
        "volley",
      ),
    ).toBe(false);
    expect(
      fitsCombatOutfit({ ...outfit, parts: [...outfit.parts, "armarmour"] }, "volley"),
    ).toBe(false);
  }
});

it("keeps the bow outside the tail and the coil outside the cloak", () => {
  const grip = { color: "gray", secondary: "gold", grip: "black" } as const;
  const archer = {
    body: "female",
    hair: { profile: "hair-ponytail", color: "black" },
    parts: ["shirt", "pants", "sandals", "belt", "scarf"],
    attachments: [
      { ...grip, socket: "RightStow", profile: "dagger" },
      { ...grip, socket: "LeftStow", profile: "bow" },
      { ...grip, socket: "Head", profile: longFoxEars },
      { ...grip, socket: "Hips", profile: foxTailPants },
      { socket: "Head", profile: "piercing", color: "gray" },
      { socket: "Head", profile: "mask", color: "black" },
      { socket: "Hips", profile: "weapon-c8b41947d7", color: "gold" },
    ],
  } as const;
  const cloak = {
    body: "female",
    hair: null,
    parts: ["shirt", "pants", "belt", "legarmour", "boots", "hooded-cloak"],
    attachments: [
      { ...grip, socket: "RightStow", profile: "whip" },
      { ...grip, socket: "LeftStow", profile: "sickle" },
      { ...grip, socket: "RightForeArm", profile: "shield", trim: "gold" },
      { ...grip, socket: "Head", profile: "hood" },
      { socket: "Head", profile: "glasses", color: "gray" },
      { socket: "Head", profile: "crown", color: "gold", fit: "hood" },
      { socket: "Hips", profile: "shuriken", color: "gray" },
    ],
  } as const;
  const swapped = volleyStraps(archer.attachments, archer.hair.profile, archer.body);
  expect(swapped[0]?.socket).toBe("LeftStow");
  expect(volleyStraps(swapped, archer.hair.profile, archer.body)).toBe(swapped);
  const emptyBelt = {
    ...cloak,
    attachments: cloak.attachments.filter((part) => part.socket !== "Hips"),
  };
  expect(fitsCombatOutfit(emptyBelt, "drawn")).toBe(true);
  expect(fitsCombatOutfit(cloak, "drawn")).toBe(false);
  const knife = { ...archer, dyes: {} };
  expect(prepareCombatOutfit(knife, "combat")?.attachments).toEqual(swapped);
  expect(prepareCombatOutfit(knife, "throw")?.attachments).toEqual(swapped);
  expect(prepareCombatOutfit(knife, "drawn")?.attachments).toEqual(archer.attachments);
  expect(fitsBladePair("female", "dagger", "bow", "battle", archer.attachments)).toBe(
    true,
  );
  for (const profile of [longFoxEars, foxTailPants, "weapon-c8b41947d7"]) {
    const attachments = archer.attachments.filter((part) => part.profile !== profile);
    expect(fitsBladePair("female", "dagger", "bow", "battle", attachments)).toBe(false);
    expect(prepareCombatOutfit({ ...knife, attachments }, "drawn")).toBeUndefined();
  }
  expect(
    fitsCombatOutfit(
      { ...emptyBelt, parts: [...emptyBelt.parts, "armarmour"] },
      "drawn",
    ),
  ).toBe(false);
  expect(fitsCombatOutfit(archer, "throw")).toBe(true);
  expect(fitsCombatOutfit(cloak, "throw")).toBe(false);
  for (const look of [archer, cloak]) {
    expect(fitsCombatOutfit(look, "volley")).toBe(true);
    expect(
      fitsCombatOutfit({ ...look, parts: [...look.parts, "armarmour"] }, "volley"),
    ).toBe(false);
    expect(
      fitsCombatOutfit({ ...look, attachments: look.attachments.slice(1) }, "volley"),
    ).toBe(false);
  }
});

it("requires the split skirt and horned helmet for the dagger with a spare katana", () => {
  const grip = { color: "gray", secondary: "gold", grip: "black" } as const;
  const outfit = {
    body: "male",
    hair: null,
    parts: ["pants", "skirt", "boots", "leather", "necklace"],
    attachments: [
      { ...grip, socket: "RightStow", profile: "dagger" },
      { ...grip, socket: "LeftStow", profile: "katana" },
      { ...grip, socket: "Head", profile: "helmet-horned" },
      { socket: "Head", profile: "mask", color: "black" },
      { socket: "Hips", profile: "weapon-c8b41947d7", color: "gold" },
    ],
    dyes: {},
  } as const;
  expect(fitsBladePair("male", "dagger", "katana", "battle", outfit.attachments)).toBe(
    true,
  );
  expect(fitsBladePair("male", "dagger", "katana", "ambush", outfit.attachments)).toBe(
    false,
  );
  expect(prepareCombatOutfit(outfit, "drawn")?.attachments).toEqual(outfit.attachments);
  expect(
    fitsCombatOutfit(
      { ...outfit, parts: outfit.parts.filter((p) => p !== "skirt") },
      "drawn",
    ),
  ).toBe(false);
  for (const profile of ["helmet-horned", "mask", "weapon-c8b41947d7"]) {
    const attachments = outfit.attachments.filter((part) => part.profile !== profile);
    expect(fitsBladePair("male", "dagger", "katana", "battle", attachments)).toBe(
      false,
    );
    expect(prepareCombatOutfit({ ...outfit, attachments }, "drawn")).toBeUndefined();
  }
});

it("requires a matching tail on the paired katana carrier for a cut or volley", () => {
  const grip = { color: "gray", secondary: "gold", grip: "black" } as const;
  const look = {
    body: "male",
    hair: { profile: "hair-ponytail", color: "gray" },
    parts: ["pants", "belt", "footarmour", "plate", "necklace"],
    attachments: [
      { ...grip, socket: "RightStow", profile: "katana" },
      { ...grip, socket: "LeftStow", profile: "katana" },
      { ...grip, socket: "Head", profile: longFoxEars },
      { ...grip, socket: "Hips", profile: foxTailPants },
      { socket: "Hips", profile: "weapon-c8b41947d7", color: "red" },
      { socket: "Head", profile: "mask", color: "purple" },
    ],
  } as const;
  expect(fitsCombatOutfit(look, "volley")).toBe(true);
  expect(fitsCombatOutfit(look, "drawn")).toBe(true);
  expect(
    fitsCombatOutfit({ ...look, attachments: look.attachments.slice(0, -1) }, "drawn"),
  ).toBe(false);
  expect(fitsCombatOutfit(look, "throw")).toBe(true);
  expect(fitsCombatOutfit({ ...look, body: "female" }, "throw")).toBe(false);
  expect(fitsCombatOutfit({ ...look, body: "female" }, "volley")).toBe(false);
  expect(
    fitsCombatOutfit({ ...look, parts: [...look.parts, "armarmour"] }, "volley"),
  ).toBe(false);
  expect(
    fitsCombatOutfit({ ...look, attachments: look.attachments.slice(0, -1) }, "volley"),
  ).toBe(false);
});

it.each([
  ["female", "hachiwara", "bow", "hair-short", false],
  ["female", "bow", "hachiwara", "hair-long", true],
  ["female", "dagger", "hachiwara", "hair-long", false],
  ["male", "hachiwara", "dagger", "hairstyle-94444cd664", true],
  ["male", "sword", "hachiwara", "hair-short", true],
] as const)(
  "checks the %s guard and volley straps for %s with %s",
  (body, main, spare, profile, canGuard) => {
    const appearance: SpriteAppearance = {
      version: 1,
      body,
      layers: [
        { slot: "body", profile: "body", color: "tan" },
        { slot: "HAND_1", profile: main, color: "silver" },
        { slot: "HAND_2", profile: spare, color: "gray", mirror: true },
        { slot: "THROWN", profile: "shuriken", color: "gray" },
      ],
    };
    const attachments = wornFittedAttachments(appearance);
    const mounted = volleyStraps(attachments, profile, body);
    expect(volleyStraps(mounted, profile, body)).toBe(mounted);
    const right = mounted.find((item) => item.socket === "RightStow");
    expect(right?.profile).toBe(spare === "bow" ? spare : main);
    expect(right?.color).toBe(spare === "bow" ? "gray" : "silver");
    expect(unarmedGuard(appearance, "volley")).toBe(true);
    expect(unarmedGuard(appearance, "stowed")).toBe(canGuard);
    const look = {
      body,
      hair: { profile, color: "black" },
      parts: ["shirt", "pants", "boots"],
      attachments,
    } as const;
    expect(fitsCombatOutfit(look, "volley")).toBe(true);
    expect(fitsCombatOutfit(look, "throw")).toBe(canGuard);
    expect(fitsCombatOutfit(look)).toBe(canGuard);
    expect(
      fitsCombatOutfit({ ...look, parts: ["plate", "pants", "boots"] }, "volley"),
    ).toBe(false);
    expect(
      fitsCombatOutfit({ ...look, parts: [...look.parts, "armarmour"] }, "volley"),
    ).toBe(false);
  },
);

it.each([
  ["hairstyle-94444cd664", "dagger", false],
  ["hairstyle-d76aa40f87", "bow", false],
  ["hairstyle-8364558bdd", "dagger", true],
] as const)(
  "checks the spare behind %s when drawing a hook opposite a %s",
  (profile, spare, bearded) => {
    const metal = { color: "silver", secondary: "gold", grip: "black" };
    const hook = { ...metal, socket: "RightStow", profile: "hachiwara" } as const;
    const strap = { ...metal, socket: "LeftStow", profile: spare } as const;
    const beard = {
      socket: "Head",
      profile: "facial-hair-9529f249a0",
      color: "black",
    } as const;
    const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
    const gear = bearded ? [hook, beard, star] : [hook, star];
    const look = {
      body: "male",
      hair: { profile, color: "black" },
      parts:
        spare === "bow"
          ? (["shirt", "pants", "sandals"] as const)
          : (["shirt", "pants", "belt", "boots"] as const),
      attachments: [...gear, strap],
    } as const;
    expect(fitsCombatOutfit(look, "drawn")).toBe(true);
    expect(fitsCombatOutfit({ ...look, attachments: [strap, ...gear] }, "drawn")).toBe(
      true,
    );
    expect(fitsCombatOutfit({ ...look, attachments: gear }, "drawn")).toBe(false);
    const wrong = { ...strap, profile: spare === "bow" ? "dagger" : "bow" } as const;
    expect(fitsCombatOutfit({ ...look, attachments: [...gear, wrong] }, "drawn")).toBe(
      false,
    );
    if (!bearded) {
      expect(
        fitsCombatOutfit(
          { ...look, attachments: [...look.attachments, beard] },
          "drawn",
        ),
      ).toBe(false);
    }
  },
);

it("keeps the short hook opposite the low braid through the guard", () => {
  const hook = {
    socket: "RightStow",
    profile: "hachiwara",
    color: "silver",
    secondary: "gold",
    grip: "black",
  } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  const look = {
    body: "female",
    hair: { profile: "hair-braid", color: "black" },
    parts: ["shirt", "pants", "boots", "gloves"],
    attachments: [hook, star],
  } as const;
  expect(fitsCombatOutfit(look, "volley")).toBe(true);
  expect(fitsCombatOutfit(look, "throw")).toBe(true);
  expect(fitsCombatOutfit(look)).toBe(true);
  expect(
    fitsCombatOutfit({ ...look, attachments: [{ ...hook, socket: "LeftStow" }, star] }),
  ).toBe(false);
  expect(
    fitsCombatOutfit(
      { ...look, attachments: [{ ...hook, socket: "LeftStow" }, star] },
      "volley",
    ),
  ).toBe(false);
});

it("keeps the throwing shoulder free for a guarded kunai without changing the carried items", () => {
  const blade = { socket: "RightStow", profile: "katana", color: "black" } as const;
  const coil = {
    socket: "LeftStow",
    profile: "whip",
    color: "green",
    secondary: "gold",
    grip: "black",
  } as const;
  const kunai = {
    socket: "Hips",
    profile: "weapon-c8b41947d7",
    color: "gray",
  } as const;
  const look = {
    body: "male",
    parts: ["shirt", "pants", "sandals"],
    hair: { profile: "hair-short", color: "black" },
    attachments: [blade, coil, kunai],
  } as const;
  const armed: SpriteAppearance = {
    version: 1,
    body: "male",
    layers: [
      { slot: "body", profile: "body", color: "tan" },
      { slot: "HAND_1", profile: "katana", color: "black" },
      { slot: "HAND_2", profile: "whip", color: "green", mirror: true },
      { slot: "THROWN", profile: "weapon-c8b41947d7", color: "gray" },
    ],
  };
  expect(unarmedGuard(armed, "stowed")).toBe(true);
  expect(unarmedGuard({ ...armed, layers: armed.layers.slice(0, 3) }, "stowed")).toBe(
    false,
  );
  expect(fitsCombatOutfit(look, "throw")).toBe(true);
  expect(fitsCombatOutfit(look, "combat")).toBe(false);
  expect(fitsCombatOutfit({ ...look, parts: [...look.parts, "scarf"] }, "throw")).toBe(
    false,
  );
  expect(
    fitsCombatOutfit(
      { ...look, attachments: [blade, { ...coil, profile: "sickle" }, kunai] },
      "throw",
    ),
  ).toBe(false);
});

it("checks the wrapped collar against a jab and a blade separately", () => {
  const look = {
    body: "male",
    parts: ["plate", "pants", "footarmour", "armarmour", "scarf"],
    hair: { profile: "hair-short", color: "black" },
    attachments: [{ socket: "Hips", profile: "weapon-c8b41947d7", color: "gray" }],
  } as const;
  expect(fitsCombatOutfit(look, "throw")).toBe(true);
  expect(fitsCombatOutfit(look)).toBe(true);
  expect(fitsCombatOutfit({ ...look, body: "female" })).toBe(false);
  expect(fitsCombatOutfit({ ...look, parts: [...look.parts, "beads"] })).toBe(false);
  const wrapped: SpriteAppearance = {
    version: 1,
    body: "male",
    layers: [
      { slot: "body", profile: "body", color: "black" },
      { slot: "ITEM_5", profile: "scarf", color: "gray" },
    ],
  };
  expect(unarmedGuard(wrapped, "bladeTarget")).toBe(false);
  expect(unarmedGuard(wrapped, "stowed")).toBe(true);
});

it("keeps the bow attached opposite the raked spear and the miniature on the belt", () => {
  const grip = { color: "gray", grip: "black", secondary: "silver" } as const;
  const spear = { ...grip, socket: "RightStow", profile: "spear" } as const;
  const bow = { ...grip, socket: "LeftStow", profile: "bow" } as const;
  const look = {
    body: "male",
    hair: { profile: "hair-long", color: "black" },
    parts: ["plate", "pants", "boots"],
    attachments: [
      spear,
      bow,
      { socket: "Hips", profile: "weapon-c8b41947d7", color: "gray" },
    ],
  } as const;
  expect(fitsCombatOutfit(look, "throw")).toBe(true);
  expect(fitsCombatOutfit(look)).toBe(true);
  expect(
    fitsCombatOutfit({ ...look, hair: { ...look.hair, profile: "hair-short" } }),
  ).toBe(false);
  const short = {
    ...look,
    dyes: {},
    hair: { ...look.hair, profile: "hair-short" },
    parts: ["plate", "belt", "footarmour", "legarmour", "pants", "beads", "necklace"],
    attachments: [
      ...look.attachments,
      { socket: "Head", profile: "headband", color: "black" },
    ],
  } as const;
  expect(fitsCombatOutfit(short, "throw")).toBe(true);
  expect(prepareCombatOutfit(short, "combat")).toEqual({
    ...short,
    throwingGuard: true,
  });
  expect(fitsCombatOutfit({ ...short, parts: look.parts }, "throw")).toBe(false);
  const loaded: SpriteAppearance = {
    body: "male",
    version: 1,
    layers: [
      { slot: "body", profile: "body", color: "tan" },
      { slot: "hair", ...short.hair },
      { slot: "CHEST", profile: "plate", color: "blue" },
      { slot: "HAND_1", profile: "bow", color: "brown" },
      { slot: "THROWN", profile: "weapon-c8b41947d7", color: "gray" },
      { slot: "HAND_2", profile: "spear", color: "gray", mirror: true },
    ],
  };
  expect(unarmedGuard(loaded, "stowed")).toBe(true);
  expect(
    unarmedGuard(
      {
        ...loaded,
        layers: loaded.layers.map((item) =>
          item.slot === "HAND_2" ? { ...item, mirror: false } : item,
        ),
      },
      "stowed",
    ),
  ).toBe(false);
  const replica = { ...bow, socket: "ReplicaStow" } as const;
  expect(fitsCombatOutfit({ ...look, attachments: [replica] })).toBe(true);
  expect(fitsCombatOutfit({ ...look, attachments: [replica, replica] })).toBe(false);
  expect(fitsCombatOutfit({ ...look, attachments: [replica, bow] })).toBe(false);
});

it("keeps the female guard's wrists free under a horned hood without accepting blade contact", () => {
  const grip = {
    color: "gray",
    secondary: "brown",
    grip: "black",
    trim: "gold",
  } as const;
  const hood = { socket: "Head", profile: "hood-horned", color: "brown" } as const;
  const shield = { ...grip, socket: "RightForeArm", profile: "shield" } as const;
  const mirror = {
    ...grip,
    socket: "LeftForeArm",
    profile: "weapon-f08fab6aa1",
  } as const;
  const pair = {
    body: "female",
    parts: ["plate", "pants", "boots", "armarmour"],
    attachments: [shield, mirror],
  } as const;
  const covered = {
    ...pair,
    hair: null,
    parts: ["leather", "pants", "boots", "skirt", "armarmour"],
    attachments: [hood],
  } as const;
  expect(fitsCombatOutfit(covered)).toBe(true);
  expect(fitsCombatOutfit({ ...covered, attachments: [hood, shield, mirror] })).toBe(
    true,
  );
  expect(
    fitsCombatOutfit({ ...pair, hair: { profile: "hair-short", color: "black" } }),
  ).toBe(true);
  const tucked = { ...pair, hair: { profile: "hair-long", color: "black" } } as const;
  const bow = { ...grip, socket: "RightStow", profile: "bow" } as const;
  const sword = { ...grip, socket: "LeftStow", profile: "sword" } as const;
  expect(fitsCombatOutfit(tucked)).toBe(true);
  expect(fitsCombatOutfit({ ...tucked, attachments: [shield, mirror, bow] })).toBe(
    true,
  );
  expect(fitsCombatOutfit({ ...tucked, attachments: [shield, mirror, sword] })).toBe(
    false,
  );
  expect(
    fitsCombatOutfit({
      ...tucked,
      attachments: [shield, mirror, { socket: "Head", profile: "mask", color: "gray" }],
    }),
  ).toBe(false);
  const crossed = {
    ...tucked,
    parts: ["shirt", "pants", "boots", "belt"],
    attachments: [bow, sword, mirror],
  } as const;
  expect(fitsCombatOutfit(crossed)).toBe(true);
  expect(fitsCombatOutfit({ ...crossed, attachments: [bow, sword] })).toBe(false);
  const hooded: SpriteAppearance = {
    version: 1,
    body: "female",
    layers: [
      { slot: "body", profile: "body", color: "olive" },
      { slot: "HEAD", profile: "hood-horned", color: "brown" },
    ],
  };
  expect(unarmedGuard(hooded, "stowed")).toBe(true);
  expect(unarmedGuard(hooded, "bladeTarget")).toBe(false);
});

it("checks the upper strap of the plated guard against the other grip and loose hair", () => {
  for (const profile of ["whip", "katana"] as const) {
    const saved: SpriteAppearance = {
      version: 1,
      body: "female",
      layers: [
        { slot: "body", profile: "body", color: "olive" },
        { slot: "HAND_1", profile: "bow", color: "black" },
        { slot: "HAND_2", profile, mirror: true, color: "gray" },
      ],
    };
    expect(unarmedGuard(saved, "stowed")).toBe(true);
    expect(unarmedGuard(saved, "attacker")).toBe(false);
  }
  const grip = { color: "gray", secondary: "brown", grip: "black" } as const;
  const bow = { ...grip, socket: "RightStow", profile: "bow" } as const;
  const katana = { ...grip, socket: "LeftStow", profile: "katana" } as const;
  const plate = {
    body: "female",
    parts: ["plate", "pants", "belt", "footarmour"],
    hair: { profile: "hair-short", color: "black" },
  } as const;
  const coil = {
    ...plate,
    attachments: [bow, { ...katana, profile: "whip" }],
  } as const;
  expect(fitsCombatOutfit(coil)).toBe(true);
  expect(
    fitsCombatOutfit({ ...coil, hair: { profile: "hair-long", color: "black" } }),
  ).toBe(false);
  expect(
    fitsCombatOutfit({ ...plate, attachments: [{ ...bow, profile: "sword" }, katana] }),
  ).toBe(true);
  expect(fitsCombatOutfit({ ...plate, attachments: [bow, katana] })).toBe(false);
  expect(
    fitsCombatOutfit({
      body: "female",
      hair: null,
      parts: ["plate", "skirt", "pants", "belt", "boots"],
      attachments: [
        bow,
        katana,
        { socket: "Head", profile: "helmet-horned", color: "brown" },
      ],
    }),
  ).toBe(true);
});

it("keeps the curved sheath on the outside of loose hair in a crossed guard", () => {
  const grip = {
    color: "gray",
    secondary: "brown",
    grip: "black",
    trim: "gold",
  } as const;
  const blade = { ...grip, socket: "RightStow", profile: "katana" } as const;
  const sword = { ...grip, socket: "LeftStow", profile: "sword" } as const;
  const mask = { socket: "Head", profile: "mask", color: "white" } as const;
  const look = {
    body: "female",
    hair: { profile: "hair-long", color: "black" },
    parts: ["kitsune-armor", "pants", "belt", "legarmour", "footarmour"],
    attachments: [blade, sword, mask],
  } as const;
  const saved: SpriteAppearance = {
    version: 1,
    body: "female",
    layers: [
      { slot: "body", profile: "body", color: "tan" },
      { slot: "hair", ...look.hair },
      { slot: "CHEST", profile: "kitsune-armor", color: "blue" },
      { slot: "HAND_1", profile: "katana", color: "black" },
      { slot: "HAND_2", profile: "sword", color: "green", mirror: true },
    ],
  };
  expect(unarmedGuard(saved, "stowed")).toBe(true);
  expect(unarmedGuard(saved, "attacker")).toBe(false);
  expect(fitsCombatOutfit(look)).toBe(true);
  expect(fitsCombatOutfit({ ...look, hair: null })).toBe(false);
  expect(
    fitsCombatOutfit({
      ...look,
      attachments: [
        ...look.attachments,
        { ...grip, socket: "RightForeArm", profile: "shield" },
      ],
    }),
  ).toBe(false);
  expect(
    fitsCombatOutfit({
      ...look,
      attachments: [{ ...blade, socket: "LeftStow" }, mask],
    }),
  ).toBe(true);
  const coil = { ...grip, socket: "LeftStow", profile: "whip" } as const;
  const mirror = {
    ...grip,
    socket: "LeftForeArm",
    profile: "weapon-f08fab6aa1",
  } as const;
  for (const profile of ["axe", "sword", "bow"] as const) {
    const main = { ...grip, socket: "RightStow", profile } as const;
    expect(fitsCombatOutfit({ ...look, attachments: [main, coil, mirror, mask] })).toBe(
      true,
    );
    expect(fitsCombatOutfit({ ...look, attachments: [main, coil, mask] })).toBe(false);
  }
});

it("selects the main grip behind the bow without changing the travel mounts", () => {
  const bow = {
    socket: "RightStow",
    profile: "bow",
    color: "brown",
    secondary: "gray",
    grip: "black",
  } as const;
  for (const profile of ["sword", "whip", "katana", "paired-daggers"] as const) {
    const weapon = {
      ...bow,
      socket: "LeftStow",
      profile,
      color: "blue",
      secondary: "gold",
    } as const;
    const look = {
      body: "female",
      parts: ["shirt", "pants", "sandals"],
      hair: null,
      dyes: {},
      attachments: [bow, weapon],
    } as const;
    const ready = prepareCombatOutfit(look, "drawn");
    expect(ready?.attachments).toEqual([
      { ...bow, socket: "LeftStow" },
      { ...weapon, socket: "RightStow" },
    ]);
    expect(look.attachments.map((item) => item.socket)).toEqual([
      "RightStow",
      "LeftStow",
    ]);
  }
});
