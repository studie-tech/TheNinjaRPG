import { afterEach, expect, it, vi } from "bun:test";
import indexReference from "@/drizzle/data/characterModels/index.json";
import libraryReference from "@/drizzle/data/characterModels/library.json";
import locomotion from "@/drizzle/data/characterModels/locomotion.json";
import environment from "@/drizzle/data/worldEnvironment.json";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { readCharacterMediaJson } from "@/libs/characterSprites/media";
import * as fitted from "@/libs/rendering/world3d/fittedAppearance";
import { loadFittedArcher } from "@/libs/rendering/world3d/fittedArchery";
import {
  loadFittedCombatMotion,
  raiderWeapon,
} from "@/libs/rendering/world3d/fittedCombatLoader";
import * as models from "@/libs/rendering/world3d/modelMedia";
import terrainSurface from "@/libs/rendering/world3d/terrainSurface.json";
import { towerDefenseEnemyLooks } from "@/libs/rendering/world3d/towerDefenseActors";
import { collectShurikenSiegeMedia } from "@/standalone/shurikenSiege/media";
import {
  bundledMediaKey,
  serveBundledMedia,
  textureImageUrl,
  transformImageUrl,
} from "@/utils/image";
import type { CharacterModelProfile } from "@/validators/characterModel";
import type { CharacterAnimationName } from "@/validators/characterSprites";
import { packCharacterMedia } from "../../setup/characterMedia";

afterEach(() => vi.restoreAllMocks());

const fixture = () => {
  const ids = new Set([
      "body",
      ...[
        resolveSpriteAppearance({ gender: "Male" }),
        ...towerDefenseEnemyLooks().map((look) => look.appearance),
      ].flatMap((look) => look.layers.map((layer) => layer.profile)),
    ]),
    url = (name: string) => `https://uploadthing.b-cdn.net/f/${name}`,
    resource = (name: string) => ({
      url: url(name),
      bytes: 100,
      sha256: "a".repeat(64),
    }),
    profiles = new Map<string, CharacterModelProfile>();
  for (const id of ids) {
    const category =
      id === "body"
        ? "body"
        : id.startsWith("head-")
          ? "head"
          : id.startsWith("hair-")
            ? "hair"
            : "equipment";
    const variant = (body: string, hand: string) => ({
      media: {
        ...resource(`${id}-${body}-${hand}`),
        decodedBytes: 100,
        textures: [{ ...resource(`${id}-texture`), width: 16, height: 16 }],
      },
      detail: {
        medium: { ...resource(`${id}-${body}-medium`), decodedBytes: 100 },
        distant: {
          ...resource(`${id}-${body}-distant`),
          decodedBytes: 100,
          textures: [{ ...resource(`${id}-small-texture`), width: 8, height: 8 }],
        },
      },
      parts: [{ node: "mesh", skinned: true }],
      attachments: ["bow", "shield"].includes(id) ? [{ node: "mesh", bone: hand }] : [],
    });
    profiles.set(id, {
      version: 1,
      format: "model",
      profile: id,
      metadata: {
        category,
        replacementSlots: [],
        defaultColor: "gray",
        defaultEyes: "brown",
        ...(id === "bow" ? { twoHandedAnimations: ["shoot"] } : {}),
      },
      identity: {},
      variants: {
        male: { main: [variant("male", "right")], offhand: [variant("male", "left")] },
        female: {
          main: [variant("female", "right")],
          offhand: [variant("female", "left")],
        },
      },
    });
  }
  const files = new Map<string, Uint8Array<ArrayBuffer>>();
  const publish = (url: string, value: unknown) => {
    const { reference, packed } = packCharacterMedia(url, value);
    files.set(url, packed);
    return reference;
  };
  const index = {
    version: 1,
    format: "model",
    revision: "a".repeat(64),
    profiles: Object.fromEntries(
      [...profiles].map(([id, profile]) => [
        id,
        {
          name: id,
          image: url(`${id}-poster`),
          hidden: false,
          manifest: {
            ...publish(url(`${id}-definition`), profile),
            category: profile.metadata.category,
          },
        },
      ]),
    ),
  };
  const requested: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const data = files.get(String(input));
    if (!data) throw new Error("Missing test media");
    return new Response(data);
  });
  const read: typeof readCharacterMediaJson = (reference, signal) => {
    requested.push(reference.url);
    return readCharacterMediaJson(
      reference.url === indexReference.url ? publish(reference.url, index) : reference,
      signal,
    );
  };
  return { index, profiles, requested, read, url };
};

