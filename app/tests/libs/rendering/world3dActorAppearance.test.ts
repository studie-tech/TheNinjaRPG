import { expect, it } from "bun:test";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { resolveWorldActorAppearance } from "@/libs/rendering/world3d/actorAppearance";
import { worldNpcAppearances } from "@/libs/rendering/world3d/npcAppearances";

const avatar =
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-main-fcbea1b32546.webp";

it("keeps the training outfit and orange hair on the trainee's exact artwork", () => {
  const image =
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-PtVQCFCZBk3SkhhYaDoHR-main-08bf51e412f4.webp";
  const look = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(look?.body).toBe("male");
  expect(look?.layers.find((layer) => layer.slot === "CHEST")).toMatchObject({
    profile: "crossed-training-tunic",
    materialColors: {
      cloth: "ochre",
      secondary: "brown",
      trim: "brown",
      leather: "black",
    },
  });
  expect(look?.layers.find((layer) => layer.slot === "legs")?.profile).toBe(
    "loose-training-trousers",
  );
  expect(look?.layers.find((layer) => layer.slot === "hair")).toMatchObject({
    profile: "hair-low-spikes",
    color: "orange",
  });
  expect(
    resolveWorldActorAppearance({
      isNpc: true,
      avatarLight:
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-PtVQCFCZBk3SkhhYaDoHR-thumbnail-5c4079c17311.png?width=128",
    }),
  ).toBe(look);
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image.replace("ui0arpl8sm.ufs.sh", "unrelated.example"),
    }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image,
      spriteAppearance: player,
    }),
  ).toBe(player);
});

it("keeps NPC layers in distinct slots so their looks can be imported", () => {
  for (const { appearance } of worldNpcAppearances) {
    const slots = appearance.layers.map((layer) => layer.slot);
    expect(new Set(slots).size).toBe(slots.length);
  }
});

it("keeps the water guards' wrap colours on their exact artwork and thumbnails", () => {
  for (const id of [
    "mOmvJ8_t5TKB4-37vb1-4",
    "HQV1GGNUAXRia4YAG37Vl",
    "h41rnPPTe80DZ4FtIaTuR",
    "f8F9ZRiwifvb5qkFVXW0W",
  ]) {
    const image = `https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-${id}-main-d5db3c80aea1.webp`;
    const look = resolveWorldActorAppearance({ isAi: true, avatar: image });
    expect(look?.body).toBe("male");
    expect(look?.layers.find((layer) => layer.slot === "CHEST")).toMatchObject({
      profile: "water-wrap-tunic",
      materialColors: {
        cloth: "water-blue",
        secondary: "water-white",
        trim: "water-white",
        gem: "water-white",
      },
    });
    expect(look?.layers.find((layer) => layer.slot === "HAND_1")?.profile).toBe(
      "dagger",
    );
    expect(look?.layers.find((layer) => layer.slot === "HEAD")).toMatchObject({
      profile: "hood",
      materialColors: { cloth: "blue", secondary: "white", trim: "white" },
    });
    expect(
      resolveWorldActorAppearance({
        isNpc: true,
        avatarLight: `https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-${id}-thumbnail-a491bce6d674.png?width=128`,
      }),
    ).toBe(look);
    expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
    expect(
      resolveWorldActorAppearance({
        isAi: true,
        avatar: image.replace("ui0arpl8sm.ufs.sh", "unrelated.example"),
      }),
    ).toBeUndefined();
    const player = resolveSpriteAppearance({ gender: "Female" });
    expect(
      resolveWorldActorAppearance({
        isAi: true,
        avatar: image,
        spriteAppearance: player,
      }),
    ).toBe(player);
  }
});

it("keeps the crested captain's outfit bound to its full artwork origin", () => {
  const image =
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzlwDv3KMlzDgXyOdtPciChIBs0SK9ja2qJex5";
  const look = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(look?.body).toBe("male");
  expect(look?.layers).toHaveLength(14);
  expect(look?.layers.find((layer) => layer.slot === "SHOULDERS")?.profile).toBe(
    "paired-serpent-pauldrons",
  );
  expect(look?.layers.find((layer) => layer.slot === "WAIST")?.profile).toBe(
    "scaled-serpent-tassets",
  );
  expect(look?.layers.find((layer) => layer.slot === "BACK")?.profile).toBe(
    "ragged-serpent-cloak",
  );
  expect(look?.layers.find((layer) => layer.slot === "HAND_1")).toMatchObject({
    profile: "serpent-broadsword",
    materialColors: { metal: "silver", leather: "black", gem: "jade" },
  });
  expect(look?.layers.find((layer) => layer.slot === "HAND_2")).toMatchObject({
    profile: "gem-rim-roundshield",
    mirror: true,
  });
  expect(
    resolveWorldActorAppearance({
      isNpc: true,
      avatarLight: `${image}?width=128#face`,
    }),
  ).toBe(look);
  for (const other of [
    image.replace("bbenpyo9uu.ufs.sh", "uploadthing.b-cdn.net"),
    image.replace("bbenpyo9uu.ufs.sh", "unrelated.example"),
    `${image}.other`,
  ])
    expect(resolveWorldActorAppearance({ isAi: true, avatar: other })).toBeUndefined();
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image,
      spriteAppearance: player,
    }),
  ).toBe(player);
});

it("binds the spear guard's modular outfit to its exact artwork origin", () => {
  const image =
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzphGdIHUCToatIj3q1EcUVmCM7KRrQ2d4ObS0";
  const look = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(look?.layers).toHaveLength(16);
  expect(look?.layers.find((layer) => layer.slot === "HEAD")?.profile).toBe(
    "scaled-guard-hood",
  );
  expect(look?.layers.find((layer) => layer.slot === "SHOULDERS")?.profile).toBe(
    "field-shoulder-guards",
  );
  expect(look?.layers.find((layer) => layer.slot === "SHOULDERS")?.color).toBe("black");
  expect(look?.layers.find((layer) => layer.slot === "HAND_1")).toMatchObject({
    profile: "patrol-leaf-spear",
    materialColors: { metal: "green", wood: "black" },
  });
  expect(look?.layers.find((layer) => layer.slot === "HAND_2")).toMatchObject({
    profile: "riveted-roundshield",
    mirror: true,
  });
  expect(look?.layers.find((layer) => layer.slot === "HANDS")?.profile).toBe(
    "fingerless-gloves",
  );
  expect(look?.layers.find((layer) => layer.slot === "NECK")?.profile).toBe(
    "low-neck-wrap",
  );
  expect(
    resolveWorldActorAppearance({
      isNpc: true,
      avatarLight: `${image}?width=128#face`,
    }),
  ).toBe(look);
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image.replace("bbenpyo9uu.ufs.sh", "unrelated.example"),
    }),
  ).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${image}.other` }),
  ).toBeUndefined();
});

it("keeps the hooded guard's independently dyed armour on its exact artwork", () => {
  const image =
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-main-782112d1afca.webp",
    look = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(look?.body).toBe("male");
  expect(look?.layers.find((layer) => layer.slot === "CHEST")).toMatchObject({
    profile: "lapped-guard-cuirass",
    materialColors: { cloth: "guard-blue", metal: "guard-steel", trim: "guard-bronze" },
  });
  expect(look?.layers.find((layer) => layer.slot === "FACE")?.profile).toBe(
    "ridged-guard-visor",
  );
  expect(look?.layers.find((layer) => layer.slot === "SHINS")?.profile).toBe(
    "rounded-knee-greaves",
  );
  expect(look?.layers.find((layer) => layer.slot === "WAIST")).toMatchObject({
    profile: "ragged-guard-sash",
    materialColors: {
      cloth: "guard-blue",
      wood: "guard-bronze",
      leather: "guard-binding",
    },
  });
  expect(
    resolveWorldActorAppearance({
      isNpc: true,
      avatarLight:
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-thumbnail-722e20ed5d0f.png?width=128",
    }),
  ).toBe(look);
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${image}.unrelated` }),
  ).toBeUndefined();
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar:
        "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
    }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image,
      spriteAppearance: player,
    }),
  ).toBe(player);
});

it("keeps the crescent-blade sentinel's fitted cloth and physical grips on its exact NPC art", () => {
  const image =
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-d6g0mOM7RBSsYI1hrUVT9-main-ae7a2d4e4029.webp",
    look = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(look?.body).toBe("male");
  expect(look?.layers.find((layer) => layer.slot === "BACK")).toMatchObject({
    profile: "frayed-shoulder-mantle",
    materialColors: { cloth: "black", secondary: "black", trim: "scarf-edge" },
  });
  for (const [slot, mirror] of [
    ["HAND_1", false],
    ["HAND_2", true],
  ] as const)
    expect(look?.layers.find((layer) => layer.slot === slot)).toMatchObject({
      profile: "frost-crescent-cleaver",
      mirror,
      materialColors: { metal: "ice", trim: "frost" },
    });
  expect(
    resolveWorldActorAppearance({
      isNpc: true,
      avatarLight: `${image.replace("ui0arpl8sm.ufs.sh", "uploadthing.b-cdn.net")}?width=128`,
    }),
  ).toBe(look);
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${image}.unrelated` }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image,
      spriteAppearance: player,
    }),
  ).toBe(player);
});

it("keeps the spectral guard's separate armour and streamer dyes on its exact NPC art", () => {
  const image =
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-texZaFi42S3EvJZBwQ8cd-main-eded2d557ed1.webp";
  const look = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(look?.layers.find((layer) => layer.slot === "CHEST")).toMatchObject({
    profile: "sleeved-segmented-cuirass",
    materialColors: { cloth: "black", secondary: "black", trim: "gold" },
  });
  expect(look?.layers.find((layer) => layer.slot === "WAIST")).toMatchObject({
    profile: "draped-field-tabard",
    color: "blue",
  });
  expect(look?.layers.find((layer) => layer.slot === "ARMS")?.profile).toBe(
    "padded-forearm-plates",
  );
  expect(look?.layers.find((layer) => layer.slot === "HAND_1")).toMatchObject({
    profile: "streamered-leaf-spear",
    materialColors: { cloth: "blue", wood: "brown", metal: "blue" },
  });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar:
        "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
    }),
  ).toBeUndefined();
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
});

it("keeps the armoured marauder's leather and metal dyes on its exact NPC media", () => {
  const image =
      "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-n8EP0t5NN3zhzxXiDdZIY-main-22e643ced031.webp",
    look = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(look?.body).toBe("male");
  expect(look?.layers.find((layer) => layer.slot === "legs")).toMatchObject({
    profile: "panelled-field-trousers",
    materialColors: {
      cloth: "brown",
      secondary: "brown",
      leather: "brown",
      metal: "gray",
    },
  });
  expect(look?.layers.find((layer) => layer.slot === "CHEST")?.profile).toBe(
    "tunic-97a397650b",
  );
  expect(look?.layers.find((layer) => layer.slot === "BACK")).toMatchObject({
    profile: "plain-travel-cloak",
    materialColors: { cloth: "red", trim: "red" },
  });
  expect(look?.layers.find((layer) => layer.slot === "HAND_1")?.profile).toBe(
    "sword-arming",
  );
  expect(
    resolveWorldActorAppearance({
      isNpc: true,
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-n8EP0t5NN3zhzxXiDdZIY-thumbnail-0fb88ce36df7.png?width=128",
    }),
  ).toBe(look);
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${image}.unrelated` }),
  ).toBeUndefined();
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar:
        "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-jP-G9ZBJJGPhA0oDieDfC-main-7801580a139e.webp",
    }),
  ).not.toBe(look);
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image,
      spriteAppearance: player,
    }),
  ).toBe(player);
});

it("keeps martial markings and hand flames scoped to the authored brawler", () => {
  const image =
      "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-Pa4EvM_KWsTaKhnFjoSLo-main-5efcc27bdf94.webp",
    look = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(look?.body).toBe("male");
  expect(look?.layers.find((layer) => layer.slot === "CHEST")).toMatchObject({
    profile: "brawler-wrap-tunic",
    materialColors: { cloth: "black", leather: "red", gem: "ink" },
  });
  expect(look?.layers.find((layer) => layer.slot === "HAND_1")).toMatchObject({
    profile: "flame-fists",
    materialColors: { gem: "flame", secondary: "flame-core" },
  });
  expect(
    resolveWorldActorAppearance({
      isNpc: true,
      avatarLight: image.replace("uploadthing.b-cdn.net", "ui0arpl8sm.ufs.sh"),
    }),
  ).toBe(look);
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${image}.unrelated` }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image,
      spriteAppearance: player,
    }),
  ).toBe(player);
});

it.each([
  [
    "ai-sprite-20261018-CtJJwiyX3Vch5WcqBQGVF-main-20941ae16687.webp",
    "close-segmented-armour",
    "hair-windswept",
    undefined,
  ],
  [
    "ai-sprite-20261018-5uEZ5he_7epGbeS2OnZd--main-3a476fb4e895.webp",
    "edged-field-coat",
    "hair-low-spikes",
    "katana",
  ],
  [
    "ai-sprite-20261018-Z3vzT_0GsIgvRUfg9aNhQ-main-67c013c555e5.webp",
    "split-field-coat",
    "hair-ponytail",
    "dagger",
  ],
  [
    "ai-sprite-20261019-v3-bCTTWqMLn_clRjR21aB2N-main-026fa96d4dcf.webp",
    "ragged-wrap-tunic",
    "hair-messy",
    "notched-field-blade",
  ],
  [
    "ai-sprite-20261018-cmDVrDjtqNZx0-5drdUFg-main-a806a1211160.webp",
    "ragged-wrap-tunic",
    "hair-short",
    undefined,
  ],
  [
    "ai-sprite-20261018-UrAEVY5QvtQqKs-XB92PX-main-66ecba90b2d4.webp",
    "field-wrap-top",
    "hair-low-knot",
    undefined,
  ],
  [
    "ai-sprite-20261018-wx3d7Kei4hg4oFdyC_RzA-main-6b13f590ed49.webp",
    "ragged-wrap-tunic",
    "hair-flowing",
    "katana",
  ],
  [
    "ai-sprite-20261018-xGoYjB_ZkuHH8WPWRGapd-main-790ad439d27d.webp",
    "wind-robe",
    "hairstyle-8ce97878bc",
    undefined,
  ],
] as const)(
  "keeps field outfits scoped to their authored NPC art %s",
  (file, top, hair, weapon) => {
    const image = `https://uploadthing.b-cdn.net/f/${file}`,
      look = resolveWorldActorAppearance({ isAi: true, avatar: image });
    expect(look?.body).toBe(top === "close-segmented-armour" ? "female" : "male");
    expect(look?.layers.find((layer) => layer.slot === "CHEST")?.profile).toBe(top);
    expect(look?.layers.find((layer) => layer.slot === "hair")?.profile).toBe(hair);
    expect(look?.layers.find((layer) => layer.slot === "HAND_1")?.profile).toBe(weapon);
    if (top === "close-segmented-armour")
      expect(look?.layers.find((layer) => layer.slot === "LEGS")?.profile).toBe(
        "lapped-hip-guards",
      );
    expect(look?.layers.find((layer) => layer.slot === "BACK")?.profile).toBe(
      top === "edged-field-coat"
        ? "long-field-scarf"
        : ["wind-robe", "split-field-coat"].includes(top)
          ? "wind-mantle"
          : undefined,
    );
    expect(
      resolveWorldActorAppearance({
        isNpc: true,
        avatarLight: `https://ui0arpl8sm.ufs.sh/f/${file}?width=128`,
      }),
    ).toBe(look);
    expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
    expect(
      resolveWorldActorAppearance({ isAi: true, avatar: `${image}.unrelated` }),
    ).toBeUndefined();
    const player = resolveSpriteAppearance({ gender: "Female" });
    expect(
      resolveWorldActorAppearance({
        isAi: true,
        avatar: image,
        spriteAppearance: player,
      }),
    ).toBe(player);
  },
);

it.each([
  ["ai-sprite-20261018-SJs7nn-cUwy-VtLt_vMwC-main-1ce543afc1c1.webp", "katana", false],
  ["ai-sprite-20261018-2ZF5jMvECgiNBgrr4icqk-main-bed7ec52b7fd.webp", "dagger", true],
] as const)(
  "keeps masked blade equipment scoped to its exact NPC art %s",
  (file, weapon, paired) => {
    const image = `https://uploadthing.b-cdn.net/f/${file}`,
      look = resolveWorldActorAppearance({ isAi: true, avatar: image });
    expect(look?.body).toBe("male");
    expect(look?.layers.find((layer) => layer.slot === "SHOULDER")?.profile).toBe(
      "field-shoulder-guards",
    );
    expect(look?.layers.find((layer) => layer.slot === "HAND_1")?.profile).toBe(weapon);
    const offhand = look?.layers.find((layer) => layer.slot === "HAND_2");
    if (paired) expect(offhand).toMatchObject({ profile: weapon, mirror: true });
    else expect(offhand).toBeUndefined();
    expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
    const player = resolveSpriteAppearance({ gender: "Female" });
    expect(
      resolveWorldActorAppearance({
        isAi: true,
        avatar: image,
        spriteAppearance: player,
      }),
    ).toBe(player);
  },
);

it("keeps the masked polearm outfit on its authored NPC media", () => {
  const image =
      "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-rKWmoT0Ez1q4r8jEqprWP-main-648922cea9c5.webp",
    look = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(look?.body).toBe("male");
  expect(look?.layers.find((layer) => layer.slot === "CHEST")?.profile).toBe(
    "segmented-field-vest",
  );
  expect(look?.layers.find((layer) => layer.slot === "ARMS")?.profile).toBe(
    "field-armguards",
  );
  expect(look?.layers.find((layer) => layer.slot === "HAND_1")).toMatchObject({
    profile: "leaf-spear",
    mirror: false,
  });
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image,
      spriteAppearance: player,
    }),
  ).toBe(player);
});

it("keeps authored character outfits on their exact media identities", () => {
  const looks = [
    {
      file: "ai-sprite-20261018-Q4GyhaQHa24hx623r9c9J-main-27a7dbe0b0c7.webp",
      thumbnail: "ai-sprite-20261018-Q4GyhaQHa24hx623r9c9J-thumbnail-c56521fdb96b.png",
      top: "river-wrap-tunic",
      hair: "hair-tied",
      weapon: undefined,
    },
    {
      file: "ai-sprite-20261019-v3-JBTjl1mvOWRfTPX0Igj03-main-d255a2fffa3a.webp",
      thumbnail:
        "ai-sprite-20261019-v3-JBTjl1mvOWRfTPX0Igj03-thumbnail-4db30c39b6e3.png",
      top: "ragged-wrap-tunic",
      hair: "hair-tied",
      weapon: "katana",
    },
    {
      file: "ai-sprite-20261018-I6bph15IwA0--iAwacxIn-main-1789ed5e0875.webp",
      thumbnail: "ai-sprite-20261018-I6bph15IwA0--iAwacxIn-thumbnail-d6de605cd022.png",
      top: "ragged-wrap-tunic",
      hair: "hair-low-spikes",
      weapon: "dagger",
    },
    {
      file: "ai-sprite-20261018-TLtlZGcGRSNimPBmW8tWG-main-1e925a55691a.webp",
      thumbnail: "ai-sprite-20261018-TLtlZGcGRSNimPBmW8tWG-thumbnail-9a2d06bc81bc.png",
      top: "crewneck-shirt",
      hair: "hair-low-spikes",
      weapon: "dagger",
    },
  ];
  const player = resolveSpriteAppearance({ gender: "Female" });
  for (const { file, thumbnail, top, hair, weapon } of looks) {
    const image = `https://uploadthing.b-cdn.net/f/${file}`;
    const look = resolveWorldActorAppearance({ isAi: true, avatar: image });
    expect(look?.body).toBe("male");
    expect(look?.layers.find((layer) => layer.slot === "CHEST")?.profile).toBe(top);
    expect(look?.layers.find((layer) => layer.slot === "hair")?.profile).toBe(hair);
    expect(look?.layers.find((layer) => layer.slot === "HAND_1")?.profile).toBe(weapon);
    expect(
      resolveWorldActorAppearance({
        isNpc: true,
        avatarLight: `https://ui0arpl8sm.ufs.sh/f/${thumbnail}?width=128`,
      }),
    ).toBe(look);
    expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
    expect(
      resolveWorldActorAppearance({ isAi: true, avatar: `${image}.unrelated` }),
    ).toBeUndefined();
    expect(
      resolveWorldActorAppearance({
        isAi: true,
        avatar: image,
        spriteAppearance: player,
      }),
    ).toBe(player);
  }
  const field = resolveWorldActorAppearance({
    isAi: true,
    avatar: `https://uploadthing.b-cdn.net/f/${looks[3]!.file}`,
  });
  expect(field?.layers.find((layer) => layer.slot === "CHEST")).toMatchObject({
    profile: "crewneck-shirt",
    materialColors: {
      cloth: "field-olive",
      trim: "field-olive",
      secondary: "field-olive",
    },
  });
  expect(field?.layers.find((layer) => layer.slot === "legs")?.profile).toBe(
    "trousers-b7f297d1f5",
  );
  expect(field?.layers.find((layer) => layer.slot === "HAND")).toMatchObject({
    profile: "cloth-wrist-wraps",
    materialColors: { leather: "black" },
  });
  const hood = resolveWorldActorAppearance({
    isAi: true,
    avatar: `https://uploadthing.b-cdn.net/f/${looks[2]!.file}`,
  });
  expect(
    hood?.layers
      .filter((layer) => ["HEAD", "FACE", "NECKLACE"].includes(layer.slot ?? ""))
      .map((layer) => layer.profile),
  ).toEqual(["hood", "mask", "neck-wrap"]);
});

