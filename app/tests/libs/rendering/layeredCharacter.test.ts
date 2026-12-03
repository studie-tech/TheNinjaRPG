import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "bun:test";
import { Assets, BufferImageSource, Container, type Sprite, Texture } from "pixi.js";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import * as characterFrames from "@/libs/characterSprites/catalog";
import { characterFrame, spriteLayerSheets } from "@/libs/characterSprites/catalog";
import type { ReturnedBattle } from "@/libs/combat/types";
import { getBattleGrid } from "@/libs/combat/util";
import { NEAREST_TEXTURE_UV_BIAS } from "@/libs/rendering/assets";
import * as characters from "@/libs/rendering/primitives/character";
import { createWorldSprites } from "@/libs/rendering/primitives/sprites";
import type { GameRenderer } from "@/libs/rendering/runtime";
import { createCombatActors } from "@/libs/rendering/scenes/combatActors";
import {
  createTravelActors,
  type TravelActorsSnapshot,
} from "@/libs/rendering/scenes/travelActors";
import type { WorldShadows } from "@/libs/rendering/worldShadows";
import type { SectorUser } from "@/libs/sector-map/world-types";
import type { UserWithRelations } from "@/routers/profile";
import type { CharacterLayout } from "@/validators/characterAsset";
import type { SpriteAppearance } from "@/validators/characterSprites";
import { makeBattleUser, makeCompleteBattle } from "../../setup/combat";
import { customCharacterCatalog as characterCatalog } from "../../setup/customCharacters";
import { deferred } from "../../setup/deferred";

const cleanups: (() => void)[] = [];
const originalCreate = characters.createLayeredCharacter;
const texture = () =>
  new Texture({
    source: new BufferImageSource({
      resource: new Uint8Array(4),
      width: 4096,
      height: 4096,
    }),
  });
const frame = (now: number, reducedMotion = false) => ({
  now,
  delta: 1 / 60,
  reducedMotion,
});
/** Keep fixtures CPU-only while exercising real Pixi frame views, scope cleanup and cancellation. */
const gameFixture = () => {
  const owned = new Set<() => void>();
  const controller = new AbortController();
  const source = texture();
  const game = {
    characterCatalog,
    invalidate: vi.fn(),
    own: (cleanup: () => void) => owned.add(cleanup),
    disown: (cleanup: () => void) => owned.delete(cleanup),
    assets: { texture: vi.fn(async () => source) },
    signal: controller.signal,
    isDisposed: () => controller.signal.aborted,
  } as unknown as GameRenderer;
  cleanups.push(() => {
    controller.abort();
    for (const cleanup of owned) cleanup();
    source.destroy(true);
  });
  return { game, owned, source, controller };
};
/** Compare sampled texel bounds without mixing logical trim metadata into Pixi's rectangle. */
const frameRectangle = (sample: NonNullable<ReturnType<typeof characterFrame>>) => {
  const { x, y, width, height } = sample;
  return { x, y, width, height };
};
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(Assets, "load").mockImplementation(async () => texture());
  vi.spyOn(Assets, "unload").mockResolvedValue(undefined);
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});