it("archives complete native appearance and texture dependencies, including the shield's physical off-hand and ranged layout", async () => {
  const f = fixture(),
    media = await collectShurikenSiegeMedia(f.read);
  expect(media.has(environment.url)).toBe(true);
  expect(media.has(terrainSurface.url)).toBe(true);
  expect(media.has(locomotion.male.url)).toBe(true);
  expect(media.has(locomotion.female.url)).toBe(true);
  expect(media.has(f.url("shield-male-left"))).toBe(true);
  expect(media.has(f.url("bow-female-right"))).toBe(true);
  expect(media.has(f.url("bow-texture"))).toBe(true);
  expect(media.has(f.url("body-male-right"))).toBe(true);
  expect(media.has(f.url("body-male-medium"))).toBe(true);
  expect(media.has(f.url("body-female-distant"))).toBe(true);
  expect(media.has(f.url("shield-small-texture"))).toBe(true);
  expect(media.has(f.url("body-female-right"))).toBe(true);
  expect([...media].some((url) => url.endsWith("-poster"))).toBe(false);
  expect(f.requested.length).toBe(f.profiles.size + 1);
  expect(new Set(f.requested).size).toBe(f.requested.length);
});

it("rejects an incomplete native dependency graph instead of shipping a partially offline archive", async () => {
  const f = fixture();
  delete f.index.profiles.bow;
  await expect(collectShurikenSiegeMedia(f.read)).rejects.toThrow(
    "Standalone character definition is unavailable: bow",
  );
});

it("serves every fitted hero and raider model from the portal at each detail level", async () => {
  const media = await collectShurikenSiegeMedia(fixture().read);
  const bundled = new Map(
    [...media].map((url, i) => [
      bundledMediaKey(transformImageUrl(url)),
      `assets/${i}`,
    ]),
  );
  const missing: string[] = [];
  vi.spyOn(fitted, "readFittedAppearance").mockImplementation(
    async (look, _, _sources, belt) =>
      fitted.completeFittedAppearance(
        look,
        {
          designs: {
            "hooded-cloak": {
              category: "equipment",
              replacementSlots: ["hair", "bandana"],
              replacesBodyParts: [],
              defaultColor: "black",
              defaultEyes: "brown",
            },
          },
        },
        belt,
      ),
  );
  // Capture the real leases selected by each loader before WebGL model assembly.
  const stop = new Error("Model decoding skipped");
  const acquire = vi.spyOn(models, "acquireModelMedia").mockImplementation(() => ({
    resource: Promise.reject(stop),
    release: vi.fn(),
  }));
  const hero = resolveSpriteAppearance({ gender: "Male" });
  hero.layers.push({ slot: "THROWN", profile: "shuriken", color: "gray" });
  const signal = new AbortController().signal;
  const invalidate = vi.fn();
  const onError = vi.fn();
  const looks = [{ appearance: hero, attack: undefined }, ...towerDefenseEnemyLooks()];
  for (const detail of ["full", "medium", "distant"] as const) {
    for (const { appearance, attack } of looks) {
      const cues = new Set<CharacterAnimationName>(
        attack
          ? ["walk", "combat", attack, "die"]
          : ["throw", "spellcast", "hurt", "die"],
      );
      if (raiderWeapon(appearance, cues) === "Bow") {
        await expect(
          loadFittedArcher(appearance, detail, signal, undefined, invalidate, onError),
        ).rejects.toBe(stop);
      } else {
        onError.mockClear();
        await loadFittedCombatMotion({
          appearance,
          detail,
          signal,
          invalidate,
          onError,
          cues,
          crowd: !!attack,
        });
        expect(onError).toHaveBeenCalledWith(stop);
      }
    }
  }
  serveBundledMedia(bundled, (url) => missing.push(url));
  try {
    textureImageUrl(libraryReference.url, 0);
    for (const [ref] of acquire.mock.calls) {
      textureImageUrl(ref.url, 0);
      for (const texture of ref.textures ?? []) textureImageUrl(texture.url, 0);
    }
    expect(missing).toEqual([]);
  } finally {
    serveBundledMedia(null);
  }
});