it("keeps the patterned outfit and compact knot on their matching NPC media", () => {
  const image =
      "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-uHKd1WdCuaI9fkgjgiTwx-main-c5153e051a42.webp",
    thumbnail =
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-uHKd1WdCuaI9fkgjgiTwx-thumbnail-cd2ea054fbe3.png?width=128",
    look = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(look?.body).toBe("male");
  expect(look?.layers.find((layer) => layer.slot === "hair")).toMatchObject({
    profile: "hair-low-knot",
    color: "black",
  });
  expect(look?.layers.find((layer) => layer.slot === "CHEST")).toMatchObject({
    profile: "marsh-wrap-tunic",
    materialColors: {
      cloth: "marsh-olive",
      metal: "marsh-shadow",
      gem: "water-blue",
      leather: "binding",
    },
  });
  expect(look?.layers.find((layer) => layer.slot === "legs")).toMatchObject({
    profile: "marsh-wrap-trousers",
    materialColors: { cloth: "marsh-trouser", metal: "marsh-shadow", trim: "black" },
  });
  expect(resolveWorldActorAppearance({ isNpc: true, avatarLight: thumbnail })).toBe(
    look,
  );
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image.replace("uHKd1WdCuaI9fkgjgiTwx", "another-npc"),
    }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image,
      spriteAppearance: player,
    }),
  ).toBe(player);
});

it("keeps the river outfit, braid and separate fabric colours on their exact NPC art", () => {
  const image =
      "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-dyfMWA6XKYYW4hVkXVKIj-main-b924c89051a5.webp",
    look = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(look?.body).toBe("male");
  expect(look?.layers.find((layer) => layer.slot === "hair")).toMatchObject({
    profile: "river-braid",
    color: "blue",
  });
  expect(look?.layers.find((layer) => layer.slot === "CHEST")).toMatchObject({
    profile: "river-wrap-tunic",
    materialColors: {
      cloth: "river-blue",
      secondary: "river-fold",
      gem: "wave-blue",
    },
  });
  expect(look?.layers.find((layer) => layer.slot === "legs")).toMatchObject({
    profile: "river-wrap-trousers",
    materialColors: { cloth: "deep-indigo", trim: "black" },
  });
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isNpc: true, avatar: `${image}?width=128` }),
  ).toBe(look);
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${image}.unrelated` }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image,
      spriteAppearance: player,
    }),
  ).toBe(player);
});

it("keeps the student's training clothes, open toes and single knife on its exact authored art", () => {
  const image =
      "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-CCxiEpGjKR-8vj92Q5uPP-main-b704895cdf3b.webp",
    look = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(look?.body).toBe("male");
  expect(look?.layers.find((layer) => layer.slot === "legs")).toMatchObject({
    profile: "training-wrap-trousers",
    materialColors: { cloth: "blue", trim: "black", leather: "black" },
  });
  expect(look?.layers.find((layer) => layer.slot === "feet")?.profile).toBe(
    "open-toe-training-sandals",
  );
  expect(look?.layers.find((layer) => layer.slot === "HAND_1")?.profile).toBe("dagger");
  expect(look?.layers.find((layer) => layer.slot === "FACE")?.profile).toBe(
    "round-spectacles",
  );
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${image}.unrelated` }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image,
      spriteAppearance: player,
    }),
  ).toBe(player);
});

it("keeps reviewed sprite identities on their shared native outfits without matching filename patterns", () => {
  const live =
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-97U7ui81xEMFFVz1Isn-z-main-17401b3d5ba7.webp",
    original =
      "https://uploadthing.b-cdn.net/f/061acfd1-d3c6-4cf7-b055-46483e03b4c4-9b12xj.png",
    look = resolveWorldActorAppearance({ isAi: true, avatar: original });
  expect(look).toBeDefined();
  expect(resolveWorldActorAppearance({ isAi: true, avatar: `${live}?width=128` })).toBe(
    look,
  );
  expect(resolveWorldActorAppearance({ avatar: live })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: live.replace("97U7ui81xEMFFVz1Isn-z", "another-template"),
    }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: live, spriteAppearance: player }),
  ).toBe(player);
});

