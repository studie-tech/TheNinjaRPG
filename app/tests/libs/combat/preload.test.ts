import { afterEach, describe, expect, it, vi } from "bun:test";
import {
  IMG_AVATAR_DEFAULT,
  IMG_BASIC_ATTACK,
  IMG_BASIC_MEDITATE,
  IMG_BASIC_MOVE,
  IMG_BASIC_WAIT,
} from "@/drizzle/constants";
import motionReferences from "@/drizzle/data/characterModels/animations.json";
import fitted from "@/drizzle/data/characterModels/fitted.json";
import locomotion from "@/drizzle/data/characterModels/locomotion.json";
import offhandReferences from "@/drizzle/data/characterModels/offhandAnimations.json";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { combatArtUrls, shouldPreloadFirstBattle } from "@/libs/combat/preload";
import actorPortraits from "@/libs/rendering/world3d/actorPortraits.json";
import {
  openingModelMediaUrls,
  preloadCombatCharacter,
} from "@/libs/rendering/world3d/characterPreload";
import casters from "@/libs/rendering/world3d/fittedCasters.json";
import movement from "@/libs/rendering/world3d/fittedMovement.json";
import * as profiles from "@/libs/rendering/world3d/modelProfile";
import type * as TutorialSteps from "@/libs/tutorialSteps";
import * as images from "@/utils/image";
import { characterManifestReferenceValidator } from "@/validators/characterManifest";
import type { SpriteAppearance } from "@/validators/characterSprites";
import {
  nativeCharacterAnimations,
  nativeCharacterEquipment,
  nativeCharacterModel,
} from "../../setup/nativeCharacterModel";

// Load the real lesson sequence even when a UI suite has mocked the tutorial module.
const realStepsPath = "../../../src/libs/tutorialSteps.tsx?real";
const { TUTORIAL_STEPS } = (await import(realStepsPath)) as typeof TutorialSteps;

const CDN = "https://uploadthing.b-cdn.net/f";
const LEGACY = "https://ui0arpl8sm.ufs.sh/f";

afterEach(() => vi.restoreAllMocks());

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

