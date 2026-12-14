import { expect, it } from "bun:test";
import { circuitPinPosition } from "@/layout/kessen/hub/hubData";
import { starterDeck } from "@/libs/kessen/deck";
import { chapterProgress, gauntletNpcs } from "@/libs/kessen/gauntlet";
import { npcDropPool, npcLockReason } from "@/libs/kessen/npcs";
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
const second = {
  ...configuration,
  id: "second",
  name: "Mountain",
  published: true,
  opponents: [{ ...configuration.opponents[0]!, id: "gate" }],
};
it("identifies chapter and opponent fields in validation errors", () => {
  const result = kessenGauntletConfigurationSchema.safeParse({
    ...second,
    opponents: [],
    chapters: [{ ...second, opponents: configuration.opponents }],
  });
  if (result.success) throw new Error("Expected invalid chapters");
  expect(result.error.issues.map((issue) => issue.path)).toEqual([
    ["opponents"],
    ["chapters", 0, "id"],
    ["chapters", 0, "opponents", 0, "id"],
  ]);
});
it("keeps legacy wins, skips drafts and scopes the same AI to independent seats", () => {
  const maps = {
    ...configuration,
    chapters: [{ ...second, id: "draft", published: false }, second],
  };
  const progress = (...keys: string[]) =>
    chapterProgress(
      maps,
      keys.map((npcKey) => ({ npcKey, firstWinAt: new Date() })),
    );
  expect(progress()).toHaveLength(2);
  expect(progress()[0]?.lockReason).toBe("Beat Kazehiko.");
  expect(progress("kazehiko")[1]?.lockReason).toContain("Gauntlet");
  const opened = progress("kazehiko", "gauntlet:guard");
  expect(opened[0]?.complete).toBe(true);
  expect(opened[1]).toMatchObject({
    count: 0,
    complete: false,
    lockReason: null,
    keys: ["gauntlet:second:gate"],
  });
  expect(progress("kazehiko", "chapter:circuit")[1]?.lockReason).toBeNull();
  expect(kessenGauntletConfigurationSchema.safeParse(maps).success).toBe(true);
  expect(
    kessenGauntletConfigurationSchema.safeParse({ ...maps, chapters: [second, second] })
      .success,
  ).toBe(false);
});
it("requires the whole roster in either order until a permanent completion is recorded", () => {
  const maps = {
    ...configuration,
    opponents: [
      ...configuration.opponents,
      { ...configuration.opponents[0]!, aiId: "other" },
    ],
    chapters: [second],
  };
  for (const key of ["gauntlet:other", "gauntlet:guard"]) {
    const wins = ["kazehiko", key].map((npcKey) => ({
      npcKey,
      firstWinAt: new Date(),
    }));
    expect(chapterProgress(maps, wins)[1]?.lockReason).toBeTruthy();
    expect(
      chapterProgress(maps, [
        ...wins,
        { npcKey: "chapter:circuit", firstWinAt: new Date() },
      ])[1]?.lockReason,
    ).toBeNull();
  }
});
it("snapshots custom drop pools and chapter rewards separately from the deck", () => {
  const card = KESSEN_SEED_CATALOG.find(
    (c) => c.isCollectible && c.kind !== "LEADER" && c.variant === "STANDARD",
  )!;
  const completion = [{ itemId: card.id, quantity: 3 }];
  const [npc] = gauntletNpcs(
    {
      ...second,
      completion,
      opponents: [
        {
          ...second.opponents[0]!,
          dropTable: "MASTER",
          dropCardIds: [card.id],
          firstWin: completion,
        },
      ],
    },
    ais,
    KESSEN_SEED_CATALOG,
  );
  expect(npc?.chapter?.items).toEqual(completion);
  expect(npc?.standard.firstWin.items).toEqual(completion);
  expect(npc?.standard.dropTable).toBe("MASTER");
  expect(npcDropPool(npc!, KESSEN_SEED_CATALOG)).toEqual([card]);
});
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

it.each([
  { x: 9, y: 13 },
  { x: 91, y: 13 },
  { x: 9, y: 79 },
  { x: 91, y: 79 },
  { x: 50, y: 50 },
  { x: 32.5, y: 45.5 },
])("renders accepted Gauntlet coordinates exactly: %j", (position) => {
  const parsed = kessenGauntletConfigurationSchema.parse({
    ...configuration,
    opponents: [{ ...configuration.opponents[0]!, ...position }],
  });
  const [npc] = gauntletNpcs(parsed, ais, KESSEN_SEED_CATALOG);
  expect(circuitPinPosition(npc!)).toEqual(position);
});

it.each([
  { x: 8, y: 50 },
  { x: 92, y: 50 },
  { x: 50, y: 12 },
  { x: 50, y: 80 },
  { x: 5, y: 5 },
  { x: 95, y: 95 },
])("rejects coordinates outside the map's safe inset: %j", (position) => {
  expect(
    kessenGauntletConfigurationSchema.safeParse({
      ...configuration,
      opponents: [{ ...configuration.opponents[0]!, ...position }],
    }).success,
  ).toBe(false);
});