it("binds encounter models to their own artwork and leaves shared placeholders unclaimed", () => {
  const gear = new Map<string, { slot: string; profile: string; color: string }>([
    [
      "terriator-god-mode",
      { slot: "HAND_1", profile: "sunfire-greatblade", color: "brown" },
    ],
    ["demon-of-tsuki", { slot: "HAND_1", profile: "eclipse-mace", color: "brown" }],
    ["subaku-demon", { slot: "HAND_1", profile: "duneguard-spears", color: "brown" }],
    ["jurogumo", { slot: "HAND_1", profile: "scarlet-web-parasol", color: "brown" }],
    ["shaman-knight", { slot: "HAND_1", profile: "sunbird-flames", color: "original" }],
  ]);
  for (const [profile, file] of [
    [
      "blacksteel-medic",
      "ai-sprite-20261018-zBwc727cY8a8tggHngCRz-main-d4b6dd0270ff.webp",
    ],
    [
      "blacksteel-medic",
      "ai-sprite-20261018-zBwc727cY8a8tggHngCRz-thumbnail-16113055eb74.png",
    ],
    [
      "unkei-no-kami",
      "ai-sprite-20261019-v3-6NVIZ4OQm9WFgHgXKqVIW-main-2d9263002e18.webp",
    ],
    [
      "unkei-no-kami",
      "ai-sprite-20261019-v3-6NVIZ4OQm9WFgHgXKqVIW-thumbnail-56e7f95e9fe4.png",
    ],
    ["thornelure", "ai-sprite-20261018-eag7ofEvBUiO9nDfhuY1x-main-8c900bc0ebd4.webp"],
    [
      "thornelure",
      "ai-sprite-20261018-eag7ofEvBUiO9nDfhuY1x-thumbnail-abdf2cedb2da.png",
    ],
    [
      "sand-golem",
      "ai-sprite-20261019-v3-yMWZ4urBoDnGmztJ6lCnH-main-89712109729d.webp",
    ],
    [
      "sand-golem",
      "ai-sprite-20261019-v3-yMWZ4urBoDnGmztJ6lCnH-thumbnail-37a739ac1d03.png",
    ],
    [
      "enrai-no-oni",
      "ai-sprite-20261019-v3-vfwx4WWKh6oIx_C_cN85D-main-a5e95521d796.webp",
    ],
    [
      "enrai-no-oni",
      "ai-sprite-20261019-v3-vfwx4WWKh6oIx_C_cN85D-thumbnail-fef24e92adbd.png",
    ],
    ["shigekai", "ai-sprite-20261019-v3-PBuzkf3DOag-MxWqQ2d9H-main-8a5106812fde.webp"],
    [
      "shigekai",
      "ai-sprite-20261019-v3-PBuzkf3DOag-MxWqQ2d9H-thumbnail-b8e1df7b5e9b.png",
    ],
    [
      "demon-of-tsuki",
      "ai-sprite-20261019-v3-kGvLf2fOt7AVSPumJGscA-main-f0547a4a7b14.webp",
    ],
    [
      "demon-of-tsuki",
      "ai-sprite-20261019-v3-kGvLf2fOt7AVSPumJGscA-thumbnail-c245cfe83161.png",
    ],
    [
      "kinmokuzai",
      "ai-sprite-20261019-v3-LIbrBQ9KR3AeHiIwZnGId-main-a025fce1a38b.webp",
    ],
    [
      "kinmokuzai",
      "ai-sprite-20261019-v3-LIbrBQ9KR3AeHiIwZnGId-thumbnail-35c79ef9b693.png",
    ],
    ["terriator-siege-mode", "Hzww9EQvYURJHX0sxpQvYURJhgs76VZtf9wxpMa13Cq0iOnr"],
    ["terriator-siege-mode", "Hzww9EQvYURJvxjr0HEmSnXwslYEpV1yOeNL8gMtqhjPdf36"],
    ["rock-golem", "ai-sprite-20261018-TVKloRX_SAakD6WBcQd1S-main-087f928c2f99.webp"],
    [
      "rock-golem",
      "ai-sprite-20261018-TVKloRX_SAakD6WBcQd1S-thumbnail-33686e476e0a.png",
    ],
    ["ava-unmelting-terror", "YBzjUg34bvDAUCP6W7zX5.webp"],
    ["ava-unmelting-terror", "thumbnail-zPscbGCfOOh6jqoCVUcCX.png"],
    ["ava-jolly-terror", "jq1lL9CqYjogDEUtUX3FC.webp"],
    ["ava-jolly-terror", "thumbnail-_TAyOhNJdbXerBNhECDec.png"],
    ["terriator-god-mode", "Hzww9EQvYURJ7ywI7cXKPBOUWGyFuM4DlL1v5HNTZhkte0z6"],
    ["terriator-god-mode", "Hzww9EQvYURJITwHCjxfOewksxBoS1HQCihpL7c42Ky9uUFv"],
    [
      "somen-shoko",
      "ai-sprite-20261019-v3-VvStGchROaGF7RBpdhIKP-main-65f52c97494c.webp",
    ],
    [
      "somen-shoko",
      "ai-sprite-20261019-v3-VvStGchROaGF7RBpdhIKP-thumbnail-ce4e9b4ac743.png",
    ],
    [
      "yasei-no-seirei",
      "ai-sprite-20261018-PABaty97w16YWPOW65iT0-main-815013fbde9f.webp",
    ],
    [
      "yasei-no-seirei",
      "ai-sprite-20261018-PABaty97w16YWPOW65iT0-thumbnail-fdc87d63c36a.png",
    ],
    [
      "blackgate-reaver",
      "ai-sprite-20261018-EUi24F5GDK-8sY4WWQP2u-main-1c3d0400bfc6.webp",
    ],
    [
      "blackgate-reaver",
      "ai-sprite-20261018-EUi24F5GDK-8sY4WWQP2u-thumbnail-c3709acfa516.png",
    ],
    ["blackgate-reaver", "thumbnail-s02vq8dmbeZRLWVB_sFHv.png"],
    ["tsukihana", "ai-sprite-20261018-0AWnoVjMebJo1-QzkaaOA-main-f0016bc3fe3d.webp"],
    [
      "tsukihana",
      "ai-sprite-20261018-0AWnoVjMebJo1-QzkaaOA-thumbnail-3181c4aba39e.png",
    ],
    [
      "tetsuboku-no-mamori",
      "ai-sprite-20261018-e02hsRkt4zE-RsxhPrSJ8-main-a58d5e761d4f.webp",
    ],
    [
      "tetsuboku-no-mamori",
      "ai-sprite-20261018-e02hsRkt4zE-RsxhPrSJ8-thumbnail-7d7fb0332253.png",
    ],
    [
      "seichin-no-mamori",
      "ai-sprite-20261018-OyR05D8xKtgJ99WJx905t-main-9dfd0e8e047a.webp",
    ],
    [
      "seichin-no-mamori",
      "ai-sprite-20261018-OyR05D8xKtgJ99WJx905t-thumbnail-88e1b8167454.png",
    ],
    [
      "sabaku-no-yurei",
      "ai-sprite-20261018-adfgg3B6xMCtw5mf2FTxA-main-3de71b7d6efb.webp",
    ],
    [
      "sabaku-no-yurei",
      "ai-sprite-20261018-adfgg3B6xMCtw5mf2FTxA-thumbnail-f22e36c95168.png",
    ],
    ["sayo", "OLKd4WHp6L6sfKryD87dU.webp"],
    ["sayo", "thumbnail-hz7JaKRMtOtxMPQm7G0zs.png"],
    ["the-silence", "che_pl5-gAh1TVUwE3g7w.webp"],
    ["the-silence", "thumbnail-eDc9Qb4YJDhNqPSPAgUQM.png"],
    ["the-silence", "thumbnail-mjQHTlNNMeIOjyNeMfEgD.png"],
    ["glasshade", "ai-sprite-20261018-8q6pd_yZyYVcVPHUHVkoF-main-014a341b5ebd.webp"],
    [
      "glasshade",
      "ai-sprite-20261018-8q6pd_yZyYVcVPHUHVkoF-thumbnail-b1061290c833.png",
    ],
    [
      "jelly-chakra-beast",
      "ai-sprite-20261018-msKodzIJSH2J_BO-1FCIN-main-e70949e38b48.webp",
    ],
    [
      "jelly-chakra-beast",
      "ai-sprite-20261018-msKodzIJSH2J_BO-1FCIN-thumbnail-20c93744c8ea.png",
    ],
    ["ashen-wisp", "fzjKW_Cmyx1Jg4StJYuoe.png"],
    ["ashen-wisp", "thumbnail-E4oow8_Goh5iwZskuFQzT.png"],
    ["thalmyr", "ai-sprite-20261018-0EnSqDfISrmyrSLM7HgLW-main-535331f82dec.webp"],
    ["thalmyr", "ai-sprite-20261018-0EnSqDfISrmyrSLM7HgLW-thumbnail-768919b16688.png"],
    ["veylan", "ai-sprite-20261018-3TsBQVWHGoIjvduoYNQlD-main-704c5e1aeee8.webp"],
    ["veylan", "ai-sprite-20261018-3TsBQVWHGoIjvduoYNQlD-thumbnail-56c8b7a56b75.png"],
    ["blazdrift", "ai-sprite-20261019-v3-QkeO3FM0wjewDRCcWzUFP-main-1f83d89a38be.webp"],
    [
      "blazdrift",
      "ai-sprite-20261019-v3-QkeO3FM0wjewDRCcWzUFP-thumbnail-45fa4db76d77.png",
    ],
    ["spintret", "ai-sprite-20261018-T4iLiYblNMxBHmyCfVp3K-main-9a0021fec3b2.webp"],
    ["spintret", "ai-sprite-20261018-T4iLiYblNMxBHmyCfVp3K-thumbnail-2e07ee811103.png"],
    ["warped-taka", "ai-sprite-20261018-kPCr_dLz14u5Ky1WhjRAb-main-e54c32933f91.webp"],
    [
      "warped-taka",
      "ai-sprite-20261018-kPCr_dLz14u5Ky1WhjRAb-thumbnail-23c0303d0739.png",
    ],
    [
      "vinny-drumstick",
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIz9qP7GWEt6zkoaRDLdSZETu5XYg9icKxsqHCr",
    ],
    ["jellyfish", "ai-sprite-20261018-1WAgDucRwcwGZ_yQ9r0uN-main-d65185a35b24.webp"],
    [
      "jellyfish",
      "ai-sprite-20261018-1WAgDucRwcwGZ_yQ9r0uN-thumbnail-a17ad2667b43.png",
    ],
    ["undyne", "ai-sprite-20261018-8KnFxOna86ig2ierNDRvN-main-fe8e96c7eaa3.webp"],
    ["undyne", "ai-sprite-20261018-8KnFxOna86ig2ierNDRvN-thumbnail-c88e33dc1cc7.png"],
    ["brassel", "ai-sprite-20261018-Fuu-PW-W30kuQOOlN_YEP-main-85dd08f728aa.webp"],
    ["brassel", "ai-sprite-20261018-Fuu-PW-W30kuQOOlN_YEP-thumbnail-db7c60c0675a.png"],
    ["byakuho", "ai-sprite-20261018-KB4S6xvKDDhv4wDvMuQuJ-main-8ed0034cf55f.webp"],
    ["byakuho", "ai-sprite-20261018-KB4S6xvKDDhv4wDvMuQuJ-thumbnail-68b8a19ddb9e.png"],
    ["nyxara", "rOMXD5Vz5M6u7wWalTdDT.png"],
    ["nyxara", "thumbnail-3LbqumbhDTnnsEAZYIolN.png"],
    ["aery", "ai-sprite-20261018-dpp9mShY4DbLT5Ae58SCf-main-a14c4122985c.webp"],
    ["aery", "ai-sprite-20261018-dpp9mShY4DbLT5Ae58SCf-thumbnail-1a59211e89f3.png"],
    ["azir", "ai-sprite-20261018-oPeKAnZh2Gd57yX1IR9aM-main-23ada361e4ad.webp"],
    ["azir", "ai-sprite-20261018-oPeKAnZh2Gd57yX1IR9aM-thumbnail-ab1576429dd4.png"],
    ["kaeruun", "ai-sprite-20261018--DHFxpBupYMiCUxTOekGf-main-90889d0e393a.webp"],
    ["kaeruun", "ai-sprite-20261018--DHFxpBupYMiCUxTOekGf-thumbnail-14e062983c2f.png"],
    ["pyrrakai", "ai-sprite-20261018-S18oJw3ucXF3UaE4RWpIH-main-acb8b1fd80fc.webp"],
    ["pyrrakai", "ai-sprite-20261018-S18oJw3ucXF3UaE4RWpIH-thumbnail-44822ab3aa4c.png"],
    ["varkesh", "3k_CqsA7p_0YgRNcE3UYr.png"],
    ["varkesh", "thumbnail-8Rje6p7rFKcniqrJJGcHA.png"],
    ["baby-diamond", "ai-sprite-20261018-11NiR7_xqwK5N6yps12_k-main-e36d0c63a776.webp"],
    [
      "baby-diamond",
      "ai-sprite-20261018-11NiR7_xqwK5N6yps12_k-thumbnail-d56335274991.png",
    ],
    ["baby-emerald", "ai-sprite-20261018-XMlYJ6wB8XCd-iW2J9Mui-main-20f79d272835.webp"],
    [
      "baby-emerald",
      "ai-sprite-20261018-XMlYJ6wB8XCd-iW2J9Mui-thumbnail-642ad4edad2e.png",
    ],
    [
      "toto-baby-dragon",
      "ai-sprite-20261018-BuyM_4fl_NPR0BgF8oKAw-main-322317884a0d.webp",
    ],
    [
      "toto-baby-dragon",
      "ai-sprite-20261018-BuyM_4fl_NPR0BgF8oKAw-thumbnail-62b7bcebd749.png",
    ],
    [
      "monster-of-the-moon",
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzkrBVT7gTEWCgRcq1QomvB3suLUXxZJ6AS4YV",
    ],
    ["monster-of-the-moon", "thumbnail-0Rx12R5DgXXvcqnOqNAUq.png"],
    ["cinderclaw-prowler", "d6iSIL7riB5EKgzAt3QUX.png"],
    ["cinderclaw-prowler", "thumbnail-v6llZ-uxJbcMSvcwUcxJY.png"],
    ["red-fox", "Hzww9EQvYURJ7doh07TXKPBOUWGyFuM4DlL1v5HNTZhkte0z"],
    ["red-fox", "Hzww9EQvYURJeEAnmJyV3OvUJQExAi0bGoIZDF74LqSnHRdp"],
    [
      "mutated-spider",
      "ai-sprite-20261018-cljwj43ij000008ml4c2xho09-main-553094dd3b5c.webp",
    ],
    ["jurogumo", "ai-sprite-20261018-CJIymnUOxaIntPLmwABoz-main-da84a2869647.webp"],
    ["jurogumo", "ai-sprite-20261018-CJIymnUOxaIntPLmwABoz-thumbnail-b68ddb0ab8c8.png"],
    ["sandstalker", "ai-sprite-20261018-LIRaoHHoP0huRdr0vpsPm-main-bbad7f074162.webp"],
    [
      "sandstalker",
      "ai-sprite-20261018-LIRaoHHoP0huRdr0vpsPm-thumbnail-50b865799c98.png",
    ],
    ["ember-fox", "ai-sprite-20261018-AFCsgwxOdlWwV5cwxEfN8-main-986c91c5976f.webp"],
    [
      "ember-fox",
      "ai-sprite-20261018-AFCsgwxOdlWwV5cwxEfN8-thumbnail-e2b929e9f3d6.png",
    ],
    ["red-deer", "Hzww9EQvYURJ4WXu7AlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3"],
    ["red-deer", "Hzww9EQvYURJpmpakTbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D"],
    [
      "sin-of-envy-prime",
      "ai-sprite-20261018-8jH9KrbXQsckLCtzt2dYB-main-a367b8933701.webp",
    ],
    [
      "sin-of-envy-prime",
      "ai-sprite-20261018-8jH9KrbXQsckLCtzt2dYB-thumbnail-65b87a0e3ea0.png",
    ],
    ["tundra-reindeer", "Hzww9EQvYURJQliNhS6jhzBPya1rwfCIqOTU0cV5xgsMeo3u"],
    ["tundra-reindeer", "Hzww9EQvYURJck9gMtSnxBpQqGNDcTHbLmYz8uXAl3oa54ti"],
    ["sad-puppy", "ai-sprite-20261018-oY4j0GzdZ_VUQSU45lPKx-main-df6c29e810c1.webp"],
    [
      "sad-puppy",
      "ai-sprite-20261018-oY4j0GzdZ_VUQSU45lPKx-thumbnail-4f18e99f6aa5.png",
    ],
    [
      "mega-triceranuggy",
      "ai-sprite-20261018-o3f0Z2uojGwDelp3fFnxU-main-554948137db1.webp",
    ],
    [
      "mega-triceranuggy",
      "ai-sprite-20261018-o3f0Z2uojGwDelp3fFnxU-thumbnail-05fe355f75eb.png",
    ],
    ["bristleback-boar", "Hzww9EQvYURJ1zlgKAM6bo95WClq4K0wxZUmJcvThgdVenO3"],
    ["bristleback-boar", "Hzww9EQvYURJZO9XkcGaYQrBIUTu69nkMxWmS4ah0O7LVCp8"],
    ["ice-bear", "Hzww9EQvYURJdqXmGaP62PI3ciLaYzgVX8FopBADxSrGmvQl"],
    ["ice-bear", "Hzww9EQvYURJzVSXEzemvaQu94EYJs8HpxVzofny6iPtbgCZ"],
    ["dune-camel", "Hzww9EQvYURJnQltfp5mojJ0EqeDCvBrNmZaXVdY97gSpOWi"],
    ["dune-camel", "Hzww9EQvYURJwR88llT2j854CWbaITZyegfXimvd7s16cO0h"],
    ["kugatsunagi", "ai-sprite-20261018-87b1bO9k4SI81KBYNoM8M-main-902d7ba56063.webp"],
    [
      "kugatsunagi",
      "ai-sprite-20261018-87b1bO9k4SI81KBYNoM8M-thumbnail-308d3f3b4bd3.png",
    ],
    ["glimmermoth", "ai-sprite-20261018-fPHbAdToPNequ4j99Cpxp-main-2b8dbba072bf.webp"],
    [
      "glimmermoth",
      "ai-sprite-20261018-fPHbAdToPNequ4j99Cpxp-thumbnail-8ae317aed292.png",
    ],
    ["glimmermoth", "ai-sprite-20261018-lQ45KotWMFRZq26vC6uU6-main-d45a62281c70.webp"],
    [
      "glimmermoth",
      "ai-sprite-20261018-lQ45KotWMFRZq26vC6uU6-thumbnail-73008c234754.png",
    ],
    ["moonprowler", "ai-sprite-20261018-ld7Cd-yHU15NwRKyjToZs-main-712ba972678c.webp"],
    [
      "moonprowler",
      "ai-sprite-20261018-ld7Cd-yHU15NwRKyjToZs-thumbnail-735d22a2c5e8.png",
    ],
    ["moonprowler", "ai-sprite-20261018-m5TczoVfGqq-Cd4w3S1_H-main-15e856d42bea.webp"],
    [
      "moonprowler",
      "ai-sprite-20261018-m5TczoVfGqq-Cd4w3S1_H-thumbnail-c24a0e4d25c1.png",
    ],
    ["triceranuggy", "ai-sprite-20261018-TYhE00BWPfvZNpcLgf1xB-main-cbcfc46afad1.webp"],
    [
      "triceranuggy",
      "ai-sprite-20261018-TYhE00BWPfvZNpcLgf1xB-thumbnail-172e4ce4a3a3.png",
    ],
    [
      "rust-ferret",
      "ai-sprite-20261019-v3-R9JRTtK3cZubEWUMbEkfL-main-462575c801e7.webp",
    ],
    [
      "rust-ferret",
      "ai-sprite-20261019-v3-R9JRTtK3cZubEWUMbEkfL-thumbnail-49b5180b96e1.png",
    ],
    [
      "rust-ferret",
      "ai-sprite-20261019-v3-gtku8xki8WJ3K1xob5oG_-main-4de6b6a51c0d.webp",
    ],
    [
      "rust-ferret",
      "ai-sprite-20261019-v3-gtku8xki8WJ3K1xob5oG_-thumbnail-b2bc4d8ec5b8.png",
    ],
    ["owlcat", "ai-sprite-20261019-v3-HS5pnbz_JDK43lNDBEoig-main-54ec6e702cf1.webp"],
    [
      "owlcat",
      "ai-sprite-20261019-v3-HS5pnbz_JDK43lNDBEoig-thumbnail-42c165fc69b3.png",
    ],
    ["owlcat", "ai-sprite-20261019-v3-Y3P_iJ-9AyD-p77V0WxBv-main-c547fa9405e2.webp"],
    [
      "owlcat",
      "ai-sprite-20261019-v3-Y3P_iJ-9AyD-p77V0WxBv-thumbnail-5339c793abdc.png",
    ],
    ["moss-wolf", "ai-sprite-20261018-AkGY27OK7lNmxvGAcGtJr-main-021b7ed4985f.webp"],
    [
      "moss-wolf",
      "ai-sprite-20261018-AkGY27OK7lNmxvGAcGtJr-thumbnail-54656710f2f2.png",
    ],
    ["moss-wolf", "ai-sprite-20261018-jl0lSpkKsqBYl0xjONEKd-main-8201b69b8e76.webp"],
    [
      "moss-wolf",
      "ai-sprite-20261018-jl0lSpkKsqBYl0xjONEKd-thumbnail-411303edd94e.png",
    ],
    ["larry", "ai-sprite-20261018-_-LABA3r7vwogsQ4O3ALq-main-32ffee104eae.webp"],
    ["larry", "ai-sprite-20261018-_-LABA3r7vwogsQ4O3ALq-thumbnail-c52bcd1f1e76.png"],
    ["cryverin", "ai-sprite-20261018-d_rZiKu5QtovK1qQJKZEK-main-d6f0304bb8a7.webp"],
    ["cryverin", "ai-sprite-20261018-d_rZiKu5QtovK1qQJKZEK-thumbnail-65bdc77b48c7.png"],
    ["uramaru", "ai-sprite-20261018-PqybaYn519lgLjF8SDp3O-main-1816d18ab8f8.webp"],
    ["uramaru", "ai-sprite-20261018-PqybaYn519lgLjF8SDp3O-thumbnail-149a44525ec0.png"],
    [
      "ancient-wood-golem",
      "ai-sprite-20261019-v3-N9CRRwZYydlBAxxDlQ4-q-main-f13491a639d9.webp",
    ],
    [
      "ancient-wood-golem",
      "ai-sprite-20261019-v3-N9CRRwZYydlBAxxDlQ4-q-thumbnail-e8a7d87f4e6a.png",
    ],
    [
      "shrine-guardian",
      "ai-sprite-20261019-v3-MJMzOE67Cx2YP3NX8SAbh-main-62275f8e945c.webp",
    ],
    [
      "shrine-guardian",
      "ai-sprite-20261019-v3-MJMzOE67Cx2YP3NX8SAbh-thumbnail-59d692005017.png",
    ],
    ["iron-resonator", "content-uA3WLXrH9hNbHAnNkLD6Q.webp"],
    ["iron-resonator", "thumbnail-vq39U-L5zfzrJdSBt14js.png"],
    ["sandling", "ai-sprite-20261018-G8RPruFGyWX818aSlmIwJ-main-516044048eb0.webp"],
    ["sandling", "ai-sprite-20261018-G8RPruFGyWX818aSlmIwJ-thumbnail-1b903592f875.png"],
    [
      "isonade",
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzpFzeu2CToatIj3q1EcUVmCM7KRrQ2d4ObS0H",
    ],
    ["mommy-shark", "ai-sprite-20261018-4RhSfEUz7JERt9N8txxIi-main-0ca879ee5c75.webp"],
    [
      "mommy-shark",
      "ai-sprite-20261018-4RhSfEUz7JERt9N8txxIi-thumbnail-9589375d2d0b.png",
    ],
    [
      "poison-salamander",
      "ai-sprite-20261018-WsxviOuT_lkmv2TErd8L3-main-e96bb579be70.webp",
    ],
    [
      "poison-salamander",
      "ai-sprite-20261018-WsxviOuT_lkmv2TErd8L3-thumbnail-7cfed3f5f284.png",
    ],
    [
      "komodo-dragon",
      "ai-sprite-20261018-sxx4aPbgm0p71fG8yP4wp-main-7b4705f89df6.webp",
    ],
    [
      "komodo-dragon",
      "ai-sprite-20261018-sxx4aPbgm0p71fG8yP4wp-thumbnail-a1cb7dadb83b.png",
    ],
    ["reptile-king", "ai-sprite-20261018-Bq8WA_8nIM_SYGnOblCDs-main-e2767456e3cd.webp"],
    [
      "reptile-king",
      "ai-sprite-20261018-Bq8WA_8nIM_SYGnOblCDs-thumbnail-e4e337e34258.png",
    ],
    ["white-christmas-tree", "8rszGr5EN8qhMl8tFAttw.png"],
    ["cindermaw-hound", "9O50ShzZITygntGh-0_RT.png"],
    [
      "cindermaw-hound",
      "ai-sprite-20261018-13YpZRD2NcUjfCzJsV9oW-thumbnail-85bc7d1ea48e.png",
    ],
    ["cindermaw-hound", "thumbnail-Fd2RMe1VrcPdCbs3307Yo.png"],
    [
      "hellfire-hound",
      "ai-sprite-20261018--xF_-Uz5lF83yLGpQW2Z1-main-f45f00b90e65.webp",
    ],
    [
      "hellfire-hound",
      "ai-sprite-20261018--xF_-Uz5lF83yLGpQW2Z1-thumbnail-2917d7e0b82f.png",
    ],
    ["nuee", "ai-sprite-20261018-oqeo5ssoyR4XlfOEWENbp-main-53d044f23599.webp"],
    ["nuee", "ai-sprite-20261018-oqeo5ssoyR4XlfOEWENbp-thumbnail-c23eeae0ca9e.png"],
    [
      "iron-aberration",
      "ai-sprite-20261018-Rm9ejZjCEvWZD0JG3Slmm-main-9f54876023ff.webp",
    ],
    [
      "iron-aberration",
      "ai-sprite-20261018-Rm9ejZjCEvWZD0JG3Slmm-thumbnail-e365d518ba96.png",
    ],
    ["iron-aberration", "thumbnail-i-Gf9IhhVRQFhvfqcaFhL.png"],
    [
      "white-wolf",
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzZNjzN7OEvfCFMTLrpcik3uOxoG8maVq2nJR6",
    ],
    ["white-wolf", "thumbnail-DCycLZR736PJ9tEMEoMRl.png"],
    [
      "chakra-rift",
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzPdVceELO23pR7lfVXK58YSMqjdWDakGBhJAT",
    ],
    ["chakra-rift", "thumbnail-64j0C2CO8glAONdcCVX4Z.png"],
    [
      "feathered-enforcer",
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIze7ZeAL9S8VReqhaitN7XMmEsl9YOz6rxW2kD",
    ],
    ["baby-wocky", "ai-sprite-20261018-lrkoOwoDW2utSOeO_poNG-main-fc27ef0546ab.webp"],
    [
      "baby-wocky",
      "ai-sprite-20261018-lrkoOwoDW2utSOeO_poNG-thumbnail-84e0e68ed105.png",
    ],
    ["hoard-mimic", "YSiQ76pzX3Pn9VlGHwiJ9.png"],
    ["lord-pengu", "ai-sprite-20261018-R_mDOir0ApMKBiui3aLiw-main-ed714b749625.webp"],
    [
      "lord-pengu",
      "ai-sprite-20261018-R_mDOir0ApMKBiui3aLiw-thumbnail-0083ae3b5c86.png",
    ],
    [
      "shaman-knight",
      "ai-sprite-20261018-jQQD9CqybpYq_XKRGblGe-main-c35385c3e527.webp",
    ],
    [
      "shaman-knight",
      "ai-sprite-20261018-jQQD9CqybpYq_XKRGblGe-thumbnail-526529f1daf7.png",
    ],
    [
      "mr-waddles",
      "ai-sprite-20261019-v3-a0FYTNLNsLO50Ltl9X-A5-main-358b9c0da3cd.webp",
    ],
    [
      "mr-waddles",
      "ai-sprite-20261019-v3-a0FYTNLNsLO50Ltl9X-A5-thumbnail-cab03610faf2.png",
    ],
    [
      "kappa-creature",
      "ai-sprite-20261018-9zteAgVlXWDTDzxSS4Jxm-main-f289124ddeeb.webp",
    ],
    [
      "kappa-creature",
      "ai-sprite-20261018-9zteAgVlXWDTDzxSS4Jxm-thumbnail-0bdb6ce29d1a.png",
    ],
    ["luzzel", "ai-sprite-20261018-px11YTstH3oan7Bw3edRq-main-c5a3510a61b7.webp"],
    ["luzzel", "ai-sprite-20261018-px11YTstH3oan7Bw3edRq-thumbnail-da9614c0d1a9.png"],
    ["meadow-rabbit", "Hzww9EQvYURJaRTOkIYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk"],
    ["meadow-rabbit", "Hzww9EQvYURJrbBd5thuJPmdY8zI2ptZXAoEj1c6BMKvrQOx"],
    [
      "goodius-boyicus",
      "ai-sprite-20261018-W6ofbyqJ8sh2gwNh2BcEJ-main-3c6d9a5fc45c.webp",
    ],
    [
      "goodius-boyicus",
      "ai-sprite-20261018-W6ofbyqJ8sh2gwNh2BcEJ-thumbnail-51db44bef39f.png",
    ],
    ["titanboa", "ai-sprite-20261018-Gvl__65z9lZRZtPZP_zQR-main-9ccdf820b920.webp"],
    ["titanboa", "ai-sprite-20261018-Gvl__65z9lZRZtPZP_zQR-thumbnail-7b89377c39e7.png"],
    [
      "golden-tortoise",
      "ai-sprite-20261018-y07BRyFf73zFzoEJIWwNY-main-7837a8ef1bf5.webp",
    ],
    [
      "golden-tortoise",
      "ai-sprite-20261018-y07BRyFf73zFzoEJIWwNY-thumbnail-e5fc3bf3a795.png",
    ],
    [
      "wild-boar",
      "ai-sprite-20261018-clik9wzuy000109l650ds0x6x-main-e0f3959556ff.webp",
    ],
    [
      "wild-boar",
      "ai-sprite-20261018-clik9wzuy000109l650ds0x6x-thumbnail-e055a59497f6.png",
    ],
    ["wild-boar", "thumbnail-v1lrQObdYCqespC7DJwmn.png"],
    [
      "core-horror",
      "ai-sprite-20261019-v3-AQi-bHJ-5tHXtxrnc0P9E-main-c26f9dc4befc.webp",
    ],
    [
      "core-horror",
      "ai-sprite-20261019-v3-AQi-bHJ-5tHXtxrnc0P9E-thumbnail-7076d3c1e93c.png",
    ],
    ["core-horror", "thumbnail-y-10Peykohds9ae1I3n3L.png"],
    ["badgertle", "ai-sprite-20261018-g3H-6AdPLopNL92v6ig66-main-9f002cb62884.webp"],
    ["badgertle", "ai-sprite-20261018-gHPiwKQMYdf5-M1kfdom_-main-9f002cb62884.webp"],
    [
      "badgertle",
      "ai-sprite-20261018-g3H-6AdPLopNL92v6ig66-thumbnail-3f02ba87ed94.png",
    ],
    [
      "badgertle",
      "ai-sprite-20261018-gHPiwKQMYdf5-M1kfdom_-thumbnail-3f02ba87ed94.png",
    ],
    [
      "diamond-dragon",
      "ai-sprite-20261018-KluiFx_j3tHNZ1AMKaP8G-main-ac8a8197aa50.webp",
    ],
    [
      "diamond-dragon",
      "ai-sprite-20261018-ptmGFL_TzA0UdwCmfhKkB-main-ac8a8197aa50.webp",
    ],
    [
      "diamond-dragon",
      "ai-sprite-20261018-KluiFx_j3tHNZ1AMKaP8G-thumbnail-5f79d99a39c1.png",
    ],
    [
      "diamond-dragon",
      "ai-sprite-20261018-ptmGFL_TzA0UdwCmfhKkB-thumbnail-5f79d99a39c1.png",
    ],
    ["subaku-demon", "ai-sprite-20261018-zNKfCfR5EoZfF5Ulf0fLC-main-c8c30a858625.webp"],
    [
      "subaku-demon",
      "ai-sprite-20261018-zNKfCfR5EoZfF5Ulf0fLC-thumbnail-179ae2e7becb.png",
    ],
    [
      "amaterasu-totem",
      "ai-sprite-20261018-q5f2tkQmAGPp_9ey8n2aP-main-5dec5d234ae0.webp",
    ],
    [
      "core-canister",
      "ai-sprite-20261018-frc9LTxqQlM7mncG4VZGK-main-6011ef9feb19.webp",
    ],
    [
      "daikokuten-totem",
      "ai-sprite-20261018-L1oiR2oDJGmkLSSiutP4u-main-40ef0b8d73d3.webp",
    ],
    [
      "tsukuyomi-totem",
      "ai-sprite-20261018-cR_GDxFwU24HDem77k9NV-main-c14f26860ee8.webp",
    ],
    [
      "watatsumi-totem",
      "ai-sprite-20261018-FrcrpaFGmQ1HTrZnAgpxI-main-61c4db5fba5b.webp",
    ],
    [
      "underworld-gate",
      "ai-sprite-20261018-1NGM2WYa_2dakRAZFKc3f-main-ad8605801f0b.webp",
    ],
    [
      "candelabra-wraith",
      "ai-sprite-20261018-nyT-FDJIWlOxWQjDBBsCP-main-79ce8a1aac70.webp",
    ],
    ["kajioka", "ai-sprite-20261018-BYQd4zncGI2tvvoen1SEa-main-2cf86ba944be.webp"],
    [
      "fujin-totem",
      "ai-sprite-20261019-v3-9IRSL39wl4k5vLEXd-32D-main-76dcd0f5d944.webp",
    ],
    ["okami-totem", "ai-sprite-20261018-d2pm8ZOqkoIbuFHtctUkM-main-6041d399e6fd.webp"],
    ["seal-charge", "ai-sprite-20261018-wTgO-Q32caSSd0is1QIS7-main-067335f147b0.webp"],
  ] as const) {
    const avatar = new URL(file, "https://ui0arpl8sm.ufs.sh/f/").href;
    const equipment = gear.get(profile);
    expect(resolveWorldActorAppearance({ isAi: true, avatar })?.layers).toEqual([
      { slot: "body", profile, color: "brown" },
      ...(equipment ? [equipment] : []),
    ]);
    expect(resolveWorldActorAppearance({ avatar })).toBeUndefined();
  }
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatarLight:
        "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
    }),
  ).toBeUndefined();
});

it.each([
  [
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzMGhvHacLXcweuU7CfBRq2T3S1iWhVAz8GlbQ",
    "corn-collector",
    "harvest-cob",
  ],
  [
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzUKZm0L4tgG54rhZmyW79QeA2jMJuavVRloUz",
    "gobblefather",
    "sunlit-corn",
  ],
  [
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIz6g1tEQaB7NEUrDZFf5xPoqvmVXlzdJtb13hS",
    "don-giblet",
    "gilded-ledger",
  ],
  [
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIz4XahL3ZAqlIcWXTdkU8Gpz39eEjMFSVxv7r6",
    "feathered-accountant",
    "counting-kit",
  ],
  [
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzzPJaULqGCwEMtdvPNhSpnWyFZT4jsBmHgYIl",
    "tony-drumstick",
    "crisp-drumstick",
  ],
  [
    "ai-sprite-20261019-v3-H9Ozvg5YEwdaLTBKaF7aP-main-7005b755358f.webp",
    "kori-no-seirei",
    "frost-chime",
  ],
  [
    "ai-sprite-20261019-v3-H9Ozvg5YEwdaLTBKaF7aP-thumbnail-92fdc866b6ff.png",
    "kori-no-seirei",
    "frost-chime",
  ],
  [
    "ai-sprite-20261018-nwdAs6QF4NG4huwhh5vmz-main-390f497021d8.webp",
    "shimo-no-seirei",
    "starfall-scepter",
  ],
  [
    "ai-sprite-20261018-nwdAs6QF4NG4huwhh5vmz-thumbnail-d1d18d9e18aa.png",
    "shimo-no-seirei",
    "starfall-scepter",
  ],
  [
    "ai-sprite-20261019-v3-_OluNOjftyWpMim3pKLrn-main-9890c06171f4.webp",
    "garden-sentinel",
    "sentinel-leaves",
  ],
  [
    "ai-sprite-20261019-v3-_OluNOjftyWpMim3pKLrn-thumbnail-4dcab3b9fc33.png",
    "garden-sentinel",
    "sentinel-leaves",
  ],
  [
    "ai-sprite-20261018-Mzl0Xd5NeBqjsDYV__YVx-main-3f9e84e85d51.webp",
    "titanic-destruction",
    "inferno-edge",
  ],
  [
    "ai-sprite-20261018-Mzl0Xd5NeBqjsDYV__YVx-thumbnail-21b4c7b1bd58.png",
    "titanic-destruction",
    "inferno-edge",
  ],
  ["YyxuQxc-OahHuIjbv7Iti.webp", "drowned-gatekeeper", "tide-anchor"],
  ["thumbnail-F52YANI5Bw_KSKqWrkimQ.png", "drowned-gatekeeper", "tide-anchor"],
  [
    "ai-sprite-20261018-mMdDmmbqF3FPC4GsM_b4n-main-ebf381be4318.webp",
    "ethereal-spirit",
    "spirit-wisps",
  ],
  [
    "ai-sprite-20261018-mMdDmmbqF3FPC4GsM_b4n-thumbnail-46ec90a45115.png",
    "ethereal-spirit",
    "spirit-wisps",
  ],
  [
    "ai-sprite-20261018-JWdRhAsPRDODnXy0pfWVM-main-c3e3318d3aa5.webp",
    "shuten-doji",
    "crimson-sake-cup",
  ],
  [
    "ai-sprite-20261018-JWdRhAsPRDODnXy0pfWVM-thumbnail-27c59b216873.png",
    "shuten-doji",
    "crimson-sake-cup",
  ],
  [
    "ai-sprite-20261018-uyFMFCdXQecgu8YaJZoC9-main-9fb6fda3abcf.webp",
    "shaper",
    "sotek-staff",
  ],
  [
    "ai-sprite-20261018-uyFMFCdXQecgu8YaJZoC9-thumbnail-cef0333bc431.png",
    "shaper",
    "sotek-staff",
  ],
  [
    "ai-sprite-20261018-xGwIYBJ_qB6iidL3GAhy8-main-2d9d7402c73f.webp",
    "shaper",
    "shaper-staff",
  ],
  [
    "ai-sprite-20261018-xGwIYBJ_qB6iidL3GAhy8-thumbnail-a6e940413610.png",
    "shaper",
    "shaper-staff",
  ],
])("equips the matching encounter prop for %s", (file, body, equipment) => {
  const avatar = new URL(file, "https://ui0arpl8sm.ufs.sh/f/").href;
  expect(resolveWorldActorAppearance({ isAi: true, avatar })?.layers).toEqual([
    { slot: "body", profile: body, color: "brown" },
    { slot: "HAND_1", profile: equipment, color: "brown" },
  ]);
  expect(resolveWorldActorAppearance({ avatar })).toBeUndefined();
});

