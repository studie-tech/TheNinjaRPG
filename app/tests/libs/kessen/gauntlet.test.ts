import { expect, it } from "bun:test";
import { starterDeck } from "@/libs/kessen/deck";
import { gauntletNpcs } from "@/libs/kessen/gauntlet";
import { npcLockReason } from "@/libs/kessen/npcs";
import { kessenGauntletConfigurationSchema } from "@/validators/kessenGauntlet";
import { KESSEN_SEED_CATALOG } from "./fixtures/catalog";

const configuration = {
  mapImage: "",
  boardImage: "",
  opponents: [
    {
      aiId: "guard",
      location: "Gate",
      tier: "CHUNIN" as const,
      x: 30,
      y: 40,
      ...starterDeck("AKIKAZE"),
    },
  ],
};
const ais = [
  { userId: "guard", username: "Guard", avatar: "portrait", npcTitle: "Gatekeeper" },
];
it("uses current Gauntlet AI identities, map positions and difficulty-based card drops", () => {
  const [npc] = gauntletNpcs(configuration, ais, KESSEN_SEED_CATALOG);
  expect(npc?.position).toEqual({ x: 30, y: 40 });
  expect(npc?.standard.dropTable).toBe("ADEPT");
  expect(
    npcLockReason(npc!, "standard", {
      lessonCompleted: false,
      beaten: [],
      ascendedBeaten: [],
      homeFaction: null,
    }),
  ).toBe("Beat Kazehiko.");
  expect(gauntletNpcs(configuration, [], KESSEN_SEED_CATALOG)).toEqual([]);
});
it("accepts only game media URLs and bounded, unique opponents", () => {
  expect(kessenGauntletConfigurationSchema.safeParse(configuration).success).toBe(true);
  for (const mapImage of [
    "https://example.com/f/image.webp",
    "https://uploadthing.b-cdn.net.evil.com/f/image.webp",
    "https://uploadthing.b-cdn.net/f/image.webp?width=1",
    "javascript:alert(1)",
  ])
    expect(
      kessenGauntletConfigurationSchema.safeParse({ ...configuration, mapImage })
        .success,
    ).toBe(false);
  expect(
    kessenGauntletConfigurationSchema.safeParse({
      ...configuration,
      opponents: [configuration.opponents[0], configuration.opponents[0]],
    }).success,
  ).toBe(false);
});

it("rejects AI identifiers that would exceed persisted NPC keys", () => {
  const opponent = { ...configuration.opponents[0]!, aiId: "a".repeat(56) };
  expect(
    kessenGauntletConfigurationSchema.safeParse({
      ...configuration,
      opponents: [opponent],
    }).success,
  ).toBe(false);
});
