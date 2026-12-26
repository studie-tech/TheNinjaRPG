import { expect, it } from "bun:test";
import { spriteActionAnimation } from "@/libs/characterSprites/actions";
import { capturedActorAppearance } from "@/libs/characterSprites/actor";
import { resolveCharacterFeatures } from "@/libs/characterSprites/features";
import {
  captureNpcOutfit,
  resolveNpcEquipment,
} from "@/libs/characterSprites/npcEquipment";
import { resolveWorldActorAppearance } from "@/libs/rendering/world3d/actorAppearance";

const avatar = "https://ui0arpl8sm.ufs.sh/f/lzAi8J-6y6bxAPPyL3POX.webp";
const item = {
  slot: "CHEST",
  characterProfile: "leather-work-apron",
  characterColor: "black",
  characterMaterialColors: { cloth: "black", trim: "silver" },
} as const;
const npc = { isAi: true, avatar, cosmeticSlots: [{ slot: "CHEST", item }] };

it("inherits per-material variant choices without changing another actor using the same artwork", () => {
  const original = resolveWorldActorAppearance(npc);
  const result = resolveNpcEquipment({
    ...npc,
    cosmeticSlots: [
      {
        slot: "CHEST",
        item,
        variant: {
          characterProfile: "AUTO",
          characterMaterialColors: { trim: "gold" },
        },
      },
    ],
  });
  expect(result?.layers.filter((x) => x.slot === "CHEST")).toEqual([
    {
      slot: "CHEST",
      profile: item.characterProfile,
      color: "black",
      materialColors: { cloth: "black", trim: "gold" },
    },
  ]);
  expect(result?.layers.filter((x) => x.slot !== "CHEST")).toEqual(
    original?.layers.filter((x) => x.slot !== "CHEST"),
  );
  expect(original?.layers.find((x) => x.slot === "CHEST")?.materialColors?.trim).toBe(
    "silver",
  );
});
it("keeps the normal fallback for absent, incompatible, suppressed and unknown looks", () => {
  expect(resolveNpcEquipment({ ...npc, cosmeticSlots: [] })).toBeUndefined();
  expect(
    resolveNpcEquipment({ ...npc, cosmeticSlots: [{ slot: "HEAD", item }] }),
  ).toBeUndefined();
  expect(
    resolveNpcEquipment({
      ...npc,
      cosmeticSlots: [{ slot: "CHEST", item, variant: { characterProfile: "NONE" } }],
    }),
  ).toBeUndefined();
  expect(resolveNpcEquipment({ ...npc, avatar: `${avatar}.changed` })).toBeUndefined();
  expect(resolveNpcEquipment({ ...npc, isAi: false })).toBeUndefined();
  expect(
    resolveNpcEquipment({
      ...npc,
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ICXb49Z0Jle3GyJ-rosTi-main-5ef5c0a7c909.webp",
    }),
  ).toBeUndefined();
});

it("replaces base garments in place and keeps the face separate from headgear", () => {
  const visual = resolveNpcEquipment({
    ...npc,
    cosmeticSlots: [
      {
        slot: "LEGS",
        item: {
          slot: "LEGS",
          characterProfile: "panelled-field-trousers",
          characterColor: "blue",
        },
      },
      {
        slot: "FEET",
        item: {
          slot: "FEET",
          characterProfile: "shoes-9c8907d1e0",
          characterColor: "red",
        },
      },
      {
        slot: "HEAD",
        item: {
          slot: "HEAD",
          characterProfile: "rounded-hood",
          characterColor: "black",
        },
      },
    ],
  });
  const base = resolveWorldActorAppearance(npc);
  expect(visual?.layers.map((x) => x.slot)).toEqual(base?.layers.map((x) => x.slot));
  expect(visual?.layers.find((x) => x.slot === "head")).toEqual(
    base?.layers.find((x) => x.slot === "head"),
  );
  expect(visual?.layers.find((x) => x.slot === "HEAD")?.profile).toBe("rounded-hood");
  expect(visual?.layers.find((x) => x.slot === "feet")?.color).toBe("red");
  expect(visual?.layers.find((x) => x.slot === "legs")?.color).toBe("blue");
});