it("uses the native training rig for the reviewed duplicate dummy artwork", () => {
  const avatar =
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-tra93opw09262024jut5ufa8f-main-5ef5c0a7c909.webp";
  expect(resolveWorldActorAppearance({ isAi: true, avatar })?.layers).toEqual([
    { slot: "body", profile: "training-dummy", color: "brown" },
  ]);
});

it("keeps the painted target figure distinct from the practice figure and player avatars", () => {
  const image =
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-rSKiAHdA6JYDzYjhsthAW-main-70c6f7159393.webp",
    look = resolveWorldActorAppearance({ isAi: true, avatar: `${image}?width=128` });
  expect(look?.layers).toEqual([
    { slot: "body", profile: "probe-dummy", color: "brown" },
  ]);
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${image}.unrelated` }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image,
      spriteAppearance: player,
    }),
  ).toBe(player);
});

it("keeps the guard's skin, tusks, armour and cape colours independent for its exact NPC art", () => {
  const image =
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEVd7ueLfKL5D7TAFe29bymSaPCIQ846MdzGg",
    expected = resolveWorldActorAppearance({ isNpc: true, avatar: image });
  expect(expected?.layers.find((layer) => layer.slot === "body")).toEqual({
    slot: "body",
    profile: "guard-body",
    color: "moss",
  });
  expect(expected?.layers.find((layer) => layer.slot === "head")).toMatchObject({
    profile: "guard-head",
    color: "moss",
    eyes: "yellow",
    materialColors: { trim: "ivory" },
  });
  expect(expected?.layers.find((layer) => layer.slot === "BACK")).toMatchObject({
    profile: "guard-cowl",
    materialColors: { cloth: "umber", secondary: "lining" },
  });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatarLight: `${image.replace("uploadthing.b-cdn.net", "ui0arpl8sm.ufs.sh")}?width=128`,
    }),
  ).toBe(expected);
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${image}.other` }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      spriteAppearance: player,
      isAi: true,
      avatar: image,
    }),
  ).toBe(player);
});

it("selects the custom molten rig only for its authored NPC media", () => {
  const image =
      "https://uploadthing.b-cdn.net/f/184710dd-a52e-4a52-93d6-39dcab9c1012-3opsc9.webp",
    expected = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(expected?.layers).toEqual([
    { slot: "body", profile: "magma-body", color: "original" },
  ]);
  expect(
    resolveWorldActorAppearance({
      isNpc: true,
      avatarLight: `${image.replace("uploadthing.b-cdn.net", "ui0arpl8sm.ufs.sh")}?width=128`,
    }),
  ).toBe(expected);
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${image}.other` }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      spriteAppearance: player,
      isAi: true,
      avatar: image,
    }),
  ).toBe(player);
});

it.each([
  ["Hzww9EQvYURJ2rVyuJnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b8", "robe"],
  ["Hzww9EQvYURJYiZTrMOMAlNnPZ41ev6fCGcFK3hmjX9I8W7d", "robe"],
  ["Hzww9EQvYURJzutuUjlemvaQu94EYJs8HpxVzofny6iPtbgC", "robe"],
  ["Hzww9EQvYURJeCmP948yV3OvUJQExAi0bGoIZDF74LqSnHRd", "tunic-ddb2c12959"],
  ["Hzww9EQvYURJrJzcGqhuJPmdY8zI2ptZXAoEj1c6BMKvrQOx", "tunic-ddb2c12959"],
])("equips a caster only for its exact NPC art: %s", (file, costume) => {
  const image = `https://uploadthing.b-cdn.net/f/${file}`,
    look = resolveWorldActorAppearance({ isAi: true, avatar: `${image}?width=128` });
  expect(look?.layers.find((layer) => layer.slot === "CHEST")?.profile).toBe(costume);
  expect(
    look?.layers.find((layer) => layer.profile === "elemental-staff")?.materialColors,
  ).toEqual({
    wood: "brown",
    metal: "gold",
    cloth: "orange",
    secondary: "yellow",
  });
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${image}.other` }),
  ).toBeUndefined();
});

it("matches authored NPC media across the CDN host and thumbnail rendition", () => {
  const expected = resolveWorldActorAppearance({ isNpc: true, avatar });
  expect(expected?.layers.find((layer) => layer.slot === "CHEST")?.profile).toBe(
    "tunic-aad010a02b",
  );
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: `${avatar.replace("ui0arpl8sm.ufs.sh", "uploadthing.b-cdn.net")}?width=128`,
    }),
  ).toBe(expected);
  expect(
    resolveWorldActorAppearance({
      isNpc: true,
      avatarLight: avatar.replace(
        "main-fcbea1b32546.webp",
        "thumbnail-b6b3f4d1f36b.png",
      ),
    }),
  ).toBe(expected);
  expect(resolveWorldActorAppearance({ avatar })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${avatar}.unrelated` }),
  ).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: "https://example.com/ninja" }),
  ).toBeUndefined();
});

it("retains viewer-safe outfits and player clones while original summons use their own art", () => {
  const spriteAppearance = resolveSpriteAppearance({ gender: "Female" });
  expect(resolveWorldActorAppearance({ spriteAppearance })).toBe(spriteAppearance);
  expect(
    resolveWorldActorAppearance({
      spriteAppearance,
      isAi: true,
      isSummon: true,
      isOriginal: false,
      avatar,
    }),
  ).toBe(spriteAppearance);
  const summon = resolveWorldActorAppearance({
    spriteAppearance,
    isAi: true,
    isSummon: true,
    isOriginal: true,
    avatar,
  });
  expect(summon?.body).toBe("male");
  expect(
    resolveWorldActorAppearance({
      spriteAppearance,
      isAi: true,
      isSummon: true,
      isOriginal: true,
      avatar: "https://example.com/animal",
    }),
  ).toBeUndefined();
});

it("selects the articulated practice figure only for its authored NPC media", () => {
  const image =
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ICXb49Z0Jle3GyJ-rosTi-main-5ef5c0a7c909.webp",
    expected = resolveWorldActorAppearance({ isNpc: true, avatar: image });
  expect(expected?.layers).toEqual([
    { slot: "body", profile: "training-dummy", color: "brown" },
  ]);
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatarLight: image.replace(
        "main-5ef5c0a7c909.webp",
        "thumbnail-be6944d77933.png",
      ),
    }),
  ).toBe(expected);
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${image}.unrelated` }),
  ).toBeUndefined();
});

it.each([
  ["Hzww9EQvYURJ0ScE6E1grYldRWJcD6vE10SjNsXHeA9pVMfQ", "male", "katana"],
  [
    "Hzww9EQvYURJ2HlPwhynMXlcRpYmJ5do0zKw4Qx6PVEtBa9b",
    "female",
    "hairstyle-17b4801af2",
  ],
  ["Hzww9EQvYURJHzcxhkQvYURJhgs76VZtf9wxpMa13Cq0iOnr", "female", "paired-katana"],
  ["Hzww9EQvYURJUTnubyILCIhwPniJ69VxpvAbTDWkOyGzS8rM", "male", "mask"],
  ["Hzww9EQvYURJCmmHx0H26OYrIJuNP1pvSyz29edFtKbngjRc", "male", "mask"],
  ["Hzww9EQvYURJFz3mToG2iOewJtjGzvNcmEX3TBnoSfMDZPH4", "male", "tunic-43ca6c36b9"],
  ["Hzww9EQvYURJjrfOTQe4XzPI8f1v96qBot0Q3wsUp2nxu7SM", "female", "scarf"],
  ["Hzww9EQvYURJOyy9xQVHevxIThUauQkGJEBY3D2cPqy8f5sp", "male", "gloves"],
  ["Hzww9EQvYURJUWiiuGPILCIhwPniJ69VxpvAbTDWkOyGzS8r", "male", "bow-recurve-01"],
  ["Hzww9EQvYURJUWvGOYUILCIhwPniJ69VxpvAbTDWkOyGzS8r", "male", "backwear-a82035900a"],
  ["Hzww9EQvYURJQDFel1jhzBPya1rwfCIqOTU0cV5xgsMeo3u2", "male", "hair-ponytail"],
  ["Hzww9EQvYURJUWX1a0ILCIhwPniJ69VxpvAbTDWkOyGzS8rM", "male", "hair-messy"],
  ["061acfd1-d3c6-4cf7-b055-46483e03b4c4-9b12xj.png", "male", "hood"],
  ["Hzww9EQvYURJ6sTnvrDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH", "male", "weapon-428138924b"],
  ["Hzww9EQvYURJG3ShUARfoVrha0LP4mAS5KM7wtiZbUNXJxdC", "male", "dagger"],
  ["Hzww9EQvYURJpHUDxtbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D", "male", "hairstyle-484f0b39fa"],
  ["Hzww9EQvYURJQNreYGjhzBPya1rwfCIqOTU0cV5xgsMeo3u2", "female", "paired-katana"],
  ["Hzww9EQvYURJv4LkhhEmSnXwslYEpV1yOeNL8gMtqhjPdf36", "male", "trousers-21e129b314"],
  ["Hzww9EQvYURJQNsgUGjhzBPya1rwfCIqOTU0cV5xgsMeo3u2", "male", "flail"],
  ["Hzww9EQvYURJ8BzIa3Ykkp45TvAnoIBa0rtCf1lbyXYjVKQ2", "male", "hairstyle-5e22ec20ef"],
  ["Hzww9EQvYURJhItWPDMfUBdnwAX5LTajlNc4mrgzi0RJtqpM", "male", "headwear-5eefabeac6"],
  ["Hzww9EQvYURJdwDwY0P62PI3ciLaYzgVX8FopBADxSrGmvQl", "male", "great-katana"],
  ["Hzww9EQvYURJtxNzH9GUYJDfpFXWm3nrcPluEtIZqyLkaSV1", "male", "tunic-7115ecdb31"],
  ["Hzww9EQvYURJVRemPkOF2veAXohUuE59nTQHRJIYjtiG18aF", "male", "neck-wrap"],
  ["Hzww9EQvYURJvWQ2jpEmSnXwslYEpV1yOeNL8gMtqhjPdf36", "male", "back-polearm"],
  ["Hzww9EQvYURJuJlo2UCyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b", "male", "glowing-eyes"],
  ["Hzww9EQvYURJnd9XELmojJ0EqeDCvBrNmZaXVdY97gSpOWiA", "male", "shadow-body"],
  ["Hzww9EQvYURJ73xeseXKPBOUWGyFuM4DlL1v5HNTZhkte0z6", "male", "wind-mantle"],
  ["Hzww9EQvYURJ73xeseXKPBOUWGyFuM4DlL1v5HNTZhkte0z6", "male", "wind-robe"],
  ["Hzww9EQvYURJawRpwPYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk", "female", "hair-flowing"],
  ["Hzww9EQvYURJ2HWlrxcnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b", "male", "court-coat"],
  [
    "ai-sprite-20261018-gocAYWKP6NwO3YXFHfPV_-main-60ab311f15ee.webp",
    "male",
    "paired-katana",
  ],
  [
    "ai-sprite-20261018-T7TYehJfXths45JKAutZe-main-05c6b2e5aa80.webp",
    "male",
    "long-sleeved-field-wrap",
  ],
  [
    "ai-sprite-20261018-T7TYehJfXths45JKAutZe-thumbnail-99202f0704e9.png",
    "male",
    "long-sleeved-field-wrap",
  ],
  [
    "ai-sprite-20261019-v3-yTHaQ_sdw-JW0C35W-Uo9-main-6ddffd33c551.webp",
    "male",
    "long-sleeved-field-wrap",
  ],
  [
    "ai-sprite-20261019-v3-yTHaQ_sdw-JW0C35W-Uo9-thumbnail-4f1d86bbfbc6.png",
    "male",
    "long-sleeved-field-wrap",
  ],
  [
    "ai-sprite-20261018-dKEz_VsgZjrfbtxt4ldo8-main-1671c31e4f14.webp",
    "male",
    "long-sleeved-field-wrap",
  ],
  [
    "ai-sprite-20261018-dKEz_VsgZjrfbtxt4ldo8-thumbnail-351e65653d22.png",
    "male",
    "long-sleeved-field-wrap",
  ],
  [
    "ai-sprite-20261019-v3-kHYEy1VxYMXj6etdI0LUW-main-31b8c51c1a04.webp",
    "male",
    "long-sleeved-field-wrap",
  ],
  [
    "ai-sprite-20261019-v3-oLHZBrmZhEg2qpchCblNw-main-31b8c51c1a04.webp",
    "male",
    "long-sleeved-field-wrap",
  ],
  [
    "ai-sprite-20261019-v3-oLHZBrmZhEg2qpchCblNw-thumbnail-8f0fdf671bd2.png",
    "male",
    "long-sleeved-field-wrap",
  ],
  [
    "ai-sprite-20261019-v3-kHYEy1VxYMXj6etdI0LUW-thumbnail-8f0fdf671bd2.png",
    "male",
    "long-sleeved-field-wrap",
  ],
  ["content-AIIydZ6pbGGpU1JTXPNRP-0.webp", "female", "long-sleeved-field-coat"],
  ["thumbnail-adG0NzQWm_h2PD5PQdNls.png", "female", "long-sleeved-field-coat"],
  ["content-L-g9faFE3GKLVRSs-LTid-0.webp", "female", "long-sleeved-field-coat"],
  ["thumbnail-Lx9kRwgV8kZZFQcG7AuyA.png", "female", "long-sleeved-field-coat"],
  ["content-K3PiEiOZOkYKFCwVtHhT3-0.webp", "female", "long-sleeved-field-coat"],
  ["thumbnail-HC7ILE4Kl0gbYMuvaC5CW.png", "female", "long-sleeved-field-coat"],
  ["content-0V_CpyH3J27X49WFr_gHR-0.webp", "male", "long-sleeved-field-coat"],
  ["thumbnail-DR2ABx4bAgudtZcLkOqxn.png", "male", "long-sleeved-field-coat"],
] as const)(
  "retains the authored native body and equipment for %s",
  (file, body, profile) => {
    const avatar = `https://ui0arpl8sm.ufs.sh/f/${file}`;
    const appearance = resolveWorldActorAppearance({ isNpc: true, avatar });
    expect(appearance?.body).toBe(body);
    expect(appearance?.layers.some((layer) => layer.profile === profile)).toBe(true);
    expect(
      resolveWorldActorAppearance({
        isAi: true,
        avatarLight: `https://uploadthing.b-cdn.net/f/${file}?width=128`,
      }),
    ).toBe(appearance);
    expect(resolveWorldActorAppearance({ avatar })).toBeUndefined();
  },
);

it("keeps the ceremonial outfit and effect dyes separate without claiming player art", () => {
  const avatar =
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJawRpwPYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk",
    appearance = resolveWorldActorAppearance({ isAi: true, avatar });
  expect(
    appearance?.layers.find((layer) => layer.profile === "ceremonial-wrap")
      ?.materialColors,
  ).toEqual({ cloth: "white", secondary: "red", trim: "red" });
  expect(
    appearance?.layers.find((layer) => layer.profile === "crimson-aura")
      ?.materialColors,
  ).toEqual({ cloth: "crimson", secondary: "crimson-core" });
  expect(
    appearance?.layers.find((layer) => layer.profile === "pact-horns")?.materialColors,
  ).toEqual({ metal: "black", secondary: "red" });
  expect(resolveWorldActorAppearance({ avatar })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${avatar}.unrelated` }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Male" });
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar, spriteAppearance: player }),
  ).toBe(player);
});

it("keeps court clothing, headwear and staff dyes independent", () => {
  const appearance = resolveWorldActorAppearance({
    isNpc: true,
    avatar:
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ2HWlrxcnMXlcRpYmJ5do0zKw4Qx6PVEtBa9b",
  });
  expect(
    appearance?.layers.find((layer) => layer.profile === "court-coat")?.materialColors,
  ).toEqual({
    cloth: "court-purple",
    secondary: "white",
    leather: "court-red",
    trim: "gold",
  });
  expect(
    appearance?.layers.find((layer) => layer.profile === "court-tricorn")
      ?.materialColors,
  ).toEqual({ cloth: "court-red", secondary: "white", trim: "gold" });
  expect(
    appearance?.layers.find((layer) => layer.profile === "jewel-staff")?.materialColors,
  ).toEqual({
    wood: "court-purple",
    gem: "court-purple",
    metal: "gold",
    cloth: "court-blue",
  });
});

it.each([
  ["Hzww9EQvYURJQTnB4kjhzBPya1rwfCIqOTU0cV5xgsMeo3u2", "tide-blue", "tide-dark"],
  ["6f97b680-fc1b-4e9d-b91d-21910e19ab02-j1ku28.webp", "tide-white", "tide-blue"],
])(
  "keeps the authored elder outfit and dyes independent: %s",
  (file, cloth, leather) => {
    const image = `https://uploadthing.b-cdn.net/f/${file}`,
      appearance = resolveWorldActorAppearance({ isAi: true, avatar: image });
    expect(
      appearance?.layers.find((layer) => layer.profile === "tide-robe")?.materialColors,
    ).toEqual({
      cloth,
      secondary: "tide-light",
      trim: "tide-gold",
      leather,
    });
    expect(
      appearance?.layers.find((layer) => layer.profile === "tide-trident")
        ?.materialColors,
    ).toEqual({
      wood: "tide-dark",
      metal: "silver",
      trim: "tide-gold",
      gem: "tide-light",
    });
    expect(appearance?.layers.find((layer) => layer.slot === "hair")?.color).toBe(
      "white",
    );
    expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
    expect(
      resolveWorldActorAppearance({ isAi: true, avatar: `${image}.other` }),
    ).toBeUndefined();
    const player = resolveSpriteAppearance({ gender: "Male" });
    expect(
      resolveWorldActorAppearance({
        isAi: true,
        avatar: image,
        spriteAppearance: player,
      }),
    ).toBe(player);
  },
);

it("keeps the flutist's wrap, instrument and gourd dyes separate", () => {
  const image =
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQPyaAVjhzBPya1rwfCIqOTU0cV5xgsMeo3u2",
    appearance = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(
    appearance?.layers.find((layer) => layer.profile === "reed-coat")?.materialColors,
  ).toEqual({ secondary: "reed-dark", trim: "reed-edge" });
  expect(
    appearance?.layers.find((layer) => layer.profile === "bamboo-flute")
      ?.materialColors,
  ).toEqual({ trim: "binding", secondary: "bore" });
  expect(
    appearance?.layers.find((layer) => layer.profile === "hip-gourd")?.materialColors,
  ).toEqual({ trim: "cord", cloth: "tassel" });
  for (const [profile, color] of [
    ["reed-coat", "reed"],
    ["bamboo-flute", "bamboo"],
    ["hip-gourd", "gourd"],
  ])
    expect(appearance?.layers.find((layer) => layer.profile === profile)?.color).toBe(
      color,
    );
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${image}.other` }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image,
      spriteAppearance: player,
    }),
  ).toBe(player);
});

it("keeps the scorched armour, covered face and molten edge dyes independent", () => {
  const image =
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ4pHKQYlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3",
    appearance = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(
    appearance?.layers.find((layer) => layer.profile === "cinder-mail"),
  ).toMatchObject({
    color: "cinder",
    materialColors: {
      metal: "cinder-iron",
      leather: "cinder",
      trim: "ember-edge",
      gem: "ember",
    },
  });
  expect(
    appearance?.layers.find((layer) => layer.profile === "cinder-cowl")?.materialColors,
  ).toEqual({ leather: "void", trim: "ember-edge", gem: "ember" });
  expect(
    appearance?.layers.find((layer) => layer.profile === "cinder-sabre"),
  ).toMatchObject({
    color: "cinder-iron",
    materialColors: { leather: "charcoal", trim: "cinder-iron", gem: "ember" },
  });
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${image}.other` }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image,
      spriteAppearance: player,
    }),
  ).toBe(player);
});

