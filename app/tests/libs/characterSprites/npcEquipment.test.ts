import { expect, it } from "bun:test";
import { resolveNpcEquipment } from "@/libs/characterSprites/npcEquipment";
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