it.each(["LEGS", "FEET"])(
  "restores the original %s garment only for a listed override awaiting a model",
  (slot) => {
    const saved = resolveNpcEquipment({
      ...npc,
      cosmeticSlots: [{ slot, item: { slot, characterProfile: "unconverted" } }],
    })!;
    const original = resolveWorldActorAppearance(npc)!;
    expect(
      resolveCharacterFeatures(
        saved,
        (id) => id !== "unconverted",
        (id) => id === "unconverted",
      ),
    ).toEqual(original);
    expect(resolveCharacterFeatures(saved, () => true)).toBe(saved);
    expect(
      resolveCharacterFeatures(
        saved,
        (id) => id !== "unconverted",
        () => false,
      ),
    ).toEqual(saved);
  },
);

it("allows only fitted inventory slots and gives staff cosmetics priority", () => {
  const actor = {
    isAi: true,
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIz5ShLwG3k4sAT0ftkQShaR5EpVFJWLueXM6co",
    items: [
      {
        id: "mechanical",
        equipped: "CHEST",
        item: { slot: "CHEST", characterProfile: "robe" },
      },
      {
        id: "sash",
        equipped: "WAIST",
        activeVariantId: "dye",
        item: {
          slot: "WAIST",
          characterProfile: "sash",
          variants: [{ id: "dye", characterColor: "blue" }],
        },
      },
    ],
  };
  const worn = resolveNpcEquipment(actor);
  expect(worn?.layers.find((l) => l.slot === "WAIST")?.color).toBe("blue");
  expect(worn?.layers.find((l) => l.slot === "CHEST")?.profile).toBe(
    "leather-work-apron",
  );
  for (const item of [
    null,
    { slot: "HEAD", characterProfile: "helmet" },
    { slot: "WAIST", characterProfile: "NONE" },
  ]) {
    expect(
      resolveNpcEquipment({ ...actor, cosmeticSlots: [{ slot: "WAIST", item }] }),
    ).toEqual(worn);
  }
  const cosmetic = resolveNpcEquipment({
    ...actor,
    cosmeticSlots: [
      {
        slot: "WAIST",
        item: { slot: "WAIST", characterProfile: "belt", characterColor: "red" },
      },
    ],
  });
  expect(cosmetic?.layers.filter((l) => l.slot === "WAIST")).toEqual([
    { slot: "WAIST", profile: "belt", color: "red" },
  ]);
  expect(
    resolveNpcEquipment({
      ...actor,
      items: actor.items.map((x) => ({ ...x, storedAtHome: true })),
    }),
  ).toBeUndefined();
  expect(resolveNpcEquipment({ ...actor, avatar })).toBeUndefined();
});

it.each([
  ["content-DmMCPGT03QeUWTUvU3LiX.webp", "sickle"],
  ["content-vbeLKbGzdqybYdzHXB43D.webp", "bell-hammer"],
  ["content-FXT177HCfitw5HcwRPNGs.webp", "resonance-fork"],
])(
  "captures the portrait weapon on %s for basic strikes and summon replays",
  (file, profile) => {
    const template = { isAi: true, avatar: `https://uploadthing.b-cdn.net/f/${file}` };
    const spriteAppearance = captureNpcOutfit(template);
    const look = capturedActorAppearance({
      ...template,
      isSummon: true,
      isOriginal: true,
      spriteAppearance,
    });
    const hand = look?.layers.find((layer) => layer.slot === "HAND_1");
    expect(hand?.profile).toBe(profile);
    expect(
      spriteActionAnimation(
        { id: "basicAttack", type: "basic", effects: [] },
        hand?.profile,
      ),
    ).toBe("slash");
    expect(captureNpcOutfit({ ...template, isAi: false })).toBeUndefined();
    expect(captureNpcOutfit({ ...template, avatar: "unknown" })).toBeUndefined();
  },
);