it("keeps the flame crown, broad body and mantle bound to their exact AI artwork", () => {
  const image =
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJEl5yapLfKL5D7TAFe29bymSaPCIQ846MdzGg",
    appearance = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(appearance?.layers.find((layer) => layer.slot === "body")).toMatchObject({
    profile: "ember-body",
    color: "ember-skin",
  });
  expect(
    appearance?.layers.find((layer) => layer.profile === "ember-crown")?.materialColors,
  ).toMatchObject({ gem: "flame", secondary: "flame-core", leather: "mane" });
  expect(
    appearance?.layers.find((layer) => layer.profile === "ember-raiment")
      ?.materialColors,
  ).toEqual({ leather: "soot", trim: "oxblood", metal: "brass" });
  expect(appearance?.layers.find((layer) => layer.slot === "HAND_1")?.profile).toBe(
    "ember-cleaver",
  );
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${image}.other` }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image,
      spriteAppearance: player,
    }),
  ).toBe(player);
});

it("uses a registered light portrait only when an NPC has no primary portrait", () => {
  const avatarLight = "https://ui0arpl8sm.ufs.sh/f/thumbnail-kGjeBY9I9c1Ucgj-Dr87M.png";
  const light = { avatarLight, isAi: true };
  expect(resolveWorldActorAppearance(light)).toBeDefined();
  expect(resolveWorldActorAppearance({ ...light, isAi: false })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ ...light, avatar: "https://example.com/new.webp" }),
  ).toBeUndefined();
  expect(
    resolveWorldActorAppearance({
      ...light,
      avatarLight: avatarLight.replace("ui0arpl8sm.ufs.sh", "example.com"),
    }),
  ).toBeUndefined();
});

it("does not assign a named outfit to shared fallback artwork", () => {
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar:
        "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
    }),
  ).toBeUndefined();
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatarLight:
        "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtxxDnnmUYJDfpFXWm3nrcPluEtIZqyLkaSV1",
    })?.layers.some((layer) => layer.profile === "paired-katana"),
  ).toBe(true);
});

it.each([
  "Hzww9EQvYURJQDFel1jhzBPya1rwfCIqOTU0cV5xgsMeo3u2",
  "Hzww9EQvYURJUWX1a0ILCIhwPniJ69VxpvAbTDWkOyGzS8rM",
])("preserves the authored green hair independently of clothing for %s", (file) => {
  const appearance = resolveWorldActorAppearance({
    isNpc: true,
    avatar: `https://uploadthing.b-cdn.net/f/${file}`,
  });
  expect(appearance?.layers.find((layer) => layer.slot === "hair")?.color).toBe(
    "green",
  );
  expect(appearance?.layers.find((layer) => layer.slot === "body")?.color).toBe(
    "light",
  );
});

it.each([
  ["ai-sprite-20261018--OLzmohHbypVgSE2uc2vk-main-894aae1672d4.webp", false, null],
  ["ai-sprite-20261018-1hWItxdiMIDC8IWOsDQ0d-main-498d624d99dc.webp", false, null],
  ["ai-sprite-20261018-4BtEg_Y_S6feRX2t0Hk5p-main-847e2c5f1525.webp", false, "blue"],
  ["ai-sprite-20261018-a0aW--enMMeCkrdtq9WBF-main-d343b5b3f241.webp", false, "blue"],
  ["ai-sprite-20261018-DLo5FmA4_ApytoDvB1yKf-main-34ce4519e321.webp", true, null],
  ["ai-sprite-20261018-J0qawUtTaCQ5VuX_LqWT_-main-a2c58e1ce993.webp", false, null],
  ["ai-sprite-20261018-k39_BaK1sl9v5XJtCSVE9-main-1f2ace64b05b.webp", false, null],
  ["ai-sprite-20261018-RDjBjfdMyxSGAeP_FomvB-main-83ade87802f4.webp", true, "black"],
  ["ai-sprite-20261018-rH4BhUTsiQA2PjUqqjueY-main-f31b44f8385a.webp", false, null],
  ["ai-sprite-20261018-RNgpE8mdc6O-Sd2iH4Q00-main-d6f2f9ebc9ac.webp", true, null],
  ["ai-sprite-20261018-RR6OfD7LM1qROoWCQq6hg-main-9e537af4b87a.webp", true, null],
  ["ai-sprite-20261018-SWSUdkqrTTBpDKGH1w2yq-main-e71ba5ce8a2e.webp", false, null],
  ["ai-sprite-20261018-USYQilNC5mu6XS6b2w22M-main-d505396d7bcc.webp", false, null],
] as const)(
  "keeps field clothing and held equipment scoped to authored art %s",
  (file, hasKnife, scarf) => {
    const image = `https://uploadthing.b-cdn.net/f/${file}`;
    const look = resolveWorldActorAppearance({
      isAi: true,
      avatar: `${image}?width=128`,
    });
    expect(look?.body).toBe("male");
    expect(look?.layers.find((layer) => layer.slot === "CHEST")?.profile).toBe(
      "field-wrap-top",
    );
    expect(look?.layers.find((layer) => layer.slot === "legs")?.profile).toBe(
      "field-wrap-trousers",
    );
    expect(look?.layers.find((layer) => layer.slot === "BELT")?.profile).toBe(
      "field-sash-pouch",
    );
    expect(look?.layers.find((layer) => layer.slot === "HAND")?.profile).toBe(
      "fingerless-gloves",
    );
    expect(look?.layers.find((layer) => layer.slot === "HAND_1")?.profile).toBe(
      hasKnife ? "dagger" : undefined,
    );
    expect(look?.layers.find((layer) => layer.slot === "SHEATH")?.profile).toBe(
      file === "ai-sprite-20261018-k39_BaK1sl9v5XJtCSVE9-main-1f2ace64b05b.webp"
        ? "hip-sheathed-knife"
        : undefined,
    );
    expect(look?.layers.find((layer) => layer.slot === "NECKLACE")?.color).toBe(
      scarf ?? undefined,
    );
    expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
    expect(
      resolveWorldActorAppearance({ isAi: true, avatar: `${image}.unrelated` }),
    ).toBeUndefined();
    const player = resolveSpriteAppearance({ gender: "Female" });
    expect(
      resolveWorldActorAppearance({
        isAi: true,
        avatar: image,
        spriteAppearance: player,
      }),
    ).toBe(player);
  },
);

it.each([
  ["content-AIIydZ6pbGGpU1JTXPNRP-0.webp", "red", "hair-bob"],
  ["content-L-g9faFE3GKLVRSs-LTid-0.webp", "black", "hood"],
] as const)(
  "keeps scarf and headwear choices scoped to %s",
  (file, scarf, headwear) => {
    const avatar = `https://uploadthing.b-cdn.net/f/${file}`;
    const appearance = resolveWorldActorAppearance({ isAi: true, avatar });
    expect(appearance?.layers.find((layer) => layer.slot === "NECK")).toMatchObject({
      profile: "neck-wrap",
      color: scarf,
    });
    expect(appearance?.layers.some((layer) => layer.profile === headwear)).toBe(true);
    expect(
      appearance?.layers.find((layer) => layer.slot === "CHEST")?.materialColors,
    ).toEqual({
      cloth: "black",
      secondary: "black",
      trim: "black",
      gem: "black",
    });
    expect(
      resolveWorldActorAppearance({ isAi: true, avatar: `${avatar}.unrelated` }),
    ).toBeUndefined();
    const player = resolveSpriteAppearance({ gender: "Male" });
    expect(
      resolveWorldActorAppearance({ isAi: true, avatar, spriteAppearance: player }),
    ).toBe(player);
  },
);

it.each([
  "ai-sprite-20261018-ZhpzON3NSg4ySyMdmDo2Z-main-5d605ceaaee4.webp",
  "ai-sprite-20261018-ZhpzON3NSg4ySyMdmDo2Z-thumbnail-62ad3e9f801c.png",
])("keeps the flame brawler scoped to its exact media %s", (file) => {
  const avatar = `https://uploadthing.b-cdn.net/f/${file}`;
  const appearance = resolveWorldActorAppearance({ isAi: true, avatar });
  expect(appearance?.body).toBe("male");
  expect(appearance?.layers.find((layer) => layer.slot === "hair")).toMatchObject({
    profile: "hair-high-spikes",
    color: "orange",
  });
  expect(appearance?.layers.find((layer) => layer.slot === "CHEST")).toMatchObject({
    profile: "open-field-vest",
    materialColors: { cloth: "red", leather: "gold", secondary: "black" },
  });
  expect(appearance?.layers.find((layer) => layer.slot === "BELT")).toMatchObject({
    profile: "hanging-side-sash",
    materialColors: { cloth: "red", trim: "red" },
  });
  expect(appearance?.layers.find((layer) => layer.slot === "HAND_1")).toMatchObject({
    profile: "flame-fists",
    materialColors: { gem: "flame", secondary: "flame-core" },
  });
  expect(resolveWorldActorAppearance({ avatar })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${avatar}.unrelated` }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar, spriteAppearance: player }),
  ).toBe(player);
});

it.each([
  "ai-sprite-20261018-vSIyNIXT4Vbgq4WrwCaNQ-main-de6b31a02872.webp",
  "ai-sprite-20261018-vSIyNIXT4Vbgq4WrwCaNQ-thumbnail-09923a791e8b.png",
])("keeps the crystal brawler scoped to its exact media %s", (file) => {
  const avatar = `https://uploadthing.b-cdn.net/f/${file}`;
  const appearance = resolveWorldActorAppearance({ isAi: true, avatar });
  expect(appearance?.body).toBe("male");
  expect(appearance?.layers.find((layer) => layer.slot === "CHEST")).toMatchObject({
    profile: "open-field-vest",
    materialColors: { cloth: "black", leather: "black", secondary: "black" },
  });
  expect(appearance?.layers.find((layer) => layer.slot === "HAND_1")).toMatchObject({
    profile: "crystal-fists",
    color: "original",
  });
  expect(appearance?.layers.find((layer) => layer.slot === "beard")?.profile).toBe(
    "beard-full",
  );
  expect(appearance?.layers.find((layer) => layer.slot === "BELT")).toMatchObject({
    profile: "obi",
    color: "red",
  });
  expect(resolveWorldActorAppearance({ avatar })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${avatar}.unrelated` }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar, spriteAppearance: player }),
  ).toBe(player);
});

it.each(["38zpjSGsFIuWvgfy3iyqk.webp", "thumbnail-8NBZUsk6S53MxKm6k0ak5.png"])(
  "keeps the armoured brawler scoped to its exact media %s",
  (file) => {
    const avatar = `https://uploadthing.b-cdn.net/f/${file}`;
    const appearance = resolveWorldActorAppearance({ isAi: true, avatar });
    expect(appearance?.body).toBe("male");
    expect(appearance?.layers.find((layer) => layer.slot === "CHEST")).toMatchObject({
      profile: "close-segmented-armour",
      materialColors: { cloth: "black", metal: "black", trim: "red" },
    });
    expect(appearance?.layers.find((layer) => layer.slot === "SHOULDER")?.profile).toBe(
      "field-shoulder-guards",
    );
    expect(appearance?.layers.find((layer) => layer.slot === "ARMS")?.profile).toBe(
      "armarmour",
    );
    expect(appearance?.layers.find((layer) => layer.slot === "BACK")).toMatchObject({
      profile: "long-field-scarf",
      color: "red",
    });
    expect(resolveWorldActorAppearance({ avatar })).toBeUndefined();
    expect(
      resolveWorldActorAppearance({ isAi: true, avatar: `${avatar}.unrelated` }),
    ).toBeUndefined();
    const player = resolveSpriteAppearance({ gender: "Female" });
    expect(
      resolveWorldActorAppearance({ isAi: true, avatar, spriteAppearance: player }),
    ).toBe(player);
  },
);

it("keeps the single-shoulder wrap and back-carried staff on the monk's exact artwork", () => {
  const image =
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-gTGZvqrKmImOlBFDV5BXu-main-40f58fb8aeb2.webp";
  const look = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(look?.layers.find((layer) => layer.slot === "CHEST")).toMatchObject({
    profile: "single-shoulder-wrap",
    materialColors: { cloth: "orange", leather: "brown" },
  });
  expect(look?.layers.find((layer) => layer.slot === "BACK")?.profile).toBe(
    "back-mounted-staff",
  );
  expect(
    look?.layers.some((layer) => layer.slot === "HAND_1" || layer.slot === "hair"),
  ).toBe(false);
  expect(
    resolveWorldActorAppearance({
      isNpc: true,
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-gTGZvqrKmImOlBFDV5BXu-thumbnail-15af2fefe140.png?width=128",
    }),
  ).toBe(look);
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${image}.unrelated` }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image,
      spriteAppearance: player,
    }),
  ).toBe(player);
});

it("keeps the fitted tank and arm markings scoped to the fighter's exact artwork", () => {
  const image =
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-user_2ue4TutSeewDxpR7CqT4IhC7b-main-91bcad7dfc8a.webp";
  const look = resolveWorldActorAppearance({ isAi: true, avatar: image });
  expect(look?.body).toBe("male");
  expect(look?.layers.find((layer) => layer.slot === "CHEST")).toMatchObject({
    profile: "fitted-tank-top",
    materialColors: { cloth: "black", trim: "black", secondary: "black" },
  });
  expect(look?.layers.find((layer) => layer.slot === "TATTOO")).toMatchObject({
    profile: "spiral-arm-ink",
    color: "black",
  });
  expect(look?.layers.find((layer) => layer.slot === "facialHair")?.profile).toBe(
    "beard-full",
  );
  expect(
    look?.layers.some((layer) => layer.slot === "HAND_1" || layer.slot === "HAND_2"),
  ).toBe(false);
  expect(
    resolveWorldActorAppearance({
      isNpc: true,
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-user_2ue4TutSeewDxpR7CqT4IhC7b-thumbnail-9dc6bff2bb18.png?width=128",
    }),
  ).toBe(look);
  expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
  expect(
    resolveWorldActorAppearance({ isAi: true, avatar: `${image}.unrelated` }),
  ).toBeUndefined();
  const player = resolveSpriteAppearance({ gender: "Female" });
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar: image,
      spriteAppearance: player,
    }),
  ).toBe(player);
});

it("keeps lantern and compass outfits on their exact artwork across delivery aliases", () => {
  const families = [
    {
      profile: "oathkeeper-lantern-kit",
      images: [
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-0PZU_FvlbM3ErYGlD5r56-main-e3de85db0334.webp",
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-0PZU_FvlbM3ErYGlD5r56-thumbnail-8a9e517a1909.png",
      ],
    },
    {
      profile: "wayfinder-compass-spike-kit",
      images: [
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-v7T9_XdGMfP46em0dPuBc-main-84598d9f5e8a.webp",
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-v7T9_XdGMfP46em0dPuBc-thumbnail-1f08c23635b5.png",
        "https://ui0arpl8sm.ufs.sh/f/thumbnail-8MCW9gZoRzC_oTI7nrWPK.png",
      ],
    },
  ];
  for (const { profile, images } of families) {
    for (const image of images) {
      const look = resolveWorldActorAppearance({ isAi: true, avatar: image });
      expect(look?.layers.find((layer) => layer.slot === "HAND_1")?.profile).toBe(
        profile,
      );
      expect(look?.layers.find((layer) => layer.slot === "CHEST")?.profile).toBe(
        "tidebound-travel-coat",
      );
      expect(
        resolveWorldActorAppearance({
          isNpc: true,
          avatarLight: `${image}?width=128#face`,
        }),
      ).toBe(look);
      const unrelated = new URL(image);
      unrelated.hostname = "unrelated.example";
      expect(
        resolveWorldActorAppearance({ isAi: true, avatar: unrelated.href }),
      ).toBeUndefined();
      expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
    }
  }
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatar:
        "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
    }),
  ).toBeUndefined();
});

