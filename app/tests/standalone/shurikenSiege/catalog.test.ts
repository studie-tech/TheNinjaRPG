import { afterEach, expect, it, vi } from "bun:test";
import indexReference from "@/drizzle/data/characterModels/index.json";
import locomotion from "@/drizzle/data/characterModels/locomotion.json";
import environment from "@/drizzle/data/worldEnvironment.json";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { readCharacterMediaJson } from "@/libs/characterSprites/media";
import terrainSurface from "@/libs/rendering/world3d/terrainSurface.json";
import { towerDefenseEnemyLooks } from "@/libs/rendering/world3d/towerDefenseActors";
import { collectShurikenSiegeMedia } from "@/standalone/shurikenSiege/media";
import type { CharacterModelProfile } from "@/validators/characterModel";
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
