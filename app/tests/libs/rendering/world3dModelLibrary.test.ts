import { afterEach, expect, it, vi } from "bun:test";
import {
  characterDesignColors,
  characterDesignDyeZones,
  characterDesignEyes,
} from "@/libs/characterSprites/designs";
import * as media from "@/libs/characterSprites/media";
import {
  characterWardrobeCategory,
  parseCharacterPlaygroundRecipe,
  wearCharacterDesign,
} from "@/libs/characterSprites/playground";
import {
  characterModelDesign,
  readCharacterModelLibrary,
} from "@/libs/rendering/world3d/modelLibrary";
import * as profiles from "@/libs/rendering/world3d/modelProfile";
import { characterModelLibraryValidator } from "@/validators/characterModel";
import type { CharacterPlaygroundRecipe } from "@/validators/characterPlayground";
import { nativeCharacterDesign } from "../../setup/nativeCharacterDesign";
import { nativeCharacterModel } from "../../setup/nativeCharacterModel";

afterEach(() => vi.restoreAllMocks());

it("offers torso-mounted equipment without hand controls", () => {
  const model = nativeCharacterModel("back-polearm");
  model.metadata.replacementSlots = [];
  model.metadata.replacesBodyParts = [];
  for (const body of ["male", "female"] as const)
    model.variants[body].main[0]!.attachments = [{ node: "socket", bone: "spine_03" }];
  const back = characterModelDesign(model);
  expect(back.held).toBe(false);
  expect(characterWardrobeCategory(back)).toBe("accessories");
  model.variants.male.main[0]!.attachments[0]!.bone = "hand_r";
  const socket = model.variants.female.main[0]!.attachments[0]!;
  socket.bone = "hand1";
  expect(characterModelDesign(model).held).toBe(false);
  socket.bone = "hand_l";
  expect(characterModelDesign(model).held).toBe(true);
});

it("offers native identity colours, actual shared surfaces and cloth zones without pose tables", () => {
  const config = nativeCharacterDesign();
  expect(characterDesignColors(config)).toEqual(["blue", "original", "red"]);
  expect(characterDesignColors(config, ["male", "female"], "trim")).toEqual([]);
  expect(characterDesignColors(config, ["male"], "trim")).toEqual(["blue", "red"]);
  expect(characterDesignDyeZones(config)).toEqual(["top"]);
  config.category = "hair";
  config.defaultColor = "black";
  config.identity = { hair: ["black", "yellow"], eyes: ["blue", "green"] };
  expect(characterDesignColors(config)).toEqual(["black", "yellow"]);
  expect(characterDesignEyes(config, "female", "black")).toEqual(["blue", "green"]);
});

it("keeps body-covering two-hand weapons in the weapon picker", () => {
  const config = nativeCharacterDesign();
  config.replacementSlots = [];
  config.replacesBodyParts = ["hands", "lower-arms"];
  config.held = true;
  expect(characterWardrobeCategory(config)).toBe("arms");
  config.twoHandedAnimations = ["punch", "walk"];
  expect(characterWardrobeCategory(config)).toBe("weapons");
  const recipe = wearCharacterDesign(
    {
      version: 1,
      body: "male",
      animation: "walk",
      direction: 3,
      layers: [],
    },
    { id: "fists", characterConfig: config },
    new Map([["fists", config]]),
  );
  expect(recipe.layers[0]).toMatchObject({ slot: "weapon-right", mirror: false });
  config.held = false;
  expect(characterWardrobeCategory(config)).toBe("arms");
});

it("dresses native held equipment and validates imported palettes and identities without sprite entries", () => {
  const config = nativeCharacterDesign();
  config.replacesBodyParts = [];
  config.replacementSlots = [];
  config.held = true;
  expect(characterWardrobeCategory(config)).toBe("weapons");
  const configs = new Map([["sword", config]]);
  const recipe = wearCharacterDesign(
    {
      version: 1,
      body: "female",
      animation: "walk",
      direction: 3,
      layers: [],
    } as CharacterPlaygroundRecipe,
    { id: "sword", characterConfig: config },
    configs,
    "left",
  );
  expect(recipe.layers[0]).toMatchObject({
    slot: "weapon-left",
    mirror: true,
    color: "original",
  });
  recipe.layers[0]!.materialColors = { cloth: "red" };
  expect(parseCharacterPlaygroundRecipe(JSON.stringify(recipe), configs)).toEqual(
    recipe,
  );
  recipe.layers[0]!.color = "absent";
  expect(() => parseCharacterPlaygroundRecipe(JSON.stringify(recipe), configs)).toThrow(
    "palette is unavailable",
  );
  recipe.layers[0]!.color = "red";
  recipe.layers[0]!.eyes = "absent";
  expect(() => parseCharacterPlaygroundRecipe(JSON.stringify(recipe), configs)).toThrow(
    "palette is unavailable",
  );
});

it("rejects stale, incomplete and out-of-bounds native discovery before readers see it", async () => {
  const revision = "a".repeat(64),
    raw = {
      version: 1,
      modelRevision: revision,
      designs: { sword: nativeCharacterDesign() },
    };
  vi.spyOn(profiles, "readCharacterModelIndex").mockResolvedValue({
    version: 1,
    format: "model",
    revision,
    profiles: {
      sword: {
        name: "Sword",
        image: "https://uploadthing.b-cdn.net/f/native-design-fixture",
        hidden: false,
        manifest: {
          url: "https://uploadthing.b-cdn.net/f/native-profile-fixture",
          sha256: revision,
          bytes: 100,
          category: "equipment",
        },
      },
    },
  });
  vi.spyOn(media, "readCharacterMediaJson").mockImplementation(async () =>
    structuredClone(raw),
  );
  const signal = new AbortController().signal;
  expect((await readCharacterModelLibrary(signal)).designs.sword).toEqual(
    raw.designs.sword,
  );
  raw.modelRevision = "b".repeat(64);
  await expect(readCharacterModelLibrary(signal)).rejects.toThrow("does not match");
  raw.modelRevision = revision;
  delete (raw.designs as Record<string, unknown>).sword;
  await expect(readCharacterModelLibrary(signal)).rejects.toThrow("does not match");
  raw.designs.sword = nativeCharacterDesign();
  raw.designs.sword.thumbnails.female.x = 900;
  expect(characterModelLibraryValidator.safeParse(raw).success).toBe(false);
});