it.each([
  [
    "Kael Thunderfang",
    "ai-sprite-20261018-n3gOf7UqZNBErr7yTfuR7-main-cc691ce8a4cc.webp",
    "ai-sprite-20261018-n3gOf7UqZNBErr7yTfuR7-thumbnail-d1ea73f03ea9.png",
    "male",
    "tunic-08a834ade5",
    null,
    "hair-high-spikes",
  ],
  [
    "Wandering Samurai",
    "ai-sprite-20261018-nQMWgYekEooSmiQbm-GqY-main-36ba9fe26b1b.webp",
    "ai-sprite-20261018-nQMWgYekEooSmiQbm-GqY-thumbnail-ad0a3dcf129c.png",
    "male",
    "tunic-43ca6c36b9",
    "katana",
    null,
  ],
  [
    "Harbor Breaker",
    "5gxAIBuvZ5cHKFW-dyz4c.webp",
    "thumbnail-SH8AtJEETtvqV_qMaTY9H.png",
    "male",
    "tunic-08a834ade5",
    "axe",
    "hair-low-knot",
  ],
  [
    "Lockjaw Runner",
    "K25DGKIVwgDnTpLmrNwvT.webp",
    "thumbnail-OXvOqDDNnT8ZnIkYFy-H_.png",
    "male",
    "tunic-08a834ade5",
    "dagger",
    "hair-low-spikes",
  ],
  [
    "Floodcell Stalker",
    "KHZVAC_W9-rKLUJcVGPVp.webp",
    "thumbnail-28fZqMkFu3jXOh-f76fMD.png",
    "male",
    "tunic-08a834ade5",
    "dagger",
    null,
  ],
  [
    "Cinder Saboteur",
    "1BmUTmWYDfxNhwK-PWayM.webp",
    "thumbnail-W2YoHmramx4RT5D44AAty.png",
    "male",
    "tunic-08a834ade5",
    "dagger",
    "hair-low-spikes",
  ],
  [
    "Violent Outlaw",
    "ai-sprite-20261018-YGWuZN__c1OD0Y1p2CtI9-main-d20a74dd054d.webp",
    "ai-sprite-20261018-YGWuZN__c1OD0Y1p2CtI9-thumbnail-dbb7d0692a91.png",
    "male",
    "tunic-08a834ade5",
    "katana",
    null,
  ],
  [
    "Brigg Tusk",
    "content-pIFYUPRaHCsD0ZWO4Kybu-0.webp",
    "thumbnail-tdAPtqoF4bdYxk3jfh6Gb.png",
    "male",
    "tunic-08a834ade5",
    "studded-war-club",
    "hair-short",
  ],
  [
    "Nameless Ninja",
    "ai-sprite-20261019-v3-l-QeI1-lml0SMiEGL2qIh-main-b091767b7268.webp",
    "ai-sprite-20261019-v3-l-QeI1-lml0SMiEGL2qIh-thumbnail-45d195ccf380.png",
    "male",
    "long-sleeved-field-wrap",
    null,
    null,
  ],
  [
    "Hana Fireghost",
    "ai-sprite-20261018-sroLF1dVFAee1g26UiBfP-main-4401a067a22f.webp",
    "ai-sprite-20261018-sroLF1dVFAee1g26UiBfP-thumbnail-0b59a10c2d03.png",
    "female",
    "open-travel-kimono",
    null,
    "hairstyle-0f0698794a",
  ],
  [
    "Veyra",
    "ai-sprite-20261018-4Eo44biJr4J4FaJZk2iCC-main-b8baf9507f4a.webp",
    "ai-sprite-20261018-4Eo44biJr4J4FaJZk2iCC-thumbnail-a168b7150187.png",
    "female",
    "robe",
    "jewel-staff",
    "hairstyle-17b4801af2",
  ],
  [
    "Akari Fubuki",
    "ai-sprite-20261018-MkGKpH0vWRXkjpK75-WYB-main-a460fde596d8.webp",
    "ai-sprite-20261018-MkGKpH0vWRXkjpK75-WYB-thumbnail-bfc084405807.png",
    "female",
    "open-travel-kimono",
    null,
    "hair-bob",
  ],
  [
    "Mio Hoshino",
    "ai-sprite-20261018-TusExXW6jzGCbClfde7zF-main-0d2d9de6547c.webp",
    "ai-sprite-20261018-TusExXW6jzGCbClfde7zF-thumbnail-d381a4d34d98.png",
    "female",
    "student-wrap-top",
    null,
    "hair-bob",
  ],
  [
    "Kimiko",
    "ai-sprite-20261018-h0tkhn358lux6kr4xztqed3s-main-6144f84f3bf3.webp",
    "ai-sprite-20261018-h0tkhn358lux6kr4xztqed3s-thumbnail-0bc2aee45847.png",
    "female",
    "open-travel-kimono",
    "katana",
    "hairstyle-0f0698794a",
  ],
  [
    "Junko",
    "ai-sprite-20261018-rwh7txta9l7y9baz48olnaao-main-944739a9a2ae.webp",
    "ai-sprite-20261018-rwh7txta9l7y9baz48olnaao-thumbnail-679ed6b2769e.png",
    "female",
    "open-travel-kimono",
    null,
    "hairstyle-0f0698794a",
  ],
  [
    "Yuki Onna",
    "ai-sprite-20261018-OJ4mfMTWWr0sITFH8C2Au-main-14aa580ddd66.webp",
    "ai-sprite-20261018-OJ4mfMTWWr0sITFH8C2Au-thumbnail-7d715d4bad61.png",
    "female",
    "ceremonial-wrap",
    null,
    "hairstyle-0f0698794a",
  ],
  [
    "Ravena Bloodsilk",
    "ai-sprite-20261018-Vg5Tqp6mBvOJsm5zPMpdv-main-6727156fd8c8.webp",
    "ai-sprite-20261018-Vg5Tqp6mBvOJsm5zPMpdv-thumbnail-9fe48d3fa557.png",
    "female",
    "sleeved-segmented-cuirass",
    "sickle",
    "hairstyle-0f0698794a",
  ],
  [
    "Nyra Shinkai",
    "ai-sprite-20261019-v3-PyOD1yzV9rtQiiMXwW38H-main-2e944dc607fc.webp",
    "ai-sprite-20261019-v3-PyOD1yzV9rtQiiMXwW38H-thumbnail-e1f13bfbf40c.png",
    "female",
    "open-travel-kimono",
    "katana",
    "hairstyle-0f0698794a",
  ],
  [
    "Mira Kagetsu",
    "ai-sprite-20261018-V2qtmcqQ7encMGIbay1TS-main-bd36ddc3bbe7.webp",
    "ai-sprite-20261018-V2qtmcqQ7encMGIbay1TS-thumbnail-963eacc528a8.png",
    "female",
    "sleeved-segmented-cuirass",
    "katana",
    "hairstyle-0f0698794a",
  ],
  [
    "Chimebound Scout",
    "content-DmMCPGT03QeUWTUvU3LiX.webp",
    "thumbnail-wGgZ5Yp9oibuk9kJbeluA.png",
    "male",
    "segmented-field-vest",
    "sickle",
    null,
  ],
  [
    "Spiral Dust Adept",
    "ai-sprite-20261018-0Jf6KNZgKQWtVGUzFkpnk-main-ad99cd83a31d.webp",
    "ai-sprite-20261018-0Jf6KNZgKQWtVGUzFkpnk-thumbnail-9e12aa240a95.png",
    "male",
    "spiral-scout-wrap",
    null,
    null,
  ],
  [
    "Verge Prowler",
    "ai-sprite-20261018-fezkOtM7UPzwAZwBvF67e-main-914ed36ec53f.webp",
    "ai-sprite-20261018-fezkOtM7UPzwAZwBvF67e-thumbnail-76426dcb153f.png",
    "male",
    "tunic-43ca6c36b9",
    "notched-field-blade",
    "hair-messy",
  ],
  [
    "Tide Treader",
    "ai-sprite-20261018-dUy1Rx1J0vztRbsgUoata-main-3b104c791c5f.webp",
    "ai-sprite-20261018-dUy1Rx1J0vztRbsgUoata-thumbnail-b05cb3a7ba41.png",
    "male",
    "tunic-43ca6c36b9",
    "notched-field-blade",
    null,
  ],
  [
    "Lost Sky Veiled Acolyte",
    "ai-sprite-20261018-eD19dr9Iloz8xlGWvWSEf-main-3ecd4ce4f301.webp",
    "ai-sprite-20261018-eD19dr9Iloz8xlGWvWSEf-thumbnail-cccc8db99423.png",
    "male",
    "edged-field-coat",
    "jewel-staff",
    null,
  ],
  [
    "Riptide Adept",
    "ai-sprite-20261018-zz6yyKj5-IMlpmN-m3b8R-main-e555e10d3980.webp",
    "ai-sprite-20261018-zz6yyKj5-IMlpmN-m3b8R-thumbnail-8f8ed5b2aeb3.png",
    "male",
    "tunic-43ca6c36b9",
    "sword",
    null,
  ],
  [
    "Maelstrom Adept",
    "ai-sprite-20261018-PX9ZOOALHMazzkbIjdOOe-main-72d522104ec8.webp",
    "ai-sprite-20261018-PX9ZOOALHMazzkbIjdOOe-thumbnail-8e75d070f0e5.png",
    "male",
    "tunic-43ca6c36b9",
    "sword",
    null,
  ],
  [
    "Verge Breaker",
    "ai-sprite-20261018-PaRwsa2nL863gfmaXt81x-main-a9b02e261848.webp",
    "ai-sprite-20261018-PaRwsa2nL863gfmaXt81x-thumbnail-a555a81397e9.png",
    "male",
    "spiral-scout-wrap",
    "notched-field-blade",
    "hair-messy",
  ],
  [
    "Vanguard Soldier",
    "ai-sprite-20261018-aniNtcy6g3tjrhTKneEVW-main-9283dae1b548.webp",
    "ai-sprite-20261018-aniNtcy6g3tjrhTKneEVW-thumbnail-cb73a555c387.png",
    "male",
    "tunic-43ca6c36b9",
    "katana",
    "hair-low-spikes",
  ],
  [
    "Rogue Mercenary",
    "ai-sprite-20261018-lXBlGQoAunvco255zjSGN-main-a8018162c677.webp",
    "ai-sprite-20261018-lXBlGQoAunvco255zjSGN-thumbnail-a1da5ea66315.png",
    "male",
    "edged-field-coat",
    "katana",
    "hair-messy",
  ],
  [
    "Rogue Warden Commander Renzu",
    "ai-sprite-20261018-Z6OlEe7nfAGhoLdXIPHgG-main-3504194352d1.webp",
    "ai-sprite-20261018-Z6OlEe7nfAGhoLdXIPHgG-thumbnail-8577d3c91bd1.png",
    "male",
    "edged-field-coat",
    "katana",
    "hair-messy",
  ],
  [
    "Rogue Warden Gale Veil Interceptor",
    "ai-sprite-20261018-SpNR1023KCc-nS5sl8XyA-main-efe1a73024dd.webp",
    "ai-sprite-20261018-SpNR1023KCc-nS5sl8XyA-thumbnail-dc7732d0c9f2.png",
    "male",
    "spiral-scout-wrap",
    "katana",
    "hair-messy",
  ],
  [
    "Rogue Warden Gale Veil Phantom",
    "ai-sprite-20261018-agS6PmFfgqNKF0h9p6BSt-main-d627d88244c3.webp",
    "ai-sprite-20261018-agS6PmFfgqNKF0h9p6BSt-thumbnail-c920908f6f9a.png",
    "male",
    "spiral-scout-wrap",
    "notched-field-blade",
    "hair-messy",
  ],
  [
    "Rogue Warden Gale Veil Scout",
    "ai-sprite-20261018-DmYAnLRGg62nDl27yY2lb-main-e1160a4ffab7.webp",
    "ai-sprite-20261018-DmYAnLRGg62nDl27yY2lb-thumbnail-3af919474a03.png",
    "male",
    "segmented-field-vest",
    "notched-field-blade",
    "hair-ponytail",
  ],
  [
    "The Count Unmasked",
    "ai-sprite-20261018-DzhOZMl_FOPwO8XzqsGhP-main-d0425a869eb2.webp",
    "ai-sprite-20261018-DzhOZMl_FOPwO8XzqsGhP-thumbnail-4d987797f2da.png",
    "male",
    "court-coat",
    null,
    "hair-wavy",
  ],
  [
    "The Count",
    "ai-sprite-20261018-FhRaJlJJoBZgYeeqseBmz-main-5ff98cfc1881.webp",
    "ai-sprite-20261018-FhRaJlJJoBZgYeeqseBmz-thumbnail-52bb524ddb76.png",
    "male",
    "court-coat",
    null,
    "hair-parted",
  ],
  [
    "The Masked Broker",
    "PmEtjSAUMyL63kedaEEpu.webp",
    null,
    "female",
    "open-travel-kimono",
    null,
    "hair-long",
  ],
  [
    "Cult Illusionist",
    "ai-sprite-20261018-FVN_wMPLyqWzEUUZQcnBw-main-604d873d740b.webp",
    "ai-sprite-20261018-FVN_wMPLyqWzEUUZQcnBw-thumbnail-1e42f35b8e37.png",
    "male",
    "open-travel-kimono",
    "fan",
    "hair-high-spikes",
  ],
  [
    "The Whiteout Strategist",
    "HF9UXf9pW19uVIFLlnV_z.webp",
    null,
    "female",
    "open-travel-kimono",
    null,
    "hair-wavy",
  ],
  [
    "The Gale Courier",
    "ObL7BqiGb9V3XgxThz_J3.webp",
    null,
    "female",
    "open-travel-kimono",
    null,
    "hair-ponytail",
  ],
  [
    "The Salvager",
    "wHdMkNhHnxwykGYKLtXXj.webp",
    null,
    "female",
    "long-sleeved-field-wrap",
    null,
    "hair-low-knot",
  ],
  [
    "Masquerade Doorman",
    "ai-sprite-20261019-v3-wIvRTu5-w3t-ztCKLg2_F-main-4b4a6638fc6d.webp",
    "ai-sprite-20261019-v3-wIvRTu5-w3t-ztCKLg2_F-thumbnail-ecc0f8554bd8.png",
    "male",
    "court-coat",
    null,
    "hair-short",
  ],
  [
    "Cadet Tomo (Worn)",
    "TrZ-Ge_jauKFm-8-IDedI.webp",
    "thumbnail-WK-veAbTtsjxlVt0NKJXC.png",
    "male",
    "ragged-wrap-tunic",
    "staff",
    "hair-messy",
  ],
  [
    "Drowned Scribe",
    "content-rnc3jNgf5s6QLqPDGqOlF.webp",
    "thumbnail-JBKnGW2IF33LPcOHlOGoW.png",
    "male",
    "long-sleeved-field-wrap",
    null,
    "hair-short",
  ],
  [
    "redscribe",
    "ai-sprite-20261018-1Y1MowDQnf7hS5MrlBOLJ-main-bf984721a31a.webp",
    "ai-sprite-20261018-1Y1MowDQnf7hS5MrlBOLJ-thumbnail-b362144aae1d.png",
    "male",
    "sleeved-segmented-cuirass",
    "katana",
    "hair-ponytail",
  ],
  [
    "Forbidden Sorcerer",
    "ai-sprite-20261018-KH1C53S6OQKEDkZT3Ym86-main-b6f4b4a661c5.webp",
    "ai-sprite-20261018-KH1C53S6OQKEDkZT3Ym86-thumbnail-8238c4f4b53d.png",
    "male",
    "long-sleeved-field-wrap",
    "katana",
    "hair-low-knot",
  ],
  [
    "Keeper of Hushed Hours",
    "ai-sprite-20261018-s6LjnqhSW85pIxYRM76Fw-main-8f01f28cbc30.webp",
    "ai-sprite-20261018-s6LjnqhSW85pIxYRM76Fw-thumbnail-4e9e0dc58e33.png",
    "male",
    "robe",
    null,
    "hair-low-knot",
  ],
  [
    "Starless Monk",
    "ai-sprite-20261018-qQ6jMh8w6aiyr4pevwDh--main-5e6017d75ac8.webp",
    "ai-sprite-20261018-qQ6jMh8w6aiyr4pevwDh--thumbnail-6f8434fd9ff4.png",
    "male",
    "robe",
    null,
    "hair-low-knot",
  ],
  [
    "Sister Hana (Worn)",
    "mPBRrnXa7Itr5SxJWkN5U.webp",
    "thumbnail-2Zn3hQA1M_I8ReoMqeqrV.png",
    "female",
    "robe",
    null,
    "hair-low-knot",
  ],
  [
    "The Countess",
    "ai-sprite-20261018-3GgiBgw-ysNtvTqvMJYqL-main-99d690d91c42.webp",
    "ai-sprite-20261018-3GgiBgw-ysNtvTqvMJYqL-thumbnail-6d561baee61a.png",
    "female",
    "ceremonial-wrap",
    null,
    "hair-low-knot",
  ],
  [
    "Widow of the Waning Moon",
    "ai-sprite-20261018-HEjtNpXmuU4ShrOOPg8XK-main-a01066b5fe37.webp",
    "ai-sprite-20261018-HEjtNpXmuU4ShrOOPg8XK-thumbnail-bc00d64f043f.png",
    "female",
    "long-sleeved-field-wrap",
    "dagger",
    null,
  ],
  [
    "Ninjutsu Specialist",
    "ai-sprite-20261018-ZokDoe5lurxifxdivMmPE-main-40774f74fd50.webp",
    "ai-sprite-20261018-ZokDoe5lurxifxdivMmPE-thumbnail-5e43ffbbef67.png",
    "female",
    "student-wrap-top",
    "dagger",
    "hairstyle-0f0698794a",
  ],
  [
    "WindGrin",
    "ai-sprite-20261018-Ql6Lf5aSLvCjtyWEZLFlU-main-c5afa3f0fe0f.webp",
    "ai-sprite-20261018-Ql6Lf5aSLvCjtyWEZLFlU-thumbnail-97e1d63aa461.png",
    "male",
    "spiral-scout-wrap",
    "dagger",
    "hair-windswept",
  ],
  [
    "Lost Sky Kazane the False Wind",
    "ai-sprite-20261018-Tg-d1WNjvrPUQ0iN3gBk6-main-bd4a247dd066.webp",
    "ai-sprite-20261018-Tg-d1WNjvrPUQ0iN3gBk6-thumbnail-3ce34824804f.png",
    "female",
    "single-shoulder-wrap",
    "katana",
    "hairstyle-0f0698794a",
  ],
  [
    "RunStool",
    "ai-sprite-20261018-zYqnlIhpbApVIr6bBGy7j-main-3c23ed604dd2.webp",
    "ai-sprite-20261018-zYqnlIhpbApVIr6bBGy7j-thumbnail-2ee312119cdc.png",
    "male",
    "close-segmented-armour",
    null,
    null,
  ],
  [
    "embermura",
    "ai-sprite-20261018-RWNLlZPiLzKrjHa0KwjA4-main-d572d6baa3bb.webp",
    "ai-sprite-20261018-RWNLlZPiLzKrjHa0KwjA4-thumbnail-1ea467038b81.png",
    "male",
    "open-travel-kimono",
    "katana",
    "hair-windswept",
  ],
  [
    "UltChair",
    "ai-sprite-20261019-v3-ppHB1llqQfAI9IhKE06S2-main-67ef737aad72.webp",
    "ai-sprite-20261019-v3-ppHB1llqQfAI9IhKE06S2-thumbnail-b2ec00bf656c.png",
    "male",
    "field-wrap-top",
    "dagger",
    null,
  ],
  [
    "Gale Step Acolyte",
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzEuOg3K7jK2JvnHgLOldXB4NmbqQcF6a89ZUi",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-vJjYe5m8ZkxtP0OQ9ymBR.png",
    "male",
    "open-travel-kimono",
    null,
    "hair-topknot",
  ],
  [
    "Thunder Disciple",
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzedn8ox9S8VReqhaitN7XMmEsl9YOz6rxW2kD",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-3ZHJFT9WSzbgKEm2CXmQV.png",
    "male",
    "open-travel-kimono",
    null,
    "hair-topknot",
  ],
  [
    "Kaze no Seirei ",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-SAZrjNFK30GatL9QsPZlN-main-4266bd4afe06.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-SAZrjNFK30GatL9QsPZlN-thumbnail-acd4b8defa12.png",
    "female",
    "ceremonial-wrap",
    "elemental-staff",
    "hairstyle-0f0698794a",
  ],
  [
    "Hisame",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-sxd1f3plxebhw4km47pgn4k4-main-6c6cfeb5b958.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-sxd1f3plxebhw4km47pgn4k4-thumbnail-49bd8832aa7a.png",
    "male",
    "field-wrap-top",
    null,
    null,
  ],
  [
    "Ice manipulator",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-KZZnLV0hmOm0ZlyZTeU6L-main-36bf4eb25e8b.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-KZZnLV0hmOm0ZlyZTeU6L-thumbnail-f969f19b43d7.png",
    "female",
    "close-segmented-armour",
    "sword",
    "hair-windswept",
  ],
  [
    "Frost Queen*",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-E4iWdOqDGEGF4fwWGoK_y-main-7d6a53e18c41.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-E4iWdOqDGEGF4fwWGoK_y-thumbnail-97139251fd42.png",
    "female",
    "tide-robe",
    "elemental-staff",
    "hairstyle-0f0698794a",
  ],
  [
    "Mother Rime, Keeper of the Snowlings",
    "https://uploadthing.b-cdn.net/f/a9bG8UeTR7-PKjJdoyuRm.webp",
    "https://uploadthing.b-cdn.net/f/thumbnail-6etpK7fIwcbjaXaHjXOUd.png",
    "female",
    "robe",
    "jewel-staff",
    "hairstyle-0f0698794a",
  ],
  [
    " Jade",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-RWDWENhorIa5zRfeHtOU7-main-772821913a45.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-RWDWENhorIa5zRfeHtOU7-thumbnail-224a77740a5b.png",
    "female",
    "single-shoulder-wrap",
    "sword",
    "hairstyle-0f0698794a",
  ],
  [
    "The Banshee",
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzrMpolgv4fPaX5ME0GW2FRtebgh1BJNVmQkKT",
    "https://uploadthing.b-cdn.net/f/thumbnail-7IUWDRRDllQdKP8VoMW4Z.png",
    "female",
    "robe",
    null,
    "hairstyle-0f0698794a",
  ],
  [
    "Frost Grunt #1",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-TWoSVtxDpwwWInYxCTLVo-main-72200ea4486d.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-TWoSVtxDpwwWInYxCTLVo-thumbnail-7c9d03ce8f5f.png",
    "male",
    "close-segmented-armour",
    null,
    null,
  ],
  [
    "Frost Grunt #3",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-uSGVRVlHJBPP6iwvfLBr2-main-fb09be08f23f.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-uSGVRVlHJBPP6iwvfLBr2-thumbnail-f2ebbe5cb303.png",
    "male",
    "close-segmented-armour",
    null,
    null,
  ],
  [
    "Frosty Praiser",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-Pgf283U2EcKNnhacBQJmV-main-52d39fdd5312.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-Pgf283U2EcKNnhacBQJmV-thumbnail-beb2b2e5a12b.png",
    "male",
    "wind-robe",
    "frost-crescent-cleaver",
    null,
  ],
  [
    "Tempest Spear Monk",
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzbGruOw5r8tOa4n9eIYHqAV2MFXPU0gko1mGd",
    "https://uploadthing.b-cdn.net/f/thumbnail-kv2AwShjpkdbQi682ghXp.png",
    "male",
    "ceremonial-wrap",
    "patrol-leaf-spear",
    null,
  ],
  [
    "Frost Warden",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-gqOxWqXElRszsLksj83zx-main-1a4dff6e6bd2.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-gqOxWqXElRszsLksj83zx-thumbnail-90c088b189f4.png",
    "male",
    "close-segmented-armour",
    null,
    null,
  ],
  [
    "Verge Warband Captain",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7Zy5duSubprNO_HgTMYn0-main-99a66c4826d4.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7Zy5duSubprNO_HgTMYn0-thumbnail-9f23781093f3.png",
    "male",
    "tunic-43ca6c36b9",
    "katana",
    "hair-messy",
  ],
  [
    "AshenVow",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-uUFuKSWiPCrACf-q0utOv-main-4945ce573480.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-uUFuKSWiPCrACf-q0utOv-thumbnail-9e8a4af0b879.png",
    "male",
    "edged-field-coat",
    null,
    "hair-messy",
  ],
  [
    "MaskInfil",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-67y2U0eApUg6DtDPQtItV-main-b57b5f722179.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-67y2U0eApUg6DtDPQtItV-thumbnail-e3f381f900a3.png",
    "male",
    "spiral-scout-wrap",
    "notched-field-blade",
    null,
  ],
  [
    "FalseAtt",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-h8P71ZFiCsUxbGC6K30GI-main-4cff8ac4bbdf.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-h8P71ZFiCsUxbGC6K30GI-thumbnail-1efd4a7667c5.png",
    "male",
    "spiral-scout-wrap",
    "notched-field-blade",
    null,
  ],
  [
    "GaleCutter",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-N35Vvu2leTDHdr2dXK0AD-main-b82e203c9ca2.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-N35Vvu2leTDHdr2dXK0AD-thumbnail-db095152731a.png",
    "male",
    "spiral-scout-wrap",
    "notched-field-blade",
    "hair-windswept",
  ],
  [
    "Corrupted Bladesman",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-HMFa6Mu3XNvKBXvDH3-0K-main-7e9af83eb0b0.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-HMFa6Mu3XNvKBXvDH3-0K-thumbnail-9964ba7b71fa.png",
    "male",
    "cinder-mail",
    "cinder-sabre",
    "hair-messy",
  ],
  [
    "Corrupted Fist",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-DYJ0TlyhrUXlUQT20VpcN-main-b4c313cc27d1.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-DYJ0TlyhrUXlUQT20VpcN-thumbnail-babcf1d06738.png",
    "male",
    "tunic-43ca6c36b9",
    null,
    "hair-messy",
  ],
  [
    "Corrupted Flamecaller",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-5NelTeyn5V54f907iQH2w-main-598d1a9fff71.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-5NelTeyn5V54f907iQH2w-thumbnail-3921e5d16cdf.png",
    "male",
    "cinder-mail",
    null,
    null,
  ],
  [
    "War Captain",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-AuSVI02QCZNG7ftooiCtz-main-d770c474f948.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-AuSVI02QCZNG7ftooiCtz-thumbnail-11c4b425510c.png",
    "male",
    "tunic-43ca6c36b9",
    "katana",
    "hair-ponytail",
  ],
  [
    "Crown Armsmaster",
    "https://ui0arpl8sm.ufs.sh/f/5hcApRbCUCx63H_o_sec8.webp",
    null,
    "male",
    "plate",
    "axe",
    null,
  ],
  [
    "Crown Lancer",
    "https://ui0arpl8sm.ufs.sh/f/Cw4oE45NzqUlaD620cJNL.webp",
    null,
    "male",
    "tunic-43ca6c36b9",
    "leaf-spear",
    null,
  ],
  [
    "Crown Runner",
    "https://ui0arpl8sm.ufs.sh/f/MF86Oy_bOE3NZUQauinAm.webp",
    null,
    "male",
    "tunic-43ca6c36b9",
    "katana",
    null,
  ],
  [
    "Crown Vanguard",
    "https://ui0arpl8sm.ufs.sh/f/YqVPKihRQhGql_UbH-GD3.webp",
    null,
    "male",
    "tunic-43ca6c36b9",
    "cinder-sabre",
    null,
  ],
  [
    "Honor Guard",
    "https://ui0arpl8sm.ufs.sh/f/J4iBF7CPC5n3VsHfJZdjf.webp",
    null,
    "male",
    "tunic-43ca6c36b9",
    "patrol-leaf-spear",
    null,
  ],
  [
    "Samurai Guard",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-LmDfPrPIIJY-f9hzv7IJE-main-4e5cb7f3ea34.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-LmDfPrPIIJY-f9hzv7IJE-thumbnail-50526a6e56e2.png",
    "male",
    "close-segmented-armour",
    "sword",
    null,
  ],
  [
    "Thorn Bounty Hunter",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3LRn9KO0o17R4ojbzvifJ-main-8778f57b8a4f.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3LRn9KO0o17R4ojbzvifJ-thumbnail-c70c7469c043.png",
    "male",
    "edged-field-coat",
    "notched-field-blade",
    null,
  ],
  [
    "Tunnel Toll-Cutter",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-04yY9a20Yq4umVlXqCfpd-main-bda695cf315c.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-04yY9a20Yq4umVlXqCfpd-thumbnail-e540efa5c527.png",
    "male",
    "edged-field-coat",
    "notched-field-blade",
    null,
  ],
  [
    "The Rootkeeper",
    "https://ui0arpl8sm.ufs.sh/f/bP5_bSjN4KBRxQ49A7dw6.webp",
    null,
    "female",
    "ceremonial-wrap",
    null,
    "hairstyle-0f0698794a",
  ],
  [
    "The Captain",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-QY69h271Nx9uHrBeR6jwW-main-b2d624ff6f62.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-QY69h271Nx9uHrBeR6jwW-thumbnail-a7302bda6e19.png",
    "male",
    "sleeved-segmented-cuirass",
    "katana",
    "hair-ponytail",
  ],
  [
    "Daigo Muren",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7LMSPoGX6OMdjtpBu0mRs-main-8d4c7721b095.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7LMSPoGX6OMdjtpBu0mRs-thumbnail-23da6ea6a113.png",
    "male",
    "long-sleeved-field-coat",
    "katana",
    "hair-windswept",
  ],
  [
    "Kaizen Arakuro",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-jXgvKSBhhLCqhE9t4VzCX-main-f0f6a44e7702.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-jXgvKSBhhLCqhE9t4VzCX-thumbnail-294e732b8700.png",
    "male",
    "brawler-wrap-tunic",
    "katana",
    "hair-windswept",
  ],
  [
    "Pete-Za",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-GMxlkBSJ35CWS48YhKoG6-main-43e70c10e0b5.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-GMxlkBSJ35CWS48YhKoG6-thumbnail-e9608c78ae83.png",
    "male",
    "sleeved-segmented-cuirass",
    "katana",
    "hair-high-spikes",
  ],
  [
    "Sorin Vey",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-TOatobUxk7Flq7HWe4EfO-main-5bd9ce3a2053.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-TOatobUxk7Flq7HWe4EfO-thumbnail-d76cc0527950.png",
    "male",
    "long-sleeved-field-wrap",
    "katana",
    "hair-messy",
  ],
  [
    "Wayward Blade",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-uO4sBfcUGUZ7SYUTEaq4Q-main-6a3b200cfb61.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-uO4sBfcUGUZ7SYUTEaq4Q-thumbnail-6b6ec0cb942e.png",
    "male",
    "close-segmented-armour",
    "sword",
    "hair-topknot",
  ],
  [
    "Ryouichi",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-vod382vs003fpvgeujddzcas-main-3258637c4799.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-vod382vs003fpvgeujddzcas-thumbnail-f5691436527e.png",
    "male",
    "open-travel-kimono",
    null,
    "hair-messy",
  ],
  [
    "ANBU Coordinator",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-WMHV_3jN8BFtJmjdk5zuv-main-0c94404cdae1.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-WMHV_3jN8BFtJmjdk5zuv-thumbnail-9bbd4df5f746.png",
    "male",
    "segmented-field-vest",
    "katana",
    "hair-long",
  ],
  [
    "Anbu Chief",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-pUESbqbSQkf8jZ_RIatnC-main-0c94404cdae1.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-pUESbqbSQkf8jZ_RIatnC-thumbnail-9bbd4df5f746.png",
    "male",
    "segmented-field-vest",
    "katana",
    "hair-long",
  ],
  [
    "ANBU Member Crusty",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-XEF1l9ZgsrFqKiPWnanS9-main-9d9406ccd224.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-XEF1l9ZgsrFqKiPWnanS9-thumbnail-9e60e53c71bd.png",
    "male",
    "sleeved-segmented-cuirass",
    "katana",
    "hair-high-spikes",
  ],
  [
    "ANBU Member Mot-Zoella",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ZBIkFSPX25psvyIS2Is_y-main-b29d27c797e0.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ZBIkFSPX25psvyIS2Is_y-thumbnail-8053c06f190d.png",
    "male",
    "sleeved-segmented-cuirass",
    "katana",
    "hair-topknot",
  ],
  [
    "Old Ghost",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-g8l7lt-ua1ptrWvhqjrnl-main-7118349e6c67.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-g8l7lt-ua1ptrWvhqjrnl-thumbnail-965cf9a0101b.png",
    "male",
    "open-travel-kimono",
    null,
    "hair-parted",
  ],
  [
    "War Commander",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6soBZac1Wtx0Rj5A6RChu-main-89462e9d0206.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6soBZac1Wtx0Rj5A6RChu-thumbnail-14f661cc83cf.png",
    "male",
    "sleeved-segmented-cuirass",
    "katana",
    "hair-low-knot",
  ],
  [
    "The Gate Porter (Worn)",
    "https://ui0arpl8sm.ufs.sh/f/ldnRvHi_RXNArYK69n1gL.webp",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-uMt9u0xlxGURiSh1ZBvEA.png",
    "male",
    "ragged-wrap-tunic",
    "oathkeeper-lantern-kit",
    "hair-messy",
  ],
  [
    "Nightveil Sentinel",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-YvinZCoMWiz0RY8ZBP5EW-main-a9e2b7373ada.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-YvinZCoMWiz0RY8ZBP5EW-thumbnail-182e9f074496.png",
    "male",
    "close-segmented-armour",
    "sword-arming",
    "hair-low-knot",
  ],
  [
    "Warden of the First Dark",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-oi4bHe3upEhLkI-ElJuMX-main-6bc048fae741.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-oi4bHe3upEhLkI-ElJuMX-thumbnail-30776039135c.png",
    "male",
    "robe",
    null,
    "hair-low-knot",
  ],
  [
    "Hollow Lantern",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-IG5Mbfi_2lpUTnUU4_XhZ-main-8bfb1c457ed1.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-IG5Mbfi_2lpUTnUU4_XhZ-thumbnail-3637c544fce5.png",
    "male",
    "ragged-wrap-tunic",
    "oathkeeper-lantern-kit",
    "hair-low-knot",
  ],
  [
    "Thorn Ambush Captain",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6BeNEyxNcPhqcQL3q1KUM-main-8f535110b122.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6BeNEyxNcPhqcQL3q1KUM-thumbnail-4c6052a890e8.png",
    "male",
    "sleeved-segmented-cuirass",
    "weapon-c3921731e5",
    "hair-topknot",
  ],
  [
    "Moon Shrine Guardian ",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-A65jEDcPuAXRGryWd6_05-main-7d6a53e18c41.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-A65jEDcPuAXRGryWd6_05-thumbnail-97139251fd42.png",
    "female",
    "tide-robe",
    "elemental-staff",
    "hairstyle-0f0698794a",
  ],
  [
    "Mermaid Jade",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-RPyVKLWMVYK6nkznxkJas-main-772821913a45.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-RPyVKLWMVYK6nkznxkJas-thumbnail-224a77740a5b.png",
    "female",
    "single-shoulder-wrap",
    "sword",
    "hairstyle-0f0698794a",
  ],
  [
    "NyraGale",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-vo-LEVcDlA8UwZmR0A1Fk-main-373f8c962496.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-vo-LEVcDlA8UwZmR0A1Fk-thumbnail-494ee8c07a3a.png",
    "female",
    "close-segmented-armour",
    "katana",
    "hairstyle-0f0698794a",
  ],
  [
    "DawnSever",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-27wsf0Vneqm2NY0n13uDe-main-162367f19b87.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-27wsf0Vneqm2NY0n13uDe-thumbnail-adaf6b16aeb3.png",
    "female",
    "close-segmented-armour",
    "katana",
    "hairstyle-0f0698794a",
  ],
  [
    "VarosHeir",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-TFROlnvLv8Z0X5lXFoWyZ-main-e93e9f1f8115.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-TFROlnvLv8Z0X5lXFoWyZ-thumbnail-c1109dbc2d24.png",
    "male",
    "wind-robe",
    null,
    null,
  ],
  [
    "Corrupted Whisperer",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-5wQMuldqWUgqJ_ho4hsRZ-main-6f47c2324211.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-5wQMuldqWUgqJ_ho4hsRZ-thumbnail-20ad245953ca.png",
    "male",
    "ragged-wrap-tunic",
    null,
    null,
  ],
  [
    "GoahWayCult",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-ocn1mKp6x3Nbsw9LnDEeK-main-4cb3106c7c32.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-ocn1mKp6x3Nbsw9LnDEeK-thumbnail-57ad6077da76.png",
    "male",
    "spiral-scout-wrap",
    "katana",
    "hairstyle-fc1d81d2e1",
  ],
  [
    "kaitovey",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-oeK8NeH9-pUVMuCuLFQ88-main-1a94e6da1e21.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-oeK8NeH9-pUVMuCuLFQ88-thumbnail-8865e02665c1.png",
    "male",
    "wind-robe",
    "katana",
    "hair-windswept",
  ],
  [
    "Winter Crow",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-WxsmoaAoV0y8vqcWYw96y-main-a44d592648f5.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-WxsmoaAoV0y8vqcWYw96y-thumbnail-804a2a725bf9.png",
    "male",
    "close-segmented-armour",
    "sword",
    null,
  ],
  [
    "Brassmark Vaultguard",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-fOOwL00SnLUTuUQ4IK8-H-main-9b6d8877c3a7.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-fOOwL00SnLUTuUQ4IK8-H-thumbnail-da337174efc3.png",
    "male",
    "plate",
    "leaf-spear",
    null,
  ],
  [
    "Vanguard Ritual Guardian Prototype",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-tWOsBRrGGQzbZFXgcb3Cw-main-1db42f7a7246.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-tWOsBRrGGQzbZFXgcb3Cw-thumbnail-7c3de4bf1cee.png",
    "male",
    "long-sleeved-field-wrap",
    "jewel-staff",
    null,
  ],
  [
    "Warden of the Severed Dawn",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-GYCvy2Otl6hWZ2uwDS7aX-main-36c6a00d78c8.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-GYCvy2Otl6hWZ2uwDS7aX-thumbnail-b392ef5ca2c0.png",
    "male",
    "plate",
    "sword",
    "hair-long",
  ],
  [
    "The Endless Night",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-psxanDcHJH0v_MDH5YhyH-main-8daf6a1df6ec.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-psxanDcHJH0v_MDH5YhyH-thumbnail-f75e7ceef086.png",
    "male",
    "long-sleeved-field-wrap",
    "sword-arming",
    "hair-low-knot",
  ],
  [
    "Sovereign Echo of the Godstorm",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-i8oFdDcneF7YE-8VpQsu3-main-662447fc7184.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-i8oFdDcneF7YE-8VpQsu3-thumbnail-83770ba37444.png",
    "male",
    "plate",
    null,
    null,
  ],
  [
    "The Caged Sovereign",
    "https://ui0arpl8sm.ufs.sh/f/K7pkwuJFEyiJYUCG-pD_B.webp",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-CNBMKLyj5vAj-QqsTReSi.png",
    "male",
    "plate",
    "katana",
    "hair-windswept",
  ],
  [
    "The Gloaming Judge",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-axTRSadaZbUepfT40-7cM-main-4edd0cba5c5c.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-axTRSadaZbUepfT40-7cM-thumbnail-a5e84851da34.png",
    "male",
    "robe",
    "hammer",
    null,
  ],
  [
    "Vaultshade Guard II",
    "https://ui0arpl8sm.ufs.sh/f/content-Mze5A3srtyycdxFC-sMwp.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6Epsi6Q6XFmZi2XnV2EUg-thumbnail-f5af92f09187.png",
    "male",
    "plate",
    "sword",
    null,
  ],
  [
    "Mintwarden, the Sealed Sentinel",
    "https://ui0arpl8sm.ufs.sh/f/ZQiYx8TmDIV9zlQqiHDAY.png",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6Epsi6Q6XFmZi2XnV2EUg-thumbnail-f5af92f09187.png",
    "male",
    "plate",
    "sword",
    null,
  ],
  [
    "Vaultshade Guard",
    "https://ui0arpl8sm.ufs.sh/f/Y9Fl-qUUSb6HJWuOlHDUx.png",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6Epsi6Q6XFmZi2XnV2EUg-thumbnail-f5af92f09187.png",
    "male",
    "plate",
    "sword",
    null,
  ],
  [
    "Miserable Company - Zakku",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-MGpps-kXOFm4aNBYahJ0_-main-ae828c004b3c.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-MGpps-kXOFm4aNBYahJ0_-thumbnail-2b72ba4a436f.png",
    "male",
    "long-sleeved-field-wrap",
    null,
    "hair-low-knot",
  ],
  [
    "Starless Monk Ascendant",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-JU2BgfdcWsBYGeHUgHMi_-main-61b46c61cd36.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-JU2BgfdcWsBYGeHUgHMi_-thumbnail-8af9be658789.png",
    "male",
    "long-sleeved-field-wrap",
    null,
    "hair-low-knot",
  ],
  [
    "G0AHWAY",
    "https://ui0arpl8sm.ufs.sh/f/zp6KUV6D1n_kEJ4C9UHup.png",
    null,
    "male",
    "ragged-wrap-tunic",
    "dagger",
    "hair-long",
  ],
  [
    "Crowned Captain",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-fDU9jCPZtH7YHbdQPO9RF-main-25d24b15223f.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-fDU9jCPZtH7YHbdQPO9RF-thumbnail-e07350214cd7.png",
    "male",
    "plate",
    "katana",
    "hair-windswept",
  ],
  [
    "Hollow Lantern Ascendant",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-b8PGgZl8zNNr6UdWH9dBv-main-cf92ba267d7e.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-b8PGgZl8zNNr6UdWH9dBv-thumbnail-2cd8ffcdaca0.png",
    "male",
    "ragged-wrap-tunic",
    "oathkeeper-lantern-kit",
    "hair-low-knot",
  ],
  [
    "Nightveil Sentinel Ascendant",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-9yLEi0OoYxcIL0a2XYkWk-main-effaa1d55cb6.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-9yLEi0OoYxcIL0a2XYkWk-thumbnail-679d96babc30.png",
    "male",
    "close-segmented-armour",
    "sword-arming",
    "hair-low-knot",
  ],
  [
    "Frostbound Guard",
    "https://ui0arpl8sm.ufs.sh/f/b2LzvsTym65l6CqFz9IKM.webp",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-B1Mz1L2O_R5Q_PwKw8jtM.png",
    "male",
    "plate",
    "leaf-spear",
    null,
  ],
  [
    "The Crowned Captain",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-fDU9jCPZtH7YHbdQPO9RF-main-25d24b15223f.webp",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-qZjA4HfYN1Uk3tQph7NfF.png",
    "male",
    "plate",
    "katana",
    "hair-windswept",
  ],
  [
    "Warden of the Half Eclipse",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-3XMsIV6Yv4jy-uaJAe52f-main-35a087c90062.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-3XMsIV6Yv4jy-uaJAe52f-thumbnail-da7ff571d5b8.png",
    "male",
    "plate",
    "sword",
    null,
  ],
  [
    "Foundry Overseer",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-5nfTe8PUxNO4ktfL1-OgP-main-4d1117c9265c.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-5nfTe8PUxNO4ktfL1-OgP-thumbnail-3dcd47ca534c.png",
    "male",
    "plate",
    null,
    "hair-high-spikes",
  ],
  [
    "Kayaboshi",
    "https://ui0arpl8sm.ufs.sh/f/Dweb1FV9DYyMoTEoEP52t.webp",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-KmaS1ew-oAvKQ7sfatT8Z.png",
    "male",
    "scaled-serpent-cuirass",
    "great-katana",
    "hair-windswept",
  ],
  [
    "Haruto",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-s1wwyd11ljbxi9ny3qubtdhi-main-4c4390661016.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-s1wwyd11ljbxi9ny3qubtdhi-thumbnail-2199eafaac43.png",
    "male",
    "segmented-field-vest",
    "katana",
    null,
  ],
  [
    "Xerath the Infernal Talon",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-2r5LghYdi8AjThUJ4EvEU-main-281218bd810b.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-2r5LghYdi8AjThUJ4EvEU-thumbnail-35339c6e40ce.png",
    "male",
    "cinder-mail",
    "cinder-sabre",
    null,
  ],
  [
    "Axel the Elf",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ALmXM9MWha5O1jek4Ms-b-main-115d8662ea47.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ALmXM9MWha5O1jek4Ms-b-thumbnail-ca56d06763ba.png",
    "male",
    "scaled-serpent-cuirass",
    "axe",
    "hair-windswept",
  ],
  [
    "Axel the Elf-",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2funBtkr_5b5QW_7KM0Nn-main-115d8662ea47.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2funBtkr_5b5QW_7KM0Nn-thumbnail-ca56d06763ba.png",
    "male",
    "scaled-serpent-cuirass",
    "axe",
    "hair-windswept",
  ],
  [
    "Drakar of the Maw’s Flame",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Zap3M6sNddUf3G5YXAzqA-main-3a3d7ab95bf9.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Zap3M6sNddUf3G5YXAzqA-thumbnail-95bc5c4a7611.png",
    "male",
    "cinder-mail",
    "cinder-sabre",
    null,
  ],
  [
    "Sun Shrine Guardian",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-w_KKCdLoN6ReVAOP-KZ5P-main-9f45a14d09ca.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-w_KKCdLoN6ReVAOP-KZ5P-thumbnail-267c249aeafa.png",
    "male",
    "plate",
    "leaf-spear",
    null,
  ],
  [
    "Shroud Shrine Guardian",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-vP20ROJaCB7KzViQELW__-main-15a6cdf7bd42.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-vP20ROJaCB7KzViQELW__-thumbnail-ffcb85a006d1.png",
    "male",
    "plate",
    "patrol-leaf-spear",
    null,
  ],
  [
    "Ryūjin -Dragon Impact",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-rkNi32zPcZOqfHkZMgCh9-main-e1094ee8b512.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-rkNi32zPcZOqfHkZMgCh9-thumbnail-f0fcb6476ded.png",
    "male",
    "scaled-serpent-cuirass",
    "great-katana",
    null,
  ],
  [
    "EclipseOmen",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-MxxDyNdkGGi5jO6JMWIv9-main-868722bcbe47.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-MxxDyNdkGGi5jO6JMWIv9-thumbnail-69cd18c58187.png",
    "male",
    "scaled-serpent-cuirass",
    "serpent-broadsword",
    "hair-windswept",
  ],
  [
    'Asset "Sparrow"',
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-czs_soa4-j2Qq42Y_E0d9-main-3a3127522a1c.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-czs_soa4-j2Qq42Y_E0d9-thumbnail-c5621478df23.png",
    "male",
    "edged-field-coat",
    "dagger",
    null,
  ],
  [
    "Karasuō - Black Crow",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6piQnTPE4Ol18kz1_AfT6-main-36d8e2ca9296.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6piQnTPE4Ol18kz1_AfT6-thumbnail-c5044da7c811.png",
    "male",
    "scaled-serpent-cuirass",
    "serpent-broadsword",
    "hair-windswept",
  ],
  [
    "Tyrant Guard",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-XtlMPnlkDit5NBZPAgBf7-main-b658b735cb71.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-XtlMPnlkDit5NBZPAgBf7-thumbnail-a1efe4ec080c.png",
    "male",
    "plate",
    null,
    null,
  ],
  [
    "StormGuard",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-EvdnHl3slI3osBfXSKRzP-main-bdeff97d1f00.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-EvdnHl3slI3osBfXSKRzP-thumbnail-d116f6573c75.png",
    "male",
    "plate",
    "jewel-staff",
    null,
  ],
  [
    "Patient Zero",
    "https://ui0arpl8sm.ufs.sh/f/UIlp-c-DC6fmAFoiLQCWx.webp",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-c-8_7aulVK3Vu_2rp_mBx.png",
    "male",
    "ragged-wrap-tunic",
    "katana",
    "hair-messy",
  ],
  [
    "Veteran Sealwright (Echo)",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-main-5cda5e3df1ac.webp",
    null,
    "male",
    "tidebound-travel-coat",
    null,
    "hair-low-knot",
  ],
  [
    "Sealwright's Echo",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-main-5cda5e3df1ac.webp",
    null,
    "male",
    "tidebound-travel-coat",
    null,
    "hair-low-knot",
  ],
  [
    "Sealwright",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-main-5cda5e3df1ac.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-thumbnail-d8585a1cbbce.png",
    "male",
    "tidebound-travel-coat",
    null,
    "hair-low-knot",
  ],
  [
    "Veteran Sealwright",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-main-5cda5e3df1ac.webp",
    null,
    "male",
    "tidebound-travel-coat",
    null,
    "hair-low-knot",
  ],
  [
    "Rot-Touched Sealwright",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-main-5cda5e3df1ac.webp",
    null,
    "male",
    "tidebound-travel-coat",
    null,
    "hair-low-knot",
  ],
  [
    "Dagger the Elf",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-mt3fylpp3DSvKamRuYvJo-main-18502289d430.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-mt3fylpp3DSvKamRuYvJo-thumbnail-13df93667da0.png",
    "male",
    "sleeved-segmented-cuirass",
    "dagger",
    "hair-long",
  ],
  [
    "Dagger the Elf -",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-G7k1lg5nJCV0etLjuE1-I-main-18502289d430.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-G7k1lg5nJCV0etLjuE1-I-thumbnail-13df93667da0.png",
    "male",
    "sleeved-segmented-cuirass",
    "dagger",
    "hair-long",
  ],
  [
    "Glacier Shrine Guardian",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-uzAaQSkGakjsC-xUkEZgQ-main-e7cb75c6216a.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-uzAaQSkGakjsC-xUkEZgQ-thumbnail-8d55c8d04a7c.png",
    "male",
    "tide-robe",
    "elemental-staff",
    "hair-long",
  ],
  [
    "Wind Shrine Guardian",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-jTB6PFXFDNF2RsIoFhZoz-main-0f700839dd42.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-jTB6PFXFDNF2RsIoFhZoz-thumbnail-6d7fad763bbb.png",
    "female",
    "open-travel-kimono",
    "fan",
    "hair-long",
  ],
  [
    "Subaku Guard",
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzM4sGF31cLXcweuU7CfBRq2T3S1iWhVAz8Glb",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-YHxwGb2kk9iQNT3YabF9w.png",
    "male",
    "sleeved-segmented-cuirass",
    null,
    "hair-long",
  ],
  [
    "Subaku General",
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzjXr8HCImc39ZTe6WMYKBx5v7QSbuFdLykit8",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-LIabS-_RELg6xbneXMrnj.png",
    "male",
    "sleeved-segmented-cuirass",
    "katana",
    "hair-long",
  ],
  [
    "Subaku Princess",
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzezoMaEw9S8VReqhaitN7XMmEsl9YOz6rxW2k",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-oInW9JfXFgmP3YVdxnS4x.png",
    "female",
    "open-travel-kimono",
    "fan",
    "hair-long",
  ],
  [
    "Subaku Prince",
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzT6SrXREUitJKAXwp5ZWhojMyv4gO2kaPrdYn",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-xTNHMGxI5PzIP7vVWd_OO.png",
    "male",
    "sleeved-segmented-cuirass",
    "katana",
    "hair-long",
  ],
  [
    "Maia of the Pleiades ",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-mGZm1NTqwcRNkDr5bLsaQ-main-5f2587d5e159.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-mGZm1NTqwcRNkDr5bLsaQ-thumbnail-8af5cfb86078.png",
    "female",
    "robe",
    null,
    "hair-wavy",
  ],
  [
    "Moro Venomstrike",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-KmP-42NPoaW0kPZZSQlZi-main-36a7062d4366.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-KmP-42NPoaW0kPZZSQlZi-thumbnail-b25ac6f8baef.png",
    "male",
    "ragged-wrap-tunic",
    null,
    null,
  ],
  [
    "AI Loadout: Default Rotation",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-d-t1xbnAoIZWEE2F8U8iS-main-ffdb05f48f77.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-d-t1xbnAoIZWEE2F8U8iS-thumbnail-69affe0aa189.png",
    "male",
    "tunic-43ca6c36b9",
    null,
    "hair-windswept",
  ],
  [
    "AI Loadout: Default Rotation - copy",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7rTiCa1loO3kyEewmxHJH-main-ffdb05f48f77.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7rTiCa1loO3kyEewmxHJH-thumbnail-69affe0aa189.png",
    "male",
    "tunic-43ca6c36b9",
    null,
    "hair-windswept",
  ],
  [
    "Riku “Storm Rat” Naraoka",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-v4qXpimMiwLzGn9tVzebe-main-0048bcab041e.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-v4qXpimMiwLzGn9tVzebe-thumbnail-b7282acbae81.png",
    "male",
    "long-sleeved-field-wrap",
    null,
    "hair-messy",
  ],
  [
    "Izanro - Gaze into Yomi",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-4aTOYUEqgnzxgblxji-bo-main-45c39ddc0eae.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-4aTOYUEqgnzxgblxji-bo-thumbnail-b6acc7b89a38.png",
    "male",
    "ceremonial-wrap",
    null,
    "hair-windswept",
  ],
  [
    "Divine Unmeishi",
    "https://ui0arpl8sm.ufs.sh/f/_4klyO6uSAhyewLQ-6qYu.webp",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-WATKlqdJAijW0gyXlgyqP.png",
    "female",
    "ceremonial-wrap",
    null,
    "hair-wavy",
  ],
  [
    "Unmeishi",
    "https://ui0arpl8sm.ufs.sh/f/WcRihRlPNO7qFWEsAbpUr.webp",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-vnf2i5Gwoqzk_HCO6f_3w.png",
    "female",
    "ceremonial-wrap",
    null,
    "hair-wavy",
  ],
  [
    "Unmeishi Fate Clone 2",
    "https://ui0arpl8sm.ufs.sh/f/WcRihRlPNO7qFWEsAbpUr.webp",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-vnf2i5Gwoqzk_HCO6f_3w.png",
    "female",
    "ceremonial-wrap",
    null,
    "hair-wavy",
  ],
  [
    "Unmeishi Fate Clone 3",
    "https://ui0arpl8sm.ufs.sh/f/WcRihRlPNO7qFWEsAbpUr.webp",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-vnf2i5Gwoqzk_HCO6f_3w.png",
    "female",
    "ceremonial-wrap",
    null,
    "hair-wavy",
  ],
  [
    "Unmeishi Fate Clone 4",
    "https://ui0arpl8sm.ufs.sh/f/WcRihRlPNO7qFWEsAbpUr.webp",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-vnf2i5Gwoqzk_HCO6f_3w.png",
    "female",
    "ceremonial-wrap",
    null,
    "hair-wavy",
  ],
  [
    "Unmeishi Fate Clone",
    "https://ui0arpl8sm.ufs.sh/f/WcRihRlPNO7qFWEsAbpUr.webp",
    "https://ui0arpl8sm.ufs.sh/f/thumbnail-vnf2i5Gwoqzk_HCO6f_3w.png",
    "female",
    "ceremonial-wrap",
    null,
    "hair-wavy",
  ],
  [
    "Divine Yokuboshi",
    "https://uploadthing.b-cdn.net/f/4c0hmOGMzteoNyfD8d6hw.webp",
    "https://uploadthing.b-cdn.net/f/thumbnail-tfTlwP-UZwRrJp4MCDl1o.png",
    "female",
    "ceremonial-wrap",
    "dagger",
    "hair-wavy",
  ],
  [
    "Yokuboshi",
    "https://uploadthing.b-cdn.net/f/55Uzobts_jcI-H_opXvbX.webp",
    "https://uploadthing.b-cdn.net/f/thumbnail-VY33_-DAeQhIm9c6plf0e.png",
    "female",
    "ceremonial-wrap",
    "dagger",
    "hair-wavy",
  ],
  [
    "Divine Kayaboshi",
    "https://uploadthing.b-cdn.net/f/jIa64rjYC2Xq5IyF1pbnD.webp",
    "https://uploadthing.b-cdn.net/f/thumbnail-xanE-mU4ccOr2EJoykM7X.png",
    "male",
    "close-segmented-armour",
    "great-katana",
    "hair-windswept",
  ],
  [
    "Okami",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-OcS9D9dku4tM7s_JvbgLH-main-5d32c223c13e.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-OcS9D9dku4tM7s_JvbgLH-thumbnail-28174a1ef956.png",
    "female",
    "ceremonial-wrap",
    "katana",
    "hair-wavy",
  ],
  [
    "Mizu no Seirei",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-71AN-IjKcA8FrjirWLyDY-main-e04323156f1a.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-71AN-IjKcA8FrjirWLyDY-thumbnail-d489f42a7ebf.png",
    "female",
    "ceremonial-wrap",
    "jewel-staff",
    "hair-windswept",
  ],
  [
    "Quartermaster Kanabo",
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzZW0hQKOEvfCFMTLrpcik3uOxoG8maVq2nJR6",
    "https://uploadthing.b-cdn.net/f/thumbnail-ubqiIwpB1EY4lKpxEFN7x.png",
    "male",
    "close-segmented-armour",
    "studded-war-club",
    "hair-low-spikes",
  ],
  [
    "Riku Boltcarver ",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-yC4rDzEA9msp9oFIB_a1o-main-febf0a9a3a7c.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-yC4rDzEA9msp9oFIB_a1o-thumbnail-ba7a5a9a7e58.png",
    "male",
    "ragged-wrap-tunic",
    "dagger",
    "hair-windswept",
  ],
  [
    "Warden Kagori",
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzRZC2is6fGad1r48wgOYWk9q5HtJ2QcBoAKzT",
    "https://uploadthing.b-cdn.net/f/thumbnail-5F1uYKSP1FWDxa6xKKKuq.png",
    "male",
    "long-sleeved-field-coat",
    null,
    "hair-windswept",
  ],
  [
    "Verdant Fist Shinobi",
    "https://uploadthing.b-cdn.net/f/VWDTyr2-CPT8Qj3JvPsEK.webp",
    "https://uploadthing.b-cdn.net/f/thumbnail-JWQI2T3ECK_CK-vKfLPQP.png",
    "male",
    "brawler-wrap-tunic",
    null,
    "hair-ponytail",
  ],
  [
    "Violet Veil Shinobi",
    "https://uploadthing.b-cdn.net/f/ZXzddTNaazLCHlF-rWA4W.webp",
    "https://uploadthing.b-cdn.net/f/thumbnail-uL9CA_iV5VCzOa6OuhaPE.png",
    "female",
    "ceremonial-wrap",
    null,
    "hair-long",
  ],
  [
    "Crimson Blade Shinobi",
    "https://uploadthing.b-cdn.net/f/U1Ze6r_gjzHX-IzfBT3iN.webp",
    "https://uploadthing.b-cdn.net/f/thumbnail-IkNapnL9r0v5cxqyepfbs.png",
    "female",
    "close-segmented-armour",
    "katana",
    "hair-ponytail",
  ],
  [
    "Azure Sage Shinobi",
    "https://uploadthing.b-cdn.net/f/e6cp8VwGvXDXkMTzOQSJ8.webp",
    "https://uploadthing.b-cdn.net/f/thumbnail-xAqRJj854Ef73NTt6jIs2.png",
    "male",
    "ceremonial-wrap",
    null,
    "hair-topknot",
  ],
  [
    "Crown Tagwright",
    "https://uploadthing.b-cdn.net/f/OkZNMz2Mhc63nkBVZ3Lk9.webp",
    null,
    "male",
    "ragged-wrap-tunic",
    "dagger",
    null,
  ],
  [
    "Recolio",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-BUxrRsXKaEEPV01CUKbl6-main-2cfc68fccf4b.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-BUxrRsXKaEEPV01CUKbl6-thumbnail-7361fd6a3c91.png",
    "male",
    "court-coat",
    null,
    "hair-messy",
  ],
  [
    "Your Likeness",
    "https://uploadthing.b-cdn.net/f/lvsFXzN7xb2ULPGcGjFdK.webp",
    "https://uploadthing.b-cdn.net/f/thumbnail-jldcIiBKBLJgdfxLmbSvm.png",
    "male",
    "scaled-serpent-cuirass",
    "dagger",
    null,
  ],
  [
    "The First Impression",
    "https://uploadthing.b-cdn.net/f/FQz_E6Th6IhXnQWWHmJyT.webp",
    null,
    "male",
    "ceremonial-wrap",
    null,
    null,
  ],
  [
    "The Second",
    "https://uploadthing.b-cdn.net/f/gopYfpegWNAse4ykX4erP.webp",
    null,
    "male",
    "ceremonial-wrap",
    null,
    null,
  ],
  [
    "Kellan Flint",
    "https://uploadthing.b-cdn.net/f/content-u11nCsXy5LRVZE9WPBdDf-0.webp",
    "https://uploadthing.b-cdn.net/f/thumbnail-ppJ6LtG0E2yfSDNIy1YjC.png",
    "male",
    "long-sleeved-field-coat",
    "field-archer-bow",
    "hair-messy",
  ],
  [
    "Thorn Ambusher",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-zkAM4ErznMkOE3ennaAX5-main-0fa7a327368e.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-zkAM4ErznMkOE3ennaAX5-thumbnail-ea816d884e2e.png",
    "male",
    "ragged-wrap-tunic",
    "field-archer-bow",
    "hair-messy",
  ],
  [
    "Rot-Touched Foundry Warden",
    "https://uploadthing.b-cdn.net/f/lzAi8J-6y6bxAPPyL3POX.webp",
    "https://uploadthing.b-cdn.net/f/thumbnail-kGjeBY9I9c1Ucgj-Dr87M.png",
    "male",
    "leather-work-apron",
    "caged-crystal-staff",
    "hair-short",
  ],
  [
    "The Mender's Apprentice",
    "https://uploadthing.b-cdn.net/f/lzAi8J-6y6bxAPPyL3POX.webp",
    "https://uploadthing.b-cdn.net/f/thumbnail-kGjeBY9I9c1Ucgj-Dr87M.png",
    "male",
    "leather-work-apron",
    "caged-crystal-staff",
    "hair-short",
  ],
  [
    "Veteran Foundry Warden",
    "https://uploadthing.b-cdn.net/f/lzAi8J-6y6bxAPPyL3POX.webp",
    "https://uploadthing.b-cdn.net/f/thumbnail-kGjeBY9I9c1Ucgj-Dr87M.png",
    "male",
    "leather-work-apron",
    "caged-crystal-staff",
    "hair-short",
  ],
  [
    "Foundry Warden",
    "https://uploadthing.b-cdn.net/f/lzAi8J-6y6bxAPPyL3POX.webp",
    "https://uploadthing.b-cdn.net/f/thumbnail-kGjeBY9I9c1Ucgj-Dr87M.png",
    "male",
    "leather-work-apron",
    "caged-crystal-staff",
    "hair-short",
  ],
  [
    "Arsenal Keeper (Haul)",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-main-e5ee91c495de.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-thumbnail-cf69cebe4abd.png",
    "male",
    "long-sleeved-field-coat",
    "inspection-canister",
    "hair-short",
  ],
  [
    "Arsenal Keeper (Chart)",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-main-e5ee91c495de.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-thumbnail-cf69cebe4abd.png",
    "male",
    "long-sleeved-field-coat",
    "inspection-canister",
    "hair-short",
  ],
  [
    "Arsenal Keeper (Magazine)",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-main-e5ee91c495de.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-thumbnail-cf69cebe4abd.png",
    "male",
    "long-sleeved-field-coat",
    "inspection-canister",
    "hair-short",
  ],
  [
    "Arsenal Keeper",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-main-e5ee91c495de.webp",
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-thumbnail-cf69cebe4abd.png",
    "male",
    "long-sleeved-field-coat",
    "inspection-canister",
    "hair-short",
  ],
] as const)(
  "keeps %s's outfit and equipment on its exact main art and portrait",
  (_name, main, portrait, body, top, weapon, hair) => {
    const image = new URL(main, "https://ui0arpl8sm.ufs.sh/f/").href;
    const look = resolveWorldActorAppearance({ isAi: true, avatar: image });
    expect(look?.body).toBe(body);
    expect(look?.layers.find((layer) => layer.slot === "CHEST")?.profile).toBe(top);
    expect(look?.layers.find((layer) => layer.slot === "HAND_1")?.profile ?? null).toBe(
      weapon,
    );
    expect(
      look?.layers.find((layer) => layer.slot?.toLowerCase() === "hair")?.profile ??
        null,
    ).toBe(hair);
    if (portrait)
      expect(
        resolveWorldActorAppearance({
          isNpc: true,
          avatarLight: `${new URL(portrait, "https://uploadthing.b-cdn.net/f/").href}?width=128`,
        }),
      ).toBe(look);
    expect(
      resolveWorldActorAppearance({ isAi: true, avatar: `${image}.other` }),
    ).toBeUndefined();
    expect(resolveWorldActorAppearance({ avatar: image })).toBeUndefined();
    const player = resolveSpriteAppearance({ gender: "Female" });
    expect(
      resolveWorldActorAppearance({
        isAi: true,
        avatar: image,
        spriteAppearance: player,
      }),
    ).toBe(player);
  },
);

