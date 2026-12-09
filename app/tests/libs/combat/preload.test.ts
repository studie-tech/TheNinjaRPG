import { describe, expect, it } from "bun:test";
import {
  IMG_AVATAR_DEFAULT,
  IMG_BASIC_ATTACK,
  IMG_BASIC_MEDITATE,
  IMG_BASIC_MOVE,
  IMG_BASIC_WAIT,
} from "@/drizzle/constants";
import type { CharacterCatalog } from "@/libs/characterSprites/catalog";
import {
  combatArtUrls,
  openingPoseSheetUrls,
  shouldPreloadFirstBattle,
} from "@/libs/combat/preload";
import type { CharacterAnimation } from "@/libs/spriteAnimations";
import { TUTORIAL_STEPS } from "@/libs/tutorialSteps";
import type { SpriteAppearance } from "@/validators/characterSprites";

const CDN = "https://uploadthing.b-cdn.net/f";
const LEGACY = "https://ui0arpl8sm.ufs.sh/f";

describe("shouldPreloadFirstBattle", () => {
  const awake = { status: "AWAKE", battleId: null };

  it("preloads during the lessons on the map before the first battle", () => {
    expect(TUTORIAL_STEPS[0]?.id).toBe("arrival-welcome");
    expect(TUTORIAL_STEPS[1]?.id).toBe("arrival-ambush");
    expect(shouldPreloadFirstBattle({ step: TUTORIAL_STEPS[0], ...awake })).toBe(true);
    expect(shouldPreloadFirstBattle({ step: TUTORIAL_STEPS[1], ...awake })).toBe(true);
  });

  it("leaves every later lesson and players outside the tutorial alone", () => {
    for (const step of TUTORIAL_STEPS.slice(2))
      expect(shouldPreloadFirstBattle({ step, ...awake })).toBe(false);
    expect(shouldPreloadFirstBattle({ step: undefined, ...awake })).toBe(false);
  });

  it("waits while the player is not free to fight", () => {
    const step = TUTORIAL_STEPS[1];
    expect(
      shouldPreloadFirstBattle({ step, status: "HOSPITALIZED", battleId: null }),
    ).toBe(false);
    expect(shouldPreloadFirstBattle({ step, status: "BATTLE", battleId: "b1" })).toBe(
      false,
    );
    expect(shouldPreloadFirstBattle({ step, status: "AWAKE", battleId: "b1" })).toBe(
      false,
    );
    expect(shouldPreloadFirstBattle({ step, status: undefined, battleId: null })).toBe(
      false,
    );
  });
});

describe("openingPoseSheetUrls", () => {
  const clips = (...names: string[]) =>
    Object.fromEntries(names.map((name) => [name, [[0], [0], [0], [0]]]));
  const layout = (...names: string[]) => ({
    cell: 32 as const,
    pixelsPerUnit: 32,
    columns: 1,
    clips: clips(...names),
    cells: [{ x: 0, y: 0, trim: { x: 0, y: 0, width: 32, height: 32 } }],
  });
  const sheet = (key: string, layoutIndex: number, component: string) => ({
    image: `${LEGACY}/${key}`,
    depth: `${LEGACY}/${key}-depth`,
    layout: layoutIndex,
    z: 1,
    component,
  });
  const design = (category: string) => ({
    category,
    replacementSlots: [],
    defaultColor: "light",
    defaultEyes: "blue",
  });
  const appearance: SpriteAppearance = {
    version: 1,
    body: "male",
    layers: [
      { slot: "body", profile: "body", color: "light" },
      { slot: "shirt", profile: "shirt", color: "light" },
    ],
  };
  const catalogWith = (shirtLayouts: number[]): CharacterCatalog => ({
    layouts: [
      layout("idle", "hurt"),
      layout("walk", "stand", "slash"),
      layout("stand", "walk"),
      layout("spellcast"),
    ],
    designs: { body: design("body"), shirt: design("equipment") } as never,
    entries: {
      "body/male/light/blue": [
        sheet("body-idle", 0, "body"),
        sheet("body-walk", 1, "body"),
      ],
      "shirt/male/light/blue": shirtLayouts.map((index) =>
        sheet(`shirt-${index}`, index, "shirt"),
      ),
    },
  });

  it("requests the sheets that draw the idle pose, raw from the CDN", () => {
    expect(openingPoseSheetUrls(catalogWith([0, 1]), appearance)).toEqual([
      `${CDN}/body-idle`,
      `${CDN}/body-idle-depth`,
      `${CDN}/shirt-0`,
      `${CDN}/shirt-0-depth`,
    ]);
  });

  it("opens standing when a part never draws idle", () => {
    expect(openingPoseSheetUrls(catalogWith([2]), appearance)).toEqual([
      `${CDN}/body-walk`,
      `${CDN}/body-walk-depth`,
      `${CDN}/shirt-2`,
      `${CDN}/shirt-2-depth`,
    ]);
  });

  it("keeps every sheet of a part that never draws the pose", () => {
    const urls = openingPoseSheetUrls(catalogWith([0, 3]), {
      ...appearance,
      layers: [appearance.layers[1]!],
    });
    expect(urls).toEqual([`${CDN}/shirt-0`, `${CDN}/shirt-0-depth`]);
    const standing = openingPoseSheetUrls(catalogWith([3]), {
      ...appearance,
      layers: [appearance.layers[1]!],
    });
    expect(standing).toEqual([`${CDN}/shirt-3`, `${CDN}/shirt-3-depth`]);
  });
});

describe("combatArtUrls", () => {
  const idle: CharacterAnimation = {
    id: "idle",
    name: "Idle",
    url: `${CDN}/double-idle`,
    smallUrl: `${CDN}/double-idle-small`,
    columns: 8,
    rows: 4,
    frameCount: 30,
    fps: 12.5,
    facing: "left",
  };
  const actionImages = [
    IMG_BASIC_ATTACK,
    IMG_BASIC_MEDITATE,
    IMG_BASIC_MOVE,
    IMG_BASIC_WAIT,
  ];

  it("requests a known opponent's portrait and idle sheet as the battlefield does", () => {
    const art = combatArtUrls({ avatar: `${LEGACY}/double.webp`, sheets: { idle } });
    expect(art.textures).toEqual([
      `${CDN}/double.webp?width=256`,
      `${CDN}/double-idle-small`,
    ]);
    expect(art.images).toEqual(actionImages.map((image) => `${image}?width=125`));
  });

  it("warms an arena selection with only its portrait available", () => {
    expect(combatArtUrls({ avatar: `${LEGACY}/arena.webp` }).textures).toEqual([
      `${CDN}/arena.webp?width=256`,
    ]);
    expect(combatArtUrls({ avatar: null }).textures).toEqual([
      `${IMG_AVATAR_DEFAULT}?width=256`,
    ]);
  });

  it("still preloads the action images without a known opponent", () => {
    const art = combatArtUrls(undefined);
    expect(art.textures).toEqual([]);
    expect(art.images).toHaveLength(actionImages.length);
  });
});