describe("layered character actors", () => {
  it.each(["male", "female"] as const)(
    "reserves physical grips before utility silhouettes and restores them after a throw for %s",
    async (body) => {
      const { game } = gameFixture();
      const layout: CharacterLayout = {
        cell: 128,
        columns: 8,
        clips: Object.fromEntries(
          ["stand", "walk", "slash", "shoot", "throw"].map((state) => [
            state,
            [
              [0, 1],
              [8, 9],
              [16, 17],
              [24, 25],
            ],
          ]),
        ),
      };
      const atlas = (image: string) => ({
        image: `https://example.com/${image}.webp`,
        z: 0,
        layout: 0,
      });
      const profiles = ["body", "sword", "shield", "utility", "pair", "bow", "star"];
      game.characterCatalog = {
        layouts: [layout],
        designs: Object.fromEntries(
          profiles.map((id) => [
            id,
            {
              category: "equipment" as const,
              replacementSlots: [],
              defaultColor: "gray",
              defaultEyes: "blue",
              ...(id === "pair"
                ? {
                    twoHandedAnimations: [
                      "stand",
                      "walk",
                      "slash",
                      "shoot",
                      "throw",
                    ] as const,
                  }
                : {}),
              ...(id === "bow" ? { twoHandedAnimations: ["shoot"] as const } : {}),
            },
          ]),
        ),
        entries: Object.fromEntries(
          profiles.map((id) => [
            `${id}/${body}/gray/blue`,
            [
              {
                ...atlas(id),
                ...(id === "body" ? {} : { offhand: atlas(`${id}-left`) }),
              },
            ],
          ]),
        ),
      };
      for (const utility of ["utility", "pair", "star"]) {
        const appearance: SpriteAppearance = {
          version: 1,
          body,
          layers: [
            { profile: "body", color: "gray" },
            // Utility order cannot let a paired silhouette steal the equipped hands.
            {
              profile: utility,
              color: "gray",
              slot: utility === "star" ? "THROWN" : "ITEM_1",
            },
            { profile: "sword", color: "gray", slot: "HAND_1" },
            { profile: "shield", color: "gray", slot: "HAND_2", mirror: true },
          ],
        };
        const actor = await characters.createLayeredCharacter(game, appearance);
        const isVisible = (name: string) =>
          actor.layers.some(
            (part) => part.image === atlas(name).image && part.sprite.visible,
          );
        for (const direction of [0, 1, 2, 3, 4, 5] as const) {
          actor.render(frame(1000), "walk", direction, true);
          expect(isVisible("sword")).toBe(true);
          expect(isVisible("shield-left")).toBe(true);
          expect(isVisible(utility)).toBe(false);
          actor.render(frame(2000), "throw", direction, true);
          expect(isVisible("sword")).toBe(utility !== "star");
          expect(isVisible("shield-left")).toBe(true);
          expect(isVisible(utility)).toBe(utility === "star");
          actor.render(frame(3000), "walk", direction, true);
          expect(isVisible("sword")).toBe(true);
          expect(isVisible("shield-left")).toBe(true);
          expect(isVisible(utility)).toBe(false);
        }
        appearance.layers[3] = {
          profile: "bow",
          color: "gray",
          slot: "HAND_2",
          mirror: true,
        };
        const ranged = await characters.createLayeredCharacter(game, appearance);
        ranged.render(frame(4000), "shoot", 3, true);
        expect(
          ranged.layers.filter((part) => part.sprite.visible).map((part) => part.image),
        ).toEqual([atlas("body").image, atlas("bow").image]);
        if (utility === "star") {
          const carryOnly = structuredClone(layout);
          delete carryOnly.clips.shoot;
          game.characterCatalog.layouts.push(carryOnly);
          const bow = game.characterCatalog.entries[`bow/${body}/gray/blue`]![0]!;
          bow.layout = 1;
          bow.offhand!.layout = 1;
          const fallback = await characters.createLayeredCharacter(game, appearance);
          fallback.render(frame(5000), "shoot", 3, true);
          expect(
            fallback.layers
              .filter((part) => part.sprite.visible)
              .map((part) => part.image),
          ).toEqual([
            atlas("body").image,
            atlas("sword").image,
            atlas("bow-left").image,
          ]);
        }
      }
    },
  );

  it.each(["baked", "projected", "physical"] as const)(
    "uses shared ground shadows on maps and material shadows in %s lighting",
    async (kind) => {
      const { game } = gameFixture();
      const register = vi.fn((..._args: Parameters<WorldShadows["register"]>) =>
        Object.assign(() => {}, { ready: Promise.resolve() }),
      );
      const art = await createWorldSprites(
        game,
        [
          {
            id: "avatar",
            kind: "avatar",
            image: "",
            character: resolveSpriteAppearance({}),
            characterMode: "travel",
            shadowCaster: "character",
            shadow: 0.16,
            size: 40,
            x: 0,
            y: 20,
            groundY: 0,
          },
        ],
        {
          kind,
          register,
          contactShadowReplacement: () => "preserve",
        } as unknown as WorldShadows,
      );
      if (kind === "physical") {
        expect(register).toHaveBeenCalledTimes(
          art.entries[0]!.character!.layers.length,
        );
        expect(art.entries[0]!.shadow).toBeUndefined();
      } else {
        expect(register).not.toHaveBeenCalled();
        expect(art.entries[0]!.shadow?.width).toBeCloseTo(40 * 0.4);
      }
    },
  );

  it.each(["baked", "projected", "physical"] as const)(
    "keeps player cutouts on a shared mask while preserving NPC and physical shadows in %s lighting",
    async (kind) => {
      const { game } = gameFixture();
      const register = vi.fn((..._args: Parameters<WorldShadows["register"]>) =>
        Object.assign(() => {}, { ready: Promise.resolve() }),
      );
      const art = await createWorldSprites(
        game,
        [true, false].map((contactShadowOnly) => ({
          id: contactShadowOnly ? "player" : "npc",
          kind: "avatar",
          image: "cutout.webp",
          shadowCaster: "character" as const,
          contactShadowOnly,
          shadow: 0.16,
          size: 40,
          x: 0,
          y: 20,
          groundY: 0,
        })),
        {
          kind,
          register,
          contactShadowReplacement: () => "replace",
        } as unknown as WorldShadows,
      );
      expect(register.mock.calls.map((call) => call[1].id)).toEqual(
        kind === "physical" ? ["player", "npc"] : ["npc"],
      );
      if (kind === "physical") expect(art.entries[0]!.shadow).toBeUndefined();
      else expect(art.entries[0]!.shadow).toBeTruthy();
    },
  );

  it.each([
    { body: "male", customPose: false },
    { body: "female", customPose: false },
    { body: "male", customPose: true },
    { body: "female", customPose: true },
  ] as const)(
    "uses the authored two-handed grip for $body (custom pose: $customPose) and restores carried equipment afterwards",
    async ({ body, customPose }) => {
      const { game } = gameFixture();
      const clips = {
        stand: [[0], [8], [16], [24]],
        walk: [[0], [8], [16], [24]],
        slash: [
          [0, 1],
          [8, 9],
          [16, 17],
          [24, 25],
        ],
        thrust: [
          [0, 1],
          [8, 9],
          [16, 17],
          [24, 25],
        ],
        shoot: [
          [0, 1],
          [8, 9],
          [16, 17],
          [24, 25],
        ],
      };
      const layout: CharacterLayout = {
        cell: 128,
        columns: 8,
        clips,
        facings: [
          { row: 0, mirror: false },
          { row: 2, mirror: true },
          { row: 3, mirror: false },
          { row: 2, mirror: false },
          { row: 1, mirror: true },
          { row: 1, mirror: false },
        ],
      };
      const metadata = {
        category: "equipment" as const,
        replacementSlots: [],
        defaultColor: "gray",
        defaultEyes: "blue",
      };
      const atlas = (image: string, index = 0) => ({
        image: `https://example.com/${image}.webp`,
        z: 0,
        layout: index,
      });
      const bow = { ...atlas("bow-right", 1), offhand: atlas("bow-left", 1) };
      const shield = { ...atlas("shield-right"), offhand: atlas("shield-left") };
      game.characterCatalog = {
        designs: Object.fromEntries(
          ["body", "shirt", "bow", "shield", "ring"].map((id) => [
            id,
            {
              ...metadata,
              ...(id === "ring" ? { category: "accessory" as const } : {}),
              ...(id === "bow" ? { twoHandedAnimations: ["shoot" as const] } : {}),
            },
          ]),
        ),
        entries: {
          [`body/${body}/gray/blue`]: [atlas("body")],
          [`shirt/${body}/gray/blue`]: [atlas("shirt")],
          [`bow/${body}/gray/blue`]: [bow],
          [`shield/${body}/gray/blue`]: [shield],
          [`ring/${body}/gray/blue`]: [
            { ...atlas("ring-right"), offhand: atlas("ring-left") },
          ],
        },
        layouts: [
          layout,
          {
            ...layout,
            bodyPoses: customPose
              ? {
                  shoot: {
                    animation: "thrust",
                    frames: [
                      [1, 0],
                      [1, 0],
                      [1, 0],
                      [1, 0],
                    ],
                  },
                }
              : undefined,
          },
        ],
      };
      const appearance: SpriteAppearance = {
        version: 1,
        body,
        layers: [
          { profile: "body", color: "gray" },
          { profile: "shirt", color: "gray" },
          { profile: "bow", color: "gray", slot: "HAND_2", mirror: true },
          { profile: "shield", color: "gray", slot: "HAND_1" },
          { profile: "ring", color: "gray", slot: "accessory-1" },
        ],
      };
      const actor = await characters.createLayeredCharacter(game, appearance);
      const expectedSheets = [atlas("body"), atlas("shirt"), atlas("bow-right", 1)];
      for (const direction of [0, 1, 2, 3, 4, 5] as const) {
        actor.render(frame(1000), "shoot", direction, true);
        for (const [i, sheet] of expectedSheets.entries()) {
          const part = actor.layers.find((part) => part.image === sheet.image)!;
          const expected = characterFrame(
            game.characterCatalog,
            sheet,
            customPose && i !== 2 ? "thrust" : "shoot",
            direction,
            customPose && i !== 2 ? 80 : 0,
          )!;
          expect(part.sprite.visible).toBe(true);
          expect(part.sprite.texture.frame).toMatchObject(frameRectangle(expected));
          expect(part.sprite.scale.x).toBe((expected.mirror ? -1 : 1) / 64);
        }
        for (const image of ["bow-left", "shield-right"])
          expect(
            actor.layers.find((part) => part.image === atlas(image).image)!.sprite
              .visible,
          ).toBe(false);
        expect(
          actor.layers.find((part) => part.image === atlas("ring-right").image)!.sprite
            .visible,
        ).toBe(true);
        actor.render(frame(2000), "walk", direction, true);
        for (const image of ["bow-left", "shield-right"])
          expect(
            actor.layers.find((part) => part.image === atlas(image).image)!.sprite
              .visible,
          ).toBe(true);
        expect(
          actor.layers.find((part) => part.image === atlas("bow-right").image)!.sprite
            .visible,
        ).toBe(false);
        expect(
          actor.layers.find((part) => part.image === atlas("ring-right").image)!.sprite
            .visible,
        ).toBe(true);
      }
      // Right-led melee poses never need alternate hand media, even with an off-hand shield.
      game.assets.texture = vi.fn(async () => texture());
      game.characterCatalog.layouts[1] = layout;
      delete game.characterCatalog.designs.bow!.twoHandedAnimations;
      appearance.layers[2]!.mirror = false;
      appearance.layers[3]!.mirror = true;
      await characters.createLayeredCharacter(game, appearance);
      expect(game.assets.texture).toHaveBeenCalledTimes(5);
    },
  );
  it.each(["all", "travel"] as const)(
    "uses authored left-hand equipment in %s mode before reflecting the complete facing",
    async (mode) => {
      const { game } = gameFixture();
      const atlas = {
        image: "https://example.com/right.webp",
        z: 0,
        layout: 0,
        offhand: { image: "https://example.com/left.webp", z: 0, layout: 0 },
      };
      game.characterCatalog = {
        designs: {
          blade: {
            category: "equipment",
            replacementSlots: [],
            defaultColor: "gray",
            defaultEyes: "blue",
          },
        },
        entries: {
          "blade/male/gray/blue": [
            {
              ...atlas,
              travel: {
                ...atlas,
                image: "https://example.com/right-travel.webp",
                offhand: {
                  ...atlas.offhand,
                  image: "https://example.com/left-travel.webp",
                },
              },
            },
          ],
        },
        layouts: [
          {
            cell: 128,
            columns: 8,
            clips: { stand: [[0], [8], [16], [24]], walk: [[0], [8], [16], [24]] },
            facings: [
              { row: 0, mirror: false },
              { row: 2, mirror: true },
              { row: 3, mirror: false },
              { row: 2, mirror: false },
              { row: 1, mirror: true },
              { row: 1, mirror: false },
            ],
          },
        ],
      };
      const appearance: SpriteAppearance = {
        version: 1,
        body: "male",
        layers: [{ profile: "blade", color: "gray", slot: "HAND_2", mirror: true }],
      };
      const actor = await characters.createLayeredCharacter(game, appearance, mode);
      const part = actor.layers[0]!;
      expect(part.image).toBe(
        mode === "travel"
          ? "https://example.com/left-travel.webp"
          : "https://example.com/left.webp",
      );
      actor.render(frame(1000), "stand", 5);
      expect(part.sprite.scale.x).toBe(1 / 64);
      expect(part.sprite.texture.frame.y).toBe(128);
      actor.render(frame(1100), "stand", 4);
      expect(part.sprite.scale.x).toBe(-1 / 64);
      expect(appearance.layers[0]?.mirror).toBe(true);
    },
  );

  it("updates mirrored hex views and samples native clip timing in the retained actor", async () => {
    const { game } = gameFixture();
    game.characterCatalog = {
      designs: {
        body: {
          category: "body",
          replacementSlots: [],
          defaultColor: "light",
          defaultEyes: "blue",
        },
      },
      entries: {
        "body/male/light/blue": [
          { image: "https://example.com/hex.webp", z: 0, layout: 0 },
        ],
      },
      layouts: [
        {
          cell: 128,
          columns: 8,
          clips: {
            stand: [[0], [8], [16], [24]],
            idle: [0, 16, 32, 48].map((offset) =>
              Array.from({ length: 16 }, (_, index) => offset + index),
            ),
            walk: [
              [0, 1, 2],
              [8, 9, 10],
              [16, 17, 18],
              [24, 25, 26],
            ],
            slash: [
              [3, 4, 5],
              [11, 12, 13],
              [19, 20, 21],
              [27, 28, 29],
            ],
          },
          facings: [
            { row: 0, mirror: false },
            { row: 2, mirror: true },
            { row: 3, mirror: false },
            { row: 2, mirror: false },
            { row: 1, mirror: true },
            { row: 1, mirror: false },
          ],
          frameMs: { walk: 90, slash: 50, idle: 110 },
        },
      ],
    };
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    const character = await characters.createLayeredCharacter(game, {
      version: 1,
      body: "male",
      layers: [{ profile: "body", color: "light" }],
    });
    const sprite = character.layers[0]!.sprite;
    character.render(frame(1000), "walk", 4);
    expect(sprite.scale.x).toBe(-1 / 64);
    expect(sprite.texture.frame.y).toBe(128);
    character.render(frame(1090), "walk", 5);
    expect(sprite.scale.x).toBe(1 / 64);
    expect(sprite.texture.frame.x).toBe(128);
    expect(character.durations.slash).toBe(150);
    character.render(frame(2000), "slash", 5);
    character.render(frame(2050), "slash", 5);
    expect(sprite.texture.frame.x).toBe(512);
    character.render(frame(10000), "slash", 5);
    expect(sprite.texture.frame.x).toBe(640);
    character.render({ ...frame(11000), delta: 0 }, "idle", 5);
    expect(sprite.texture.frame.x).toBe(896);
    expect(sprite.texture.frame.y).toBe(384);
  });

  it("stabilizes every cached character frame while retaining atlas/trim coordinates and shared source ownership", async () => {
    const { game, source } = gameFixture();
    source.source.style.scaleMode = "nearest";
    const character = await characters.createLayeredCharacter(
      game,
      resolveSpriteAppearance({}),
      "travel",
    );
    const verify = () => {
      for (const { sprite } of character.layers) {
        const view = sprite.texture;
        expect(view.source).toBe(source.source);
        expect(view.orig.width).toBe(64);
        expect(view.uvs.x0).toBe(
          view.frame.x / source.source.width + NEAREST_TEXTURE_UV_BIAS,
        );
        expect(view.uvs.y0).toBe(
          view.frame.y / source.source.height + NEAREST_TEXTURE_UV_BIAS,
        );
      }
    };
    verify();
    character.render(frame(180), "walk", 1);
    verify();
    character.render(frame(360), "walk", 2);
    verify();
    expect(source.uvs.x0).toBe(0);
    expect(source.source.destroyed).toBe(false);
  });
  it("retains a pose between authored frame boundaries while responding immediately to facing and reduced motion", async () => {
    const { game } = gameFixture();
    const character = await characters.createLayeredCharacter(
      game,
      resolveSpriteAppearance({}),
      "travel",
    );
    const samples = vi.spyOn(characterFrames, "characterFrame");
    character.render(frame(0), "walk", 2);
    const first = samples.mock.calls.length;
    expect(first).toBeGreaterThan(0);
    const textures = character.layers.map((layer) => layer.sprite.texture);
    character.render(frame(179), "walk", 2);
    expect(samples.mock.calls).toHaveLength(first);
    expect(character.layers.map((layer) => layer.sprite.texture)).toEqual(textures);
    character.render(frame(180), "walk", 2);
    expect(samples.mock.calls.length).toBeGreaterThan(first);
    const walking = samples.mock.calls.length;
    character.render(frame(180), "walk", 1);
    expect(samples.mock.calls.length).toBeGreaterThan(walking);
    const facing = samples.mock.calls.length;
    character.render(frame(180, true), "walk", 1);
    expect(samples.mock.calls.length).toBeGreaterThan(facing);
    const still = samples.mock.calls.length;
    character.render(frame(1000, true), "walk", 1);
    expect(samples.mock.calls).toHaveLength(still);
  });
  it("uses saved replacement settings for new designs and retains clothing when replacement is disabled", async () => {
    const { game } = gameFixture();
    const catalog = structuredClone(characterCatalog);
    catalog.designs["custom-coat"] = {
      ...catalog.designs.plate!,
      replacementSlots: ["shirt"],
    };
    for (const [key, sheets] of Object.entries(catalog.entries))
      if (key.startsWith("plate/"))
        catalog.entries[key.replace("plate/", "custom-coat/")] = sheets;
    game.characterCatalog = catalog;
    const appearance = resolveSpriteAppearance({
      items: [
        {
          equipped: "CHEST",
          item: { characterProfile: "custom-coat", characterColor: "red" },
        },
      ],
    });
    const shirt = spriteLayerSheets(catalog, appearance, {
      profile: "shirt",
      color: "black",
    }).map((sheet) => sheet.image);
    const texture = game.assets.texture as Mock<typeof game.assets.texture>;
    await characters.createLayeredCharacter(game, appearance);
    expect(texture.mock.calls.some(([url]) => shirt.includes(url))).toBe(false);
    texture.mockClear();
    catalog.designs["custom-coat"]!.replacementSlots = [];
    await characters.createLayeredCharacter(game, appearance);
    expect(texture.mock.calls.some(([url]) => shirt.includes(url))).toBe(true);
  });
  it("gives identical characters independent idle phases while sharing their textures", async () => {
    const { game } = gameFixture();
    vi.spyOn(Math, "random")
      .mockReturnValueOnce(0.1)
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0.9)
      .mockReturnValueOnce(0.5);
    const appearance = resolveSpriteAppearance({});
    const first = await characters.createLayeredCharacter(game, appearance, "travel");
    const second = await characters.createLayeredCharacter(game, appearance, "travel");
    first.render({ now: 1000, delta: 0, reducedMotion: false }, "idle", 2);
    second.render({ now: 1000, delta: 0, reducedMotion: false }, "idle", 2);
    const a = first.sprite.children[0] as Sprite,
      b = second.sprite.children[0] as Sprite;
    expect(a.texture.source).toBe(b.texture.source);
    expect(a.texture.frame).not.toEqual(b.texture.frame);
    for (const actor of [first, second]) {
      const pieces = appearance.layers.flatMap((layer) =>
        spriteLayerSheets(characterCatalog, appearance, layer, "travel"),
      );
      const elapsed = actor === first ? 60 : 540;
      for (const [index, piece] of pieces.entries())
        expect((actor.sprite.children[index] as Sprite).texture.frame).toMatchObject(
          frameRectangle(characterFrame(characterCatalog, piece, "idle", 2, elapsed)!),
        );
    }
  });
  it("replaces several base garments and covered traits while retaining the equipped outfit", async () => {
    const { game } = gameFixture();
    const catalog = structuredClone(characterCatalog);
    catalog.designs["combined"] = {
      ...catalog.designs.shirt!,
      replacementSlots: ["shirt", "legs", "feet", "hair"],
    };
    for (const [key, sheets] of Object.entries(catalog.entries))
      if (key.startsWith("shirt/"))
        catalog.entries[key.replace("shirt/", "combined/")] = sheets;
    game.characterCatalog = catalog;
    const appearance = resolveSpriteAppearance({
      attributes: ["Long Hair"],
      items: [{ equipped: "CHEST", item: { characterProfile: "combined" } }],
    });
    const actor = await characters.createLayeredCharacter(game, appearance);
    const expected = appearance.layers
      .filter((layer) => !["shirt", "legs", "feet", "hair"].includes(layer.slot ?? ""))
      .flatMap((layer) => spriteLayerSheets(catalog, appearance, layer))
      .map((sheet) => sheet.image);
    expect(actor.layers.map((part) => part.image)).toEqual(expected);
  });
  it.each(["all", "travel"] as const)(
    "keeps separate outfit components on a compatible neutral pose in %s mode",
    async (mode) => {
      const { game } = gameFixture();
      const catalog = structuredClone(characterCatalog);
      const shirt = structuredClone(catalog.entries["shirt/male/gray/blue"]![0]!);
      const trousers = structuredClone(catalog.entries["pants/male/gray/blue"]![0]!);
      shirt.component = "shirt";
      trousers.component = "trousers";
      for (const sheet of [trousers, trousers.travel!]) {
        const layout = structuredClone(catalog.layouts[sheet.layout]!);
        delete layout.clips.idle;
        delete layout.clips.combat;
        sheet.layout = catalog.layouts.push(layout) - 1;
      }
      catalog.entries["combined/male/gray/blue"] = [shirt, trousers];
      catalog.designs.combined = { ...catalog.designs.shirt!, replacementSlots: [] };
      game.characterCatalog = catalog;
      const actor = await characters.createLayeredCharacter(
        game,
        { version: 1, body: "male", layers: [{ profile: "combined", color: "gray" }] },
        mode,
      );
      actor.render(frame(0), "idle", 2);
      const neutral = actor.layers.map((part) => part.sprite.texture);
      for (let tick = 1; tick < 60; tick++)
        actor.render({ now: tick * 100, delta: 0.1, reducedMotion: false }, "idle", 2);
      expect(actor.layers.map((part) => part.sprite.texture)).toEqual(neutral);
      expect(actor.layers.every((part) => part.sprite.visible)).toBe(true);
    },
  );
  it("varies each idle cycle's speed and leaves walking and attacks on their authored clock", async () => {
    const { game } = gameFixture();
    const random = vi
      .spyOn(Math, "random")
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0)
      .mockReturnValue(0.9);
    const appearance = resolveSpriteAppearance({});
    const actor = await characters.createLayeredCharacter(game, appearance);
    const sheet = spriteLayerSheets(
      characterCatalog,
      appearance,
      appearance.layers[0]!,
    )[0]!;
    actor.render({ now: 2000, delta: 2, reducedMotion: false }, "idle", 2);
    expect(random).toHaveBeenCalledTimes(3);
    actor.render({ now: 3000, delta: 1, reducedMotion: false }, "idle", 2);
    const body = actor.sprite.children[0] as Sprite;
    expect(body.texture.frame).toMatchObject(
      frameRectangle(characterFrame(characterCatalog, sheet, "idle", 2, 0)!),
    );
    expect(body.texture.frame).not.toMatchObject(
      frameRectangle(characterFrame(characterCatalog, sheet, "idle", 2, 400)!),
    );
    actor.render(frame(4000), "walk", 2);
    actor.render(frame(4180), "walk", 2);
    expect(body.texture.frame).toMatchObject(
      frameRectangle(characterFrame(characterCatalog, sheet, "walk", 2, 180)!),
    );
    actor.render(frame(5000), "slash", 2);
    actor.render(frame(5160), "slash", 2);
    expect(body.texture.frame).toMatchObject(
      frameRectangle(characterFrame(characterCatalog, sheet, "slash", 2, 160)!),
    );
    expect(random).toHaveBeenCalledTimes(3);
  });
  it("samples idle consistently across frame rates and freezes it for reduced motion", async () => {
    const { game } = gameFixture();
    vi.spyOn(Math, "random").mockReturnValue(0.25);
    const appearance = resolveSpriteAppearance({});
    const poses: unknown[] = [];
    for (const fps of [30, 60, 120]) {
      const actor = await characters.createLayeredCharacter(game, appearance, "travel");
      for (let tick = 1; tick <= fps * 3.6; tick++)
        actor.render(
          { now: (tick * 1000) / fps, delta: 1 / fps, reducedMotion: false },
          "idle",
          2,
        );
      const part = actor.sprite.children[0] as Sprite;
      poses.push(part.texture.frame.clone());
      actor.render({ now: 5000, delta: 0.1, reducedMotion: true }, "idle", 2);
      const frozen = part.texture;
      actor.render({ now: 50000, delta: 0.1, reducedMotion: true }, "idle", 2);
      expect(part.texture).toBe(frozen);
      expect(part.y).toBe(0);
    }
    expect(poses[1]).toEqual(poses[0]);
    expect(poses[2]).toEqual(poses[0]);
  });
  it("uses a common authored combat or idle pose and keeps unsupported outfits together", async () => {
    const { game } = gameFixture();
    vi.spyOn(Math, "random").mockReturnValue(0.9);
    for (const [profile, state] of [
      ["shirt", "combat"],
      ["leather", "idle"],
      ["club", "stand"],
    ] as const) {
      const appearance: SpriteAppearance = {
        version: 1,
        body: "male",
        layers: [
          { profile: "body", color: "light" },
          { profile, color: "brown" },
        ],
      };
      const actor = await characters.createLayeredCharacter(game, appearance);
      actor.render({ now: 1000, delta: 0, reducedMotion: false }, "combat", 2);
      const parts = appearance.layers.flatMap((layer) =>
        spriteLayerSheets(characterCatalog, appearance, layer),
      );
      for (const [index, part] of parts.entries()) {
        const child = actor.sprite.children[index] as Sprite;
        const expected = characterFrame(characterCatalog, part, state, 2, 540);
        const ownsPose = characterCatalog.layouts[part.layout]!.clips[state];
        expect(child.visible).toBe(!!ownsPose);
        if (ownsPose)
          expect(child.texture.frame).toMatchObject(frameRectangle(expected!));
        expect(child.y).toBe(0);
      }
      actor.render(frame(2000, true), "combat", 2);
      for (const child of actor.sprite.children as Sprite[]) expect(child.y).toBe(0);
      actor.render(frame(3000), "walk", 2);
      for (const child of actor.sprite.children as Sprite[]) expect(child.y).toBe(0);
    }
  });
  it("keeps unsupported idle outfits planted through every breathing phase", async () => {
    const { game } = gameFixture();
    vi.spyOn(Math, "random").mockReturnValue(0);
    for (const body of ["male", "female"] as const)
      for (const mode of ["all", "travel"] as const)
        for (const profile of ["club", "katana", "robe", "belt"]) {
          const appearance: SpriteAppearance = {
            version: 1,
            body,
            layers: [
              { profile: "body", color: "light" },
              { profile, color: "brown" },
            ],
          };
          const actor = await characters.createLayeredCharacter(game, appearance, mode);
          for (const direction of [0, 1, 2, 3] as const)
            for (const animation of ["idle", "combat"] as const) {
              actor.render(
                { now: 0, delta: 0, reducedMotion: false },
                animation,
                direction,
              );
              const neutral = (actor.sprite.children as Sprite[]).map((child) => ({
                texture: child.texture,
                visible: child.visible,
              }));
              for (let tick = 1; tick <= 240; tick++) {
                actor.render(
                  { now: (tick * 1000) / 60, delta: 1 / 60, reducedMotion: false },
                  animation,
                  direction,
                );
                for (const [index, child] of (
                  actor.sprite.children as Sprite[]
                ).entries()) {
                  expect(child.y).toBe(0);
                  expect(child.texture).toBe(neutral[index]!.texture);
                  expect(child.visible).toBe(neutral[index]!.visible);
                }
              }
            }
        }
  });
  it.each([
    {
      profile: "club",
      animation: "slash",
      bodyAnimation: "slash",
      frames: Array.from({ length: 4 }, () => [5, 4, 3, 2, 1, 0]),
    },
    {
      profile: "whip",
      animation: "slash",
      bodyAnimation: "slash",
      frames: [
        [0, 1, 4, 5, 3, 2, 2, 1],
        [0, 1, 5, 4, 3, 3, 3, 2],
        [0, 1, 5, 4, 3, 3, 2, 1],
        [0, 1, 5, 4, 3, 3, 3, 2],
      ],
    },
    {
      profile: "crossbow",
      animation: "shoot",
      bodyAnimation: "thrust",
      frames: Array.from({ length: 4 }, () => [0, 1, 2, 3, 4, 5, 6, 7]),
    },
  ] as const)(
    "keeps $profile columns aligned with authored body/clothing poses",
    async ({ profile, animation, bodyAnimation, frames }) => {
      const { game } = gameFixture();
      for (const body of ["male", "female"] as const)
        for (const reducedMotion of [false, true])
          for (const mirror of [false, true]) {
            const appearance: SpriteAppearance = {
              version: 1,
              body,
              layers: [
                { profile: "body", color: "light" },
                { profile: "shirt", color: "black" },
                { profile, color: "brown", mirror },
              ],
            };
            const actor = await characters.createLayeredCharacter(game, appearance);
            const parts = appearance.layers.flatMap((layer) =>
              spriteLayerSheets(characterCatalog, appearance, layer).map((sheet) => ({
                layer,
                sheet,
              })),
            );
            for (const direction of [0, 1, 2, 3] as const) {
              actor.render(frame(1000, reducedMotion), animation, direction, true);
              for (let step = 0; step <= frames[direction].length; step++) {
                actor.render(
                  frame(1000 + step * 80, reducedMotion),
                  animation,
                  direction,
                );
                const poseDirection =
                  mirror && (direction === 1 || direction === 3)
                    ? direction === 1
                      ? 3
                      : 1
                    : direction;
                const pose =
                  frames[poseDirection][
                    Math.min(reducedMotion ? 0 : step, frames[poseDirection].length - 1)
                  ]!;
                for (const [index, part] of parts.entries()) {
                  const weapon = part.layer.profile === profile;
                  const state = weapon ? animation : bodyAnimation;
                  const facing =
                    weapon && mirror && (direction === 1 || direction === 3)
                      ? direction === 1
                        ? 3
                        : 1
                      : direction;
                  const expected = characterFrame(
                    characterCatalog,
                    part.sheet,
                    state,
                    facing,
                    weapon ? step * 80 : pose * 80,
                    weapon && reducedMotion,
                  );
                  const child = actor.sprite.children[index] as Sprite;
                  expect(child.visible).toBe(!!expected);
                  if (expected)
                    expect(child.texture.frame).toMatchObject({
                      x: expected.x,
                      y: expected.y,
                      width: expected.width,
                      height: expected.height,
                    });
                }
              }
            }
            expect(actor.durations[animation]).toBe(frames[0].length * 80);
          }
    },
  );
  it.each([
    { primary: "club", secondary: "club", animation: "slash" },
    { primary: "whip", secondary: "whip", animation: "slash" },
    { primary: "crossbow", secondary: "crossbow", animation: "shoot" },
    { primary: "club", secondary: "whip", animation: "slash" },
    { primary: "whip", secondary: "club", animation: "slash" },
  ] as const)(
    "aligns paired $primary/$secondary weapons with one body pose",
    async ({ primary, secondary, animation }) => {
      const { game } = gameFixture();
      for (const body of ["male", "female"] as const)
        for (const reducedMotion of [false, true])
          for (const primaryMirror of [false, true]) {
            const appearance: SpriteAppearance = {
              version: 1,
              body,
              layers: [
                { profile: "body", color: "light" },
                { profile: "shirt", color: "black" },
                { profile: primary, color: "brown", mirror: primaryMirror },
                { profile: secondary, color: "brown", mirror: !primaryMirror },
              ],
            };
            const actor = await characters.createLayeredCharacter(game, appearance);
            const parts = appearance.layers.flatMap((layer) =>
              spriteLayerSheets(characterCatalog, appearance, layer).map((sheet) => ({
                layer,
                sheet,
              })),
            );
            const owner = parts.find((part) => part.layer === appearance.layers[2])!;
            const ownerPose =
              characterCatalog.layouts[owner.sheet.layout]!.bodyPoses![animation]!;
            for (const direction of [0, 1, 2, 3] as const) {
              const reflected = direction === 1 ? 3 : direction === 3 ? 1 : direction;
              const ownerFacing = primaryMirror ? reflected : direction;
              actor.render(frame(1000, reducedMotion), animation, direction, true);
              for (let step = 0; step <= 8; step++) {
                actor.render(
                  frame(1000 + step * 80, reducedMotion),
                  animation,
                  direction,
                );
                const ownerStep = Math.min(
                  reducedMotion ? 0 : step,
                  ownerPose.frames[ownerFacing]!.length - 1,
                );
                const bodyStep = ownerPose.frames[ownerFacing]![ownerStep]!;
                for (const [index, part] of parts.entries()) {
                  const child = actor.sprite.children[index] as Sprite;
                  const facing = part.layer.mirror ? reflected : direction;
                  const pose =
                    characterCatalog.layouts[part.sheet.layout]!.bodyPoses?.[animation];
                  if (!pose) {
                    const expected = characterFrame(
                      characterCatalog,
                      part.sheet,
                      ownerPose.animation,
                      facing,
                      bodyStep * 80,
                    )!;
                    expect(child.texture.frame).toMatchObject({
                      x: expected.x,
                      y: expected.y,
                      width: expected.width,
                      height: expected.height,
                    });
                    continue;
                  }
                  // Decode the selected native rectangle back to its authored body reference.
                  const selected = pose.frames[facing]!.flatMap((bodyFrame, column) => {
                    const expected = characterFrame(
                      characterCatalog,
                      part.sheet,
                      animation,
                      facing,
                      column * 80,
                    )!;
                    return child.texture.frame.x === expected.x &&
                      child.texture.frame.y === expected.y
                      ? [bodyFrame]
                      : [];
                  });
                  expect(child.visible).toBe(true);
                  expect(selected).toContain(bodyStep);
                  if (primary === secondary || part.layer === owner.layer) {
                    const expected = characterFrame(
                      characterCatalog,
                      part.sheet,
                      animation,
                      facing,
                      step * 80,
                      reducedMotion,
                    )!;
                    expect(child.texture.frame).toMatchObject({
                      x: expected.x,
                      y: expected.y,
                      width: expected.width,
                      height: expected.height,
                    });
                  }
                }
              }
            }
          }
    },
  );
  it("shares immutable source-owned frame views across independently animated actors", async () => {
    const { game, source, owned } = gameFixture();
    const appearance: SpriteAppearance = {
      version: 1,
      body: "male",
      layers: [{ profile: "body", color: "light" }],
    };
    const [first, second] = await Promise.all([
      characters.createLayeredCharacter(game, appearance),
      characters.createLayeredCharacter(game, appearance),
    ]);
    const firstPart = first.sprite.children[0] as Sprite;
    const secondPart = second.sprite.children[0] as Sprite;
    expect(firstPart.texture).toBe(secondPart.texture);
    first.render(frame(1000), "walk", 2, true);
    second.render(frame(1000), "walk", 2, true);
    const standing = secondPart.texture;
    expect(firstPart.texture).toBe(standing);
    first.render(frame(1180), "walk", 2);
    const walking = firstPart.texture;
    expect(walking).not.toBe(standing);
    expect(secondPart.texture).toBe(standing);
    const imageSource = source.source;
    expect(imageSource.listenerCount("destroy")).toBe(1);
    const listeners = imageSource.listenerCount("resize");
    [...owned][0]!();
    expect(first.sprite.destroyed).toBe(true);
    expect(second.sprite.destroyed).toBe(false);
    expect(standing.destroyed).toBe(false);
    expect(walking.destroyed).toBe(false);
    imageSource.unload();
    expect(imageSource.destroyed).toBe(false);
    expect(walking.destroyed).toBe(false);
    second.render(frame(1180), "walk", 2);
    expect(secondPart.texture).toBe(walking);
    expect(imageSource.listenerCount("resize")).toBe(listeners);
    const replacement = gameFixture();
    const third = await characters.createLayeredCharacter(replacement.game, appearance);
    third.render(frame(1000), "walk", 2, true);
    third.render(frame(1180), "walk", 2);
    const replacementPart = third.sprite.children[0] as Sprite;
    expect(replacementPart.texture).not.toBe(walking);
    expect(replacementPart.texture.source).toBe(replacement.source.source);
    imageSource.destroy();
    expect(standing.destroyed).toBe(true);
    expect(walking.destroyed).toBe(true);
    expect(imageSource.listenerCount("resize")).toBe(0);
    expect(imageSource.listenerCount("destroy")).toBe(0);
    expect(replacementPart.texture.destroyed).toBe(false);
  });
  it("preserves packed frame geometry, mirrored scale and unit-square hit bounds", async () => {
    const { game } = gameFixture();
    const key = "body/male/light/blue";
    const original = characterCatalog.entries[key]!;
    const layoutCount = characterCatalog.layouts.length;
    cleanups.push(() => {
      characterCatalog.entries[key] = original;
      characterCatalog.layouts.splice(layoutCount);
    });
    const base: CharacterLayout = {
      cell: 64,
      columns: 1,
      trim: { x: 12, y: 6, width: 20, height: 40 },
      clips: { idle: [[0], [0], [0], [0]], walk: [[0], [0], [0], [0]] },
    };
    const layouts: CharacterLayout[] = [
      base,
      { ...base, cell: 128 },
      { ...base, trim: { ...base.trim!, width: 21 } },
      { ...base, trim: { ...base.trim!, height: 41 } },
      { ...base, trim: { ...base.trim!, x: 13 } },
      { ...base, trim: { ...base.trim!, y: 7 } },
      base,
    ];
    const views: Texture[] = [];
    for (const [index, layout] of layouts.entries()) {
      characterCatalog.entries[key] = [
        {
          image: `packed-${index}`,
          z: 1,
          layout: characterCatalog.layouts.push(layout) - 1,
        },
      ];
      const actor = await characters.createLayeredCharacter(game, {
        version: 1,
        body: "male",
        layers: [{ profile: "body", color: "light", mirror: true }],
      });
      const part = actor.sprite.children[0] as Sprite;
      views.push(part.texture);
      expect(part.texture.frame).toMatchObject({
        x: 1,
        y: 1,
        width: layout.trim!.width,
        height: layout.trim!.height,
      });
      expect(part.texture.orig).toMatchObject({
        x: 0,
        y: 0,
        width: layout.cell,
        height: layout.cell,
      });
      expect(part.texture.trim).toMatchObject(layout.trim!);
      expect(part.scale.x).toBe(-1 / 64);
      expect(part.scale.y).toBe(1 / 64);
      expect(part.width).toBe(layout.cell / 64);
      expect(part.height).toBe(layout.cell / 64);
      expect(part.visualBounds).toMatchObject({
        minX: layout.trim!.x - layout.cell / 2,
        minY: layout.trim!.y - layout.cell / 2,
        maxX: layout.trim!.x + layout.trim!.width - layout.cell / 2,
        maxY: layout.trim!.y + layout.trim!.height - layout.cell / 2,
      });
      expect(actor.sprite.boundsArea).toMatchObject({
        x: -0.5,
        y: -0.5,
        width: 1,
        height: 1,
      });
      actor.render(frame(90), "walk", 3);
      expect(part.scale.x).toBe(-1 / 64);
      expect(part.scale.y).toBe(1 / 64);
    }
    expect(new Set(views).size).toBe(layouts.length - 1);
    expect(views.at(-1)).toBe(views[0]);
  });
  it("keeps mirrored off-hand thrusts facing the same direction as the body", async () => {
    const { game } = gameFixture();
    const actor = await characters.createLayeredCharacter(game, {
      version: 1,
      body: "male",
      layers: [{ profile: "dagger", color: "blue", mirror: true }],
    });
    const sheets = characterCatalog.entries["dagger/male/blue/blue"]!;
    for (const direction of [1, 3] as const) {
      actor.render(frame(1000), "thrust", direction, true);
      const sprites = actor.sprite.children as Sprite[];
      for (const [index, child] of sprites.entries()) {
        if (!child.visible) continue;
        const expected = characterFrame(
          characterCatalog,
          sheets[index]!,
          "thrust",
          direction === 1 ? 3 : 1,
          0,
        )!;
        expect(child.texture.frame.x).toBe(expected.x);
        expect(child.texture.frame.y).toBe(expected.y);
        expect(child.scale.x).toBeLessThan(0);
      }
    }
  });
  it("walks toward sector updates, keeps canonical equipment and snaps reduced motion", async () => {
    const { game } = gameFixture();
    const { promise: loaded, resolve: resolveLoaded } = deferred<void>();
    const renders: ReturnType<typeof vi.fn>[] = [];
    const create = vi
      .spyOn(characters, "createLayeredCharacter")
      .mockImplementation(async (...args) => {
        const actor = await originalCreate(...args);
        const render = vi.fn(actor.render);
        renders.push(render);
        resolveLoaded();
        return { ...actor, render };
      });
    const appearance = resolveSpriteAppearance({ gender: "Female" });
    const user = {
      userId: "sector-owner",
      longitude: 3,
      latitude: 1,
      status: "AWAKE",
      rank: "JONIN",
      allianceStatus: "NEUTRAL",
      experience: 0,
      spriteAppearance: appearance,
    } as SectorUser;
    const viewer = {
      userId: user.userId,
      sector: 724,
      rank: "JONIN",
      userQuests: [],
      questData: [],
    } as unknown as UserWithRelations;
    const battle = makeCompleteBattle({
      width: 12,
      height: 10,
    }) as unknown as ReturnedBattle;
    const grid = getBattleGrid(40, battle, { x: -20, y: -20 });
    const snapshot: TravelActorsSnapshot = {
      grid,
      viewer,
      users: [user],
      sector: 724,
      bracketFilter: null,
      showUsers: true,
      friendlyAttack: false,
      structureObjectiveIds: new Set(),
    };
    const actors = createTravelActors(game);
    const tileBounds = grid.getHex({ col: 3, row: 1 })!;
    const farTile = grid.getHex({ col: 11, row: 9 })!;
    snapshot.users.push({
      ...user,
      userId: "distant-owner",
      longitude: 11,
      latitude: 9,
    });
    actors.setViewport({
      minX: -tileBounds.center.x,
      maxX: -tileBounds.center.x,
      minY: -tileBounds.center.y,
      maxY: -tileBounds.center.y,
    });
    const stage = new Container();
    stage.addChild(actors.container);
    cleanups.push(() =>
      stage.destroy({ children: true, texture: false, textureSource: false }),
    );
    actors.sync(snapshot);
    await loaded;
    // Artwork attaches after the async factory and scene aggregation finish.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const root = actors.container.children[0]!;
    expect(actors.container.children).toHaveLength(1);
    actors.animate(frame(1000));
    const before = root.position.clone();
    user.longitude = 4;
    actors.sync(snapshot);
    actors.animate(frame(1100));
    expect(actors.container.children[0]).toBe(root);
    expect(root.position.x).not.toBe(before.x);
    expect(renders[0]!.mock.calls.at(-1)?.[1]).toBe("walk");
    actors.animate(frame(1200, true));
    actors.animate(frame(1300, true));
    const tile = grid.getHex({ col: 4, row: 1 })!;
    expect(root.x).toBeCloseTo(-tile.center.x);
    expect(root.y).toBeCloseTo(-tile.center.y);
    expect(renders[0]!.mock.calls.at(-1)?.[1]).toBe("idle");
    user.longitude = 11;
    actors.sync(snapshot);
    for (let tick = 0; tick < 60; tick++)
      actors.animate(frame(1400 + (tick * 1000) / 60));
    expect(root.x).toBeCloseTo(-grid.getHex({ col: 11, row: 1 })!.center.x);
    // The authenticated viewer supplies current gender, outfit and equipment after local profile patches.
    expect(create.mock.calls[0]?.[1]).toEqual(
      resolveSpriteAppearance(snapshot.viewer!),
    );
    expect(renders).toHaveLength(1);
    // Neutral soft shadows do not change colour with allegiance.
    const shadow = (actor: Container) =>
      actors.groundEffects.shadows
        .getChildByLabel(`${actor.label}:ground`)!
        .getChildByLabel("shadow:avatar", true) as Sprite;
    expect(shadow(root).tint).toBe(0xffffff);
    user.allianceStatus = "ENEMY";
    actors.sync(snapshot);
    const hostile = actors.container.children[0]!;
    expect(root.destroyed).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(shadow(hostile).tint).toBe(0xffffff);
    actors.setViewport({
      minX: -farTile.center.x,
      maxX: -farTile.center.x,
      minY: -farTile.center.y,
      maxY: -farTile.center.y,
    });
    expect(actors.container.children).toHaveLength(2);
    const distant = actors.container.children.find((child) => child !== hostile)!;
    actors.setViewport({
      minX: -tileBounds.center.x,
      maxX: -tileBounds.center.x,
      minY: -tileBounds.center.y,
      maxY: -tileBounds.center.y,
    });
    expect(distant.destroyed).toBe(true);
    expect(actors.container.children).toHaveLength(1);
    user.longitude = 0;
    snapshot.sector = 725;
    snapshot.grid = getBattleGrid(40, battle, { x: -20, y: -20 });
    actors.sync(snapshot);
    actors.animate(frame(2500));
    expect(hostile.destroyed).toBe(true);
    const crossed = actors.container.children[0]!;
    expect(crossed.x).toBeCloseTo(-snapshot.grid.getHex({ col: 0, row: 1 })!.center.x);
    snapshot.users = [];
    actors.sync(snapshot);
    expect(crossed.destroyed).toBe(true);
  });
  it.each(["density", "gender", "rapid zoom"] as const)(
    "keeps the painted map actor during a %s change until replacement artwork settles",
    async (change) => {
      const { game } = gameFixture();
      game.renderer = {
        resolution: 1,
        screen: { width: 1024 },
      } as GameRenderer["renderer"];
      const queued = deferred<void>();
      const first = deferred<void>();
      let calls = 0;
      const factory = vi
        .spyOn(characters, "createLayeredCharacter")
        .mockImplementation(async (...args) => {
          const index = calls++;
          if (index > 0) await queued.promise;
          const actor = await originalCreate(...args);
          if (!index) first.resolve();
          return actor;
        });
      const grid = getBattleGrid(
        40,
        makeCompleteBattle({ width: 3, height: 3 }) as unknown as ReturnedBattle,
        { x: 0, y: 0 },
      );
      const look = resolveSpriteAppearance({});
      const user = {
        userId: "density-owner",
        longitude: 1,
        latitude: 1,
        status: "AWAKE",
        rank: "JONIN",
        allianceStatus: "NEUTRAL",
        experience: 0,
        spriteAppearance: look,
      } as SectorUser;
      const viewer = {
        userId: "density-owner",
        sector: 724,
        rank: "JONIN",
        userQuests: [],
        questData: [],
      } as unknown as UserWithRelations;
      const actors = createTravelActors(game);
      const stage = new Container();
      stage.addChild(actors.container);
      cleanups.push(() =>
        stage.destroy({ children: true, texture: false, textureSource: false }),
      );
      const bounds = { minX: -10000, maxX: 10000, minY: -10000, maxY: 10000 };
      actors.setViewport(bounds, 0.25);
      const snapshot = {
        grid,
        viewer,
        users: [user],
        sector: 724,
        bracketFilter: null,
        showUsers: true,
        friendlyAttack: false,
        structureObjectiveIds: new Set<string>(),
      };
      actors.sync(snapshot);
      await first.promise;
      await new Promise((resolve) => setTimeout(resolve, 0));
      const original = actors.container.children[0]!;
      const originalGround = actors.groundEffects.shadows.children[0]!;
      expect(factory.mock.calls[0]?.[3]).toBe(32);
      if (change !== "gender") actors.setViewport(bounds, 8);
      else {
        viewer!.gender = "Female";
        actors.sync(snapshot);
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(factory.mock.calls[1]?.[3]).toBe(change !== "gender" ? 128 : 32);
      if (change === "gender") expect(factory.mock.calls[1]?.[1].body).toBe("female");
      expect(original.destroyed).toBe(false);
      expect(actors.container.children).toContain(original);
      expect(originalGround.visible).toBe(false);
      if (change === "rapid zoom") {
        actors.setViewport(bounds, 0.25);
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(factory.mock.calls[2]?.[3]).toBe(32);
      }
      actors.animate(
        frame(180),
        new Map([
          [user.userId, { x: -15, y: -25, direction: "horizontal", facing: 1 }],
        ]),
      );
      expect(original.x).toBe(-15);
      expect(original.y).toBe(-25);
      queued.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(original.destroyed).toBe(true);
      expect(actors.container.children).toHaveLength(1);
    },
  );
  it("selects attack sheets instead of held weapons and restarts repeated attacks", async () => {
    const { game, source, owned } = gameFixture();
    const appearance: SpriteAppearance = {
      version: 1,
      body: "male",
      layers: [{ profile: "katana", color: "blue" }],
    };
    const actor = await characters.createLayeredCharacter(game, appearance);
    const sheets = characterCatalog.entries["katana/male/blue/blue"]!;
    const sprites = actor.sprite.children as Sprite[];
    actor.render(frame(1000), "slash", 2, true);
    expect(sprites.filter((part) => part.visible).length).toBeGreaterThan(0);
    for (let i = 0; i < sprites.length; i++)
      expect(sprites[i]!.visible).toBe(
        !!characterCatalog.layouts[sheets[i]!.layout]!.clips.slash,
      );
    const active = sprites.find((part) => part.visible)!;
    const first = active.texture;
    actor.render(frame(1240), "slash", 2);
    expect(active.texture).not.toBe(first);
    actor.render(frame(1300), "slash", 2, true);
    expect(active.texture).toBe(first);
    actor.render(frame(1450), "walk", 2, true);
    for (let i = 0; i < sprites.length; i++)
      expect(sprites[i]!.visible).toBe(
        !!characterCatalog.layouts[sheets[i]!.layout]!.clips.walk,
      );
    for (const cleanup of owned) cleanup();
    expect(actor.sprite.destroyed).toBe(true);
    expect(first.destroyed).toBe(false);
    expect(source.source.destroyed).toBe(false);
    source.source.destroy();
    expect(first.destroyed).toBe(true);
  });
  it("cancels a character that finishes loading after its scene is disposed", async () => {
    const { game, controller } = gameFixture();
    controller.abort();
    await expect(
      characters.createLayeredCharacter(game, resolveSpriteAppearance({})),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
  it.each(
    [30, 60, 120].flatMap((fps) => [
      { fps, longitude: 3, latitude: 2, reducedMotion: false },
      { fps, longitude: 4, latitude: 1, reducedMotion: false },
      { fps, longitude: 8, latitude: 1, reducedMotion: false },
      { fps, longitude: 8, latitude: 1, reducedMotion: true },
    ]),
  )(
    "advances combat walk textures throughout movement across refetches: %j",
    async ({ fps, longitude, latitude, reducedMotion }) => {
      const { game } = gameFixture();
      const poses = new Set<string>();
      const renders: ReturnType<typeof vi.fn>[] = [];
      const create = vi
        .spyOn(characters, "createLayeredCharacter")
        .mockImplementation(async (...args) => {
          const actor = await originalCreate(...args);
          const render = vi.fn((...input: Parameters<typeof actor.render>) => {
            const changed = actor.render(...input);
            if (input[1] === "walk") {
              const part = actor.sprite.children[0] as Sprite;
              poses.add(`${part.texture.frame.x},${part.texture.frame.y}`);
            }
            return changed;
          });
          renders.push(render);
          return { ...actor, render };
        });
      const user = makeBattleUser("walking-actor", {
        isAi: false,
        isOriginal: true,
        longitude: 3,
        latitude: 1,
        spriteAppearance: resolveSpriteAppearance({}),
      });
      const battle = makeCompleteBattle({
        usersState: [user],
        usersEffects: [],
        width: 12,
        height: 10,
      }) as unknown as ReturnedBattle;
      const grid = getBattleGrid(40, battle, { x: -20, y: -20 });
      const actors = createCombatActors(game, grid, () => {});
      const stage = new Container();
      stage.addChild(actors.container);
      cleanups.push(() =>
        stage.destroy({ children: true, texture: false, textureSource: false }),
      );
      actors.sync({ battle });
      await actors.ready();
      const root = actors.container.children[0]!;
      user.longitude = longitude;
      user.latitude = latitude;
      user.spriteAction = { id: "walk", animation: "walk", longitude, latitude };
      actors.sync({ battle });
      let tick = 0;
      while (
        actors.animate(
          { now: 1000 + (tick++ * 1000) / fps, delta: 1 / fps, reducedMotion },
          user.userId,
          undefined,
        ) &&
        tick < fps * 10
      )
        actors.sync({ battle });
      expect(tick).toBeLessThan(fps * 10);
      if (reducedMotion) {
        expect(poses.size).toBe(1);
        expect(tick).toBe(1);
      } else expect(poses.size).toBeGreaterThanOrEqual(longitude === 8 ? 8 : 4);
      const target = grid.getHex({ col: longitude, row: latitude })!;
      expect(root.x).toBeCloseTo(-target.center.x);
      expect(root.y).toBeCloseTo(-target.center.y);
      expect(actors.container.children[0]).toBe(root);
      expect(create).toHaveBeenCalledTimes(1);
      const render = renders[0]!;
      expect(render.mock.calls.every((call) => call[3] === false)).toBe(true);
      actors.animate(frame(7000, reducedMotion), user.userId, undefined);
      expect(render.mock.calls.at(-1)?.[1]).toBe("combat");
    },
  );
  it("deduplicates combat cues across refetches, restarts consecutive attacks and keeps the actor", async () => {
    const { game } = gameFixture();
    const renders: ReturnType<typeof vi.fn>[] = [];
    const create = vi
      .spyOn(characters, "createLayeredCharacter")
      .mockImplementation(async (...args) => {
        const actor = await originalCreate(...args);
        const render = vi.fn(actor.render);
        renders.push(render);
        return { ...actor, render };
      });
    const user = makeBattleUser("character-actor", {
      isAi: false,
      isOriginal: true,
      longitude: 3,
      latitude: 1,
      spriteAppearance: resolveSpriteAppearance({}),
      spriteAction: {
        id: "before-arrival",
        animation: "slash",
        longitude: 3,
        latitude: 1,
      },
    });
    const battle = makeCompleteBattle({
      usersState: [user],
      usersEffects: [],
      width: 12,
      height: 10,
    }) as unknown as ReturnedBattle;
    const actors = createCombatActors(
      game,
      getBattleGrid(40, battle, { x: -20, y: -20 }),
      () => {},
    );
    const stage = new Container();
    stage.addChild(actors.container);
    cleanups.push(() =>
      stage.destroy({ children: true, texture: false, textureSource: false }),
    );
    actors.sync({ battle });
    await actors.ready();
    const root = actors.container.children[0];
    const render = renders[0]!;
    actors.animate(frame(1000), user.userId, undefined);
    expect(render.mock.calls.at(-1)?.slice(1, 4)).toEqual(["combat", 1, false]);
    user.spriteAction = { id: "first", animation: "slash", longitude: 3, latitude: 1 };
    actors.sync({ battle });
    actors.animate(frame(1100), user.userId, undefined);
    expect(render.mock.calls.at(-1)?.[3]).toBe(true);
    actors.sync({ battle });
    actors.animate(frame(1200), user.userId, undefined);
    expect(render.mock.calls.at(-1)?.[3]).toBe(false);
    user.spriteAction = { ...user.spriteAction, id: "second" };
    actors.sync({ battle });
    actors.animate(frame(1300), user.userId, undefined);
    expect(render.mock.calls.at(-1)?.[3]).toBe(true);
    expect(actors.container.children[0]).toBe(root);
    expect(create).toHaveBeenCalledTimes(1);
    actors.animate(frame(2000), user.userId, undefined);
    expect(render.mock.calls.at(-1)?.[1]).toBe("combat");
    battle.usersState = [];
    actors.sync({ battle });
    expect(root?.destroyed).toBe(true);
  });
  it.each([
    { profile: "whip", animation: "slash" },
    { profile: "crossbow", animation: "shoot" },
  ] as const)(
    "expires $profile cues after their authored eight-frame cycle",
    async ({ profile, animation }) => {
      const { game } = gameFixture();
      const renders: ReturnType<typeof vi.fn>[] = [];
      vi.spyOn(characters, "createLayeredCharacter").mockImplementation(
        async (...args) => {
          const actor = await originalCreate(...args);
          const render = vi.fn(actor.render);
          renders.push(render);
          return { ...actor, render };
        },
      );
      const user = makeBattleUser("custom-actor", {
        isAi: false,
        isOriginal: true,
        longitude: 3,
        latitude: 1,
        spriteAppearance: {
          version: 1,
          body: "male",
          layers: [
            { profile: "body", color: "light" },
            { profile, color: "brown" },
          ],
        },
      });
      const battle = makeCompleteBattle({
        usersState: [user],
        usersEffects: [],
        width: 12,
        height: 10,
      }) as unknown as ReturnedBattle;
      const actors = createCombatActors(
        game,
        getBattleGrid(40, battle, { x: -20, y: -20 }),
        () => {},
      );
      const stage = new Container();
      stage.addChild(actors.container);
      cleanups.push(() =>
        stage.destroy({ children: true, texture: false, textureSource: false }),
      );
      actors.sync({ battle });
      await actors.ready();
      actors.animate(frame(1000), user.userId, undefined);
      user.spriteAction = { id: "custom-strike", animation, longitude: 3, latitude: 1 };
      actors.sync({ battle });
      actors.animate(frame(1100), user.userId, undefined);
      actors.sync({ battle });
      actors.animate(frame(1660), user.userId, undefined);
      expect(renders[0]!.mock.calls.at(-1)?.[1]).toBe(animation);
      actors.animate(frame(1740), user.userId, undefined);
      expect(renders[0]!.mock.calls.at(-1)?.[1]).toBe("combat");
    },
  );
});