it.each([
  [
    "Maia of the Pleiades ",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-mGZm1NTqwcRNkDr5bLsaQ-main-5f2587d5e159.webp",
    "blue",
  ],
  [
    "Moro Venomstrike",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-KmP-42NPoaW0kPZZSQlZi-main-36a7062d4366.webp",
    "green",
  ],
  [
    "AI Loadout: Default Rotation",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-d-t1xbnAoIZWEE2F8U8iS-main-ffdb05f48f77.webp",
    "green",
  ],
  [
    "AI Loadout: Default Rotation - copy",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7rTiCa1loO3kyEewmxHJH-main-ffdb05f48f77.webp",
    "green",
  ],
] as const)("keeps %s's authored skin palette", (_name, avatar, color) => {
  const appearance = resolveWorldActorAppearance({ isAi: true, avatar });
  expect(appearance?.layers.find((layer) => layer.slot === "body")).toMatchObject({
    profile: "body",
    color,
  });
});

it("keeps a full leg layer beneath the split apron when its bib covers the hips", () => {
  const aprons = worldNpcAppearances.filter(({ appearance }) =>
    appearance.layers.some((layer) => layer.profile === "leather-work-apron"),
  );
  expect(aprons.length).toBeGreaterThan(0);
  for (const { appearance } of aprons) {
    expect(appearance.layers.find((layer) => layer.slot === "legs")?.profile).toBe(
      "pants",
    );
  }
});