describe("combatArtUrls", () => {
  const actionImages = [
    IMG_BASIC_ATTACK,
    IMG_BASIC_MEDITATE,
    IMG_BASIC_MOVE,
    IMG_BASIC_WAIT,
  ];

  it("warms an exact native opponent without downloading portrait or sprite sheets", () => {
    const art = combatArtUrls({
      avatar: `${LEGACY}/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-main-fcbea1b32546.webp`,
    });
    expect(
      art.appearance?.layers.some((layer) => layer.profile === "tunic-aad010a02b"),
    ).toBe(true);
    expect(art.textures).toEqual([]);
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

  it("warms only the approved billboard copy for opponents without a model", () => {
    const avatar =
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzGgfRp6j9EeMrVS2zw5TCB37dJOK1myokpsUa";
    expect(combatArtUrls({ avatar }).textures).toEqual([
      `${actorPortraits[avatar]}?width=256`,
    ]);
    expect(combatArtUrls({ avatar: `${avatar}-unknown` }).textures).toEqual([]);
  });

  it("still preloads the action images without a known opponent", () => {
    const art = combatArtUrls(undefined);
    expect(art.textures).toEqual([]);
    expect(art.images).toHaveLength(actionImages.length);
  });
});

describe("openingModelMediaUrls", () => {
  const appearance: SpriteAppearance = {
    version: 1,
    body: "female",
    layers: [
      { slot: "body", profile: "body", color: "light" },
      { slot: "shirt", profile: "shirt", color: "blue" },
    ],
  };
  const setup = () => {
    const body = nativeCharacterModel("body"),
      shirt = nativeCharacterModel("shirt");
    body.metadata.category = "body";
    body.metadata.replacementSlots = [];
    const full = shirt.variants.female.main[0]!;
    full.media = { ...full.media, url: `${CDN}/shirt-full` };
    full.detail = {
      medium: {
        ...full.media,
        url: `${CDN}/shirt-medium`,
        textures: [
          {
            url: `${CDN}/fabric-texture`,
            sha256: "f".repeat(64),
            bytes: 100,
            width: 1,
            height: 1,
          },
        ],
      },
    };
    return {
      body,
      shirt,
      definitions: new Map([
        ["body", body],
        ["shirt", shirt],
      ]),
    };
  };

  it.each([
    ["Male", undefined],
    ["Female", undefined],
    ["Male", { slot: "HAND_1", profile: "gloves" }],
    ["Female", { slot: "HEAD", profile: "headband" }],
    ["Male", { slot: "HAND_1", profile: "katana" }],
  ] as const)(
    "warms only shared field motions for the %s outfit with %j",
    async (gender, equipment) => {
      const starter = resolveSpriteAppearance({ gender });
      if (equipment) starter.layers.push({ ...equipment, color: "black" });
      const references = Object.fromEntries(
        starter.layers.map(({ profile }) => {
          const entry = fitted[profile as keyof typeof fitted];
          return [
            profile,
            characterManifestReferenceValidator.parse({
              ...entry.manifest,
              sha256: entry.source,
            }),
          ] as const;
        }),
      );
      const acquire = vi
        .spyOn(profiles, "acquireCharacterModelProfile")
        .mockImplementation(() => {
          throw new Error("Unexpected catalogue request");
        });
      const prefetch = vi.spyOn(images, "prefetchMedia").mockResolvedValue();
      const index = vi.spyOn(profiles, "readCharacterModelIndex").mockResolvedValue({
        version: 1,
        format: "model",
        revision: "c".repeat(64),
        profiles: Object.fromEntries(
          Object.entries(references).map(([id, manifest]) => [
            id,
            { name: id, image: manifest.url, hidden: false, manifest },
          ]),
        ),
      });
      await preloadCombatCharacter(starter, async () => references);
      expect(index).not.toHaveBeenCalled();
      expect(acquire).not.toHaveBeenCalled();
      expect(prefetch).toHaveBeenCalledTimes(1);
      expect(prefetch).toHaveBeenCalledWith({
        textures: [movement[starter.body].travel.url, casters[starter.body].url],
      });

      // A sprite-only directory uses the same outfit until a design is removed.
      const directory = Object.fromEntries(
        Object.keys(references).map((id) => [id, null]),
      );
      await preloadCombatCharacter(starter, async () => directory);
      expect(index).toHaveBeenCalledTimes(1);
      expect(prefetch.mock.calls[1]).toEqual(prefetch.mock.calls[0]);
      const { shirt: _shirt, ...withoutShirt } = directory;
      await expect(
        preloadCombatCharacter(starter, async () => withoutShirt),
      ).rejects.toThrow("unavailable: shirt");
      expect(prefetch).toHaveBeenCalledTimes(2);
    },
  );

  it("preloads the fitted body's locomotion together with its combat action", () => {
    const { definitions } = setup();
    const urls = openingModelMediaUrls(appearance, definitions, "medium", true);
    expect(urls).toContain(locomotion.female.url);
    expect(urls).not.toContain(locomotion.male.url);
    expect(urls).toContain(motionReferences.female.combat.url);
  });

  it("warms one gameplay tier and shared raw textures, with full geometry only as its fallback", () => {
    const f = setup();
    expect(openingModelMediaUrls(appearance, f.definitions)).toEqual([
      f.body.variants.female.main[0]!.media.url,
      `${CDN}/shirt-medium`,
      `${CDN}/fabric-texture`,
      motionReferences.female.combat.url,
    ]);
    expect(openingModelMediaUrls(appearance, f.definitions, "full")).toEqual([
      f.body.variants.female.main[0]!.media.url,
      `${CDN}/shirt-full`,
      motionReferences.female.combat.url,
    ]);
  });

  it("warms the physical offhand and its compatible combat motion", () => {
    const f = setup(),
      weapon = nativeCharacterEquipment(f.body);
    const left = weapon.variants.female.motionSets!.offhand!;
    left.animations.combat = { ...left.animations.combat, url: `${CDN}/left-combat` };
    f.definitions.set("weapon", weapon);
    const urls = openingModelMediaUrls(
      {
        ...appearance,
        layers: [
          ...appearance.layers,
          { slot: "HAND_2", profile: "weapon", color: "gray", mirror: true },
        ],
      },
      f.definitions,
    );
    expect(urls).toContain(weapon.variants.female.offhand![0]!.media.url);
    expect(urls).not.toContain(weapon.variants.female.main[0]!.media.url);
    expect(urls).toContain(`${CDN}/left-combat`);
    expect(urls).not.toContain(motionReferences.female.combat.url);
  });

  it("warms shared left-arm actions for ordinary offhand equipment", () => {
    const f = setup();
    f.body.variants.female.main[0]!.media.sha256 = offhandReferences.female.rigSha256;
    const weapon = nativeCharacterEquipment(f.body);
    delete weapon.variants.female.motionSets;
    f.definitions.set("weapon", weapon);
    const urls = openingModelMediaUrls(
      {
        ...appearance,
        layers: [
          ...appearance.layers,
          { slot: "HAND_1", profile: "weapon", color: "gray", mirror: true },
        ],
      },
      f.definitions,
    );
    expect(urls).toContain(offhandReferences.female.animations.combat.url);
    expect(urls).not.toContain(motionReferences.female.combat.url);
  });

  it("keeps custom body motions when held equipment belongs to another rig", () => {
    const f = setup(),
      weapon = nativeCharacterEquipment(f.body),
      custom = structuredClone(f.body);
    custom.profile = "custom";
    custom.variants.female.main[0]!.media = {
      ...custom.variants.female.main[0]!.media,
      sha256: "d".repeat(64),
      url: `${CDN}/custom-body`,
    };
    custom.variants.female.animations = nativeCharacterAnimations();
    custom.variants.female.animations.combat.url = `${CDN}/own-combat`;
    f.definitions.set("custom", custom);
    f.definitions.set("weapon", weapon);
    const urls = openingModelMediaUrls(
      {
        ...appearance,
        layers: [
          { slot: "body", profile: "custom", color: "light" },
          { slot: "HAND_1", profile: "weapon", color: "gray" },
        ],
      },
      f.definitions,
    );
    expect(urls).toContain(`${CDN}/custom-body`);
    expect(urls).toContain(`${CDN}/own-combat`);
    expect(urls).not.toContain(
      weapon.variants.female.motionSets!.main.animations.combat.url,
    );
  });

  it.each([false, true])(
    "releases every definition lease after warmup (failed %s)",
    async (failed) => {
      const f = setup(),
        releases = [vi.fn(), vi.fn()];
      const fetch = vi
        .spyOn(profiles, "acquireCharacterModelProfile")
        .mockImplementation((id) => ({
          resource:
            failed && id === "shirt"
              ? Promise.reject(new Error("unavailable"))
              : Promise.resolve(f.definitions.get(id)!),
          release: releases[id === "body" ? 0 : 1]!,
        }));
      const prefetch = vi.spyOn(images, "prefetchMedia").mockResolvedValue();
      const sources = async () =>
        Object.fromEntries(
          [...f.definitions].map(([id, definition]) => [
            id,
            {
              format: "model" as const,
              category: definition.metadata.category,
              url: `${CDN}/${id}-manifest`,
              sha256: "b".repeat(64),
              bytes: 100,
            },
          ]),
        );
      const work = preloadCombatCharacter(appearance, sources);
      if (failed) {
        await expect(work).rejects.toThrow("unavailable");
        expect(prefetch).not.toHaveBeenCalled();
      } else {
        await work;
        expect(prefetch).toHaveBeenCalledWith({
          textures: openingModelMediaUrls(appearance, f.definitions),
        });
      }
      expect(fetch).toHaveBeenCalledTimes(2);
      for (const release of releases) expect(release).toHaveBeenCalledTimes(1);
    },
  );
});