it("limits fitted dungeon outfits to their own images and thumbnails", () => {
  for (const [image, thumbnail, profile] of [
    [
      "0tzd8oDeiVIz5ShLwG3k4sAT0ftkQShaR5EpVFJWLueXM6co",
      "thumbnail-9Vc74gDCmLZboby4BRje9.png",
      "sash",
    ],
    [
      "0tzd8oDeiVIzPdc6U4YLO23pR7lfVXK58YSMqjdWDakGBhJA",
      "thumbnail-ZcnO756FBRnsTIQSimdLt.png",
      "ragged-guard-sash",
    ],
  ]) {
    const original = resolveWorldActorAppearance({
      isAi: true,
      avatar: `https://bbenpyo9uu.ufs.sh/f/${image}`,
    });
    expect(original?.layers.find((layer) => layer.slot === "WAIST")?.profile).toBe(
      profile,
    );
    expect(
      resolveWorldActorAppearance({
        isNpc: true,
        avatarLight: `https://ui0arpl8sm.ufs.sh/f/${thumbnail}`,
      }),
    ).toBe(original);
    expect(
      resolveWorldActorAppearance({
        isAi: true,
        avatar: `https://ui0arpl8sm.ufs.sh/f/${image}`,
      }),
    ).toBeUndefined();
  }
});

it("resolves every registered portrait independently without replacing an unknown main image", () => {
  for (const { files, appearance } of worldNpcAppearances) {
    for (const file of files) {
      const avatarLight = new URL(file, "https://uploadthing.b-cdn.net/f/").href;
      expect(resolveWorldActorAppearance({ isAi: true, avatarLight })).toBe(appearance);
      expect(
        resolveWorldActorAppearance({
          isAi: true,
          avatar: "https://example.org/unknown.webp",
          avatarLight,
        }),
      ).toBeUndefined();
      expect(resolveWorldActorAppearance({ avatarLight })).toBeUndefined();
    }
  }
});

it("maps verified portrait aliases only when the main image is absent", () => {
  const avatarLight = "https://ui0arpl8sm.ufs.sh/f/thumbnail-DNDLfPFFk-7W8jnmpP8UE.png";
  const crew = resolveWorldActorAppearance({ isAi: true, avatarLight });
  expect(crew).toBeDefined();
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-xjpQJvQRDB7CkTLmaaqrq.png",
    }),
  ).toEqual(crew);
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatarLight,
      avatar: "https://ui0arpl8sm.ufs.sh/f/unregistered.webp",
    }),
  ).toBeUndefined();
  expect(resolveWorldActorAppearance({ avatarLight })).toBeUndefined();
  for (const file of [
    "ai-sprite-20261019-v3-7oiYCe2ls73QiFhQVRnEf-thumbnail-53ae8a99c088.png",
    "ai-sprite-20261018-CGwy1W4e2ZGtJkwe6QB1_-thumbnail-c393626d14aa.png",
    "630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
  ]) {
    expect(
      resolveWorldActorAppearance({
        isAi: true,
        avatarLight: `https://ui0arpl8sm.ufs.sh/f/${file}`,
      }),
    ).toBeUndefined();
  }
});
