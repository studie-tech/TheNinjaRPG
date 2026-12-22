import { afterEach, expect, it, vi } from "bun:test";
import type { Object3D } from "three";
import {
  AnimationClip,
  Bone,
  BufferAttribute,
  BufferGeometry,
  Group,
  MeshStandardMaterial,
  QuaternionKeyframeTrack,
  Skeleton,
  SkinnedMesh,
  VectorKeyframeTrack,
} from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import * as animations from "@/libs/rendering/world3d/characterAnimation";
import { loadCharacterModelAppearance } from "@/libs/rendering/world3d/characterAppearance";
import * as models from "@/libs/rendering/world3d/characterModel";
import * as media from "@/libs/rendering/world3d/modelMedia";
import * as profiles from "@/libs/rendering/world3d/modelProfile";
import type { CharacterManifestReference } from "@/validators/characterManifest";
import type { SpriteAppearance } from "@/validators/characterSprites";
import { characterAnimationNames } from "@/validators/characterSprites";
import { deferred } from "../../setup/deferred";
import {
  nativeCharacterAnimations,
  nativeCharacterEquipment,
  nativeCharacterModel,
} from "../../setup/nativeCharacterModel";

afterEach(() => vi.restoreAllMocks());

it.each([
  ["male", false],
  ["male", true],
  ["female", false],
  ["female", true],
] as const)(
  "keeps the %s body rig while selecting physical-hand equipment motion (left %s)",
  async (body, mirror) => {
    const f = setup(),
      weapon = nativeCharacterEquipment(f.body),
      selected = weapon.variants[body].motionSets![mirror ? "offhand" : "main"]!;
    const actor = await loadCharacterModelAppearance(
      {
        ...appearance,
        body,
        layers: [
          { profile: "body", slot: "body", color: "light" },
          { profile: weapon.profile, slot: "HAND_1", color: "gray", mirror },
        ],
      },
      "walk",
      new AbortController().signal,
      {
        profiles: new Map([
          ["body", f.body],
          [weapon.profile, weapon],
        ]),
      },
    );
    expect(actor.animationSources).toBe(selected.animations);
    expect(f.mediaRead).toHaveBeenNthCalledWith(
      1,
      f.body.variants[body].main[0]!.media,
    );
    expect(animations.acquireCharacterModelAnimation).toHaveBeenCalledWith(
      body,
      "walk",
      selected.animations,
    );
    actor.dispose();
    expect(f.releases.every((release) => release.mock.calls.length === 1)).toBe(true);
  },
);

it("keeps custom body motions when equipment was authored for another rig", async () => {
  const f = setup(),
    weapon = nativeCharacterEquipment(f.body),
    custom = structuredClone(f.body),
    own = nativeCharacterAnimations();
  custom.profile = "custom-body";
  custom.variants.female.main[0]!.media = {
    ...custom.variants.female.main[0]!.media,
    sha256: "d".repeat(64),
  };
  custom.variants.female.animations = own;
  const actor = await loadCharacterModelAppearance(
    {
      ...appearance,
      layers: [
        { profile: custom.profile, slot: "body", color: "light" },
        { profile: weapon.profile, slot: "HAND_1", color: "gray" },
      ],
    },
    "walk",
    new AbortController().signal,
    {
      profiles: new Map([
        ["body", f.body],
        [custom.profile, custom],
        [weapon.profile, weapon],
      ]),
    },
  );
  expect(actor.animationSources).toBe(own);
  expect(f.mediaRead).toHaveBeenNthCalledWith(1, custom.variants.female.main[0]!.media);
  actor.dispose();
});

it("gives the primary hand motion priority independently of layer order", async () => {
  const f = setup(),
    primary = nativeCharacterEquipment(f.body, "primary"),
    secondary = nativeCharacterEquipment(f.body, "secondary");
  const actor = await loadCharacterModelAppearance(
    {
      ...appearance,
      layers: [
        { profile: "body", slot: "body", color: "light" },
        { profile: secondary.profile, slot: "HAND_2", color: "gray", mirror: true },
        { profile: primary.profile, slot: "HAND_1", color: "gray" },
      ],
    },
    "walk",
    new AbortController().signal,
    {
      profiles: new Map([
        ["body", f.body],
        [primary.profile, primary],
        [secondary.profile, secondary],
      ]),
    },
  );
  expect(actor.animationSources).toBe(
    primary.variants.female.motionSets!.main.animations,
  );
  actor.dispose();
});

it.each(["standard", "another-rig"] as const)(
  "keeps %s primary motions when the secondary weapon has custom motions",
  async (kind) => {
    const f = setup(),
      primary = nativeCharacterEquipment(f.body, "primary"),
      secondary = nativeCharacterEquipment(f.body, "secondary");
    if (kind === "standard") delete primary.variants.female.motionSets;
    else
      primary.variants.female.motionSets!.main.rig.media = {
        ...primary.variants.female.motionSets!.main.rig.media,
        sha256: "e".repeat(64),
      };
    const actor = await loadCharacterModelAppearance(
      {
        ...appearance,
        layers: [
          { profile: "body", slot: "body", color: "light" },
          { profile: secondary.profile, slot: "HAND_2", color: "gray", mirror: true },
          { profile: primary.profile, slot: "HAND_1", color: "gray" },
        ],
      },
      "walk",
      new AbortController().signal,
      {
        profiles: new Map([
          ["body", f.body],
          [primary.profile, primary],
          [secondary.profile, secondary],
        ]),
      },
    );
    try {
      expect(actor.animationSources).toBeUndefined();
    } finally {
      actor.dispose();
    }
  },
);
const reference = (id: string): CharacterManifestReference => ({
  url: `https://uploadthing.b-cdn.net/f/${id}`,
  sha256: (id === "shirt" ? "b" : "a").repeat(64),
  bytes: 100,
  category: id === "body" ? "body" : "equipment",
  format: "model",
});
const appearance: SpriteAppearance = {
  version: 1,
  body: "female",
  layers: [
    { profile: "body", slot: "body", color: "light" },
    { profile: "shirt", slot: "shirt", color: "red" },
  ],
};
const setup = () => {
  const body = nativeCharacterModel("body");
  body.metadata.category = "body";
  body.metadata.replacementSlots = [];
  body.metadata.replacesBodyParts = [];
  const shirt = nativeCharacterModel();
  const directory = { body: reference("body"), shirt: reference("shirt") };
  const index = vi.spyOn(profiles, "readCharacterModelIndex").mockResolvedValue({
    version: 1,
    format: "model",
    revision: "c".repeat(64),
    profiles: Object.fromEntries(
      Object.entries(directory).map(([id, manifest]) => [
        id,
        {
          name: id,
          image: "https://uploadthing.b-cdn.net/f/poster",
          hidden: false,
          manifest,
        },
      ]),
    ),
  });
  const releases: ReturnType<typeof vi.fn>[] = [];
  const acquire = vi
    .spyOn(profiles, "acquireCharacterModelProfile")
    .mockImplementation((id) => {
      const release = vi.fn();
      releases.push(release);
      return { resource: Promise.resolve(id === "body" ? body : shirt), release };
    });
  const root = new Group(),
    part = new Group();
  part.name = "Outfit";
  root.add(part);
  const mediaRead = vi.spyOn(media, "acquireModelMedia").mockImplementation(() => {
    const release = vi.fn();
    releases.push(release);
    return {
      resource: Promise.resolve({
        scene: root,
        animations: [],
        parser: {
          associations: new Map([[part, { nodes: 0 }]]),
          json: { nodes: [{ name: "Outfit" }] },
        },
      } as unknown as GLTF),
      release,
    };
  });
  vi.spyOn(animations, "acquireCharacterModelAnimation").mockReturnValue({
    resource: Promise.resolve(new AnimationClip("walk", 1, [])),
    release: vi.fn(),
  });
  const dispose = vi.fn();
  const assemble = vi
    .spyOn(models, "createCharacterModel")
    .mockReturnValue({ root: new Group(), skeleton: new Skeleton(), dispose });
  return {
    body,
    shirt,
    directory,
    index,
    acquire,
    releases,
    assemble,
    dispose,
    mediaRead,
  };
};

it.each([
  ["headAttach", true],
  ["hand_r", false],
  ["hand_l", false],
] as const)("loads %s defeat policy (%s)", async (bone, dropOnDefeat) => {
  const f = setup();
  f.shirt.variants.female.main[0]!.attachments = [
    { node: "Outfit", bone, dropOnDefeat },
  ];
  const actor = await loadCharacterModelAppearance(
    appearance,
    "walk",
    new AbortController().signal,
  );
  try {
    expect(f.assemble.mock.calls.at(-1)?.[1][1]?.attachments).toEqual([
      { node: expect.any(Group), bone, dropOnDefeat },
    ]);
  } finally {
    actor.dispose();
  }
});

it("selects each physical surface once across repeated or overlapping part roots", async () => {
  const f = setup(),
    root = new Group(),
    part = new Group(),
    selected = new SkinnedMesh(),
    other = new SkinnedMesh();
  part.name = "Outfit";
  selected.name = "Selected";
  other.name = "Other";
  part.add(selected, other);
  root.add(part);
  f.shirt.variants.female.main[0]!.parts = [
    { node: "Outfit", skinned: true },
    { node: "Outfit", skinned: true },
    { node: "Selected", skinned: true },
  ];
  f.mediaRead.mockImplementation(() => ({
    resource: Promise.resolve({
      scene: root,
      animations: [],
      parser: {
        associations: new Map<Object3D, { nodes: number }>([
          [part, { nodes: 0 }],
          [selected, { nodes: 1 }],
          [other, { nodes: 2 }],
        ]),
        json: { nodes: [{ name: "Outfit" }, { name: "Selected" }, { name: "Other" }] },
      },
    } as unknown as GLTF),
    release: vi.fn(),
  }));
  const actor = await loadCharacterModelAppearance(
    appearance,
    "walk",
    new AbortController().signal,
  );
  expect(f.assemble.mock.calls[0]?.[1][1]?.meshes).toEqual([selected, other]);
  actor.dispose();
});

it.each(["body", "equipment"] as const)(
  "carries exact garment bakes with %s motions and releases failed source guards",
  async (owner) => {
    const f = setup(),
      motions = nativeCharacterAnimations();
    f.body.variants.female.animations = motions;
    const weapon = owner === "equipment" ? nativeCharacterEquipment(f.body) : undefined;
    const selected = weapon
      ? weapon.variants.female.motionSets!.main
      : f.body.variants.female;
    if (weapon)
      selected.animations = {
        ...motions,
        walk: { ...motions.walk, sha256: "b".repeat(64) },
      };
    const shirt = f.shirt.variants.female.main[0]!;
    shirt.media = { ...shirt.media, url: `${shirt.media.url}-baked-shirt` };
    const root = new Group(),
      part = new Group(),
      bone = new Bone();
    part.name = "Outfit";
    bone.name = "cloth_shirt";
    bone.userData.characterCloth = { length: 0.4, animationOnly: true };
    root.add(part, bone);
    root.userData.characterClothMotionSources = Object.fromEntries(
      Object.entries(motions).map(([name, ref]) => [name, ref.sha256]),
    );
    const garment = {
      scene: root,
      animations: characterAnimationNames
        .filter((name) => name !== "stand")
        .map(
          (name) =>
            new AnimationClip(`cloth:${name}`, 1, [
              new VectorKeyframeTrack(
                "cloth_shirt.position",
                [0, 1],
                [0, 0, 0, 0, 0, 0],
              ),
              new QuaternionKeyframeTrack(
                "cloth_shirt.quaternion",
                [0, 1],
                [0, 0, 0, 1, 0, 0, 0, 1],
              ),
            ]),
        ),
      parser: {
        associations: new Map([[part, { nodes: 0 }]]),
        json: { nodes: [{ name: "Outfit" }] },
      },
    } as unknown as GLTF;
    const alternate = weapon
      ? new AnimationClip(`cloth:walk:${selected.animations!.walk.sha256}`, 1, [
          new VectorKeyframeTrack(
            "cloth_shirt.position",
            [0, 0.5, 1],
            [0, 0, 0, 0.1, 0.2, 0, 0, 0, 0],
          ),
          garment.animations[0]!.tracks[1]!,
        ])
      : undefined;
    if (alternate) {
      root.userData.characterClothMotionVariants = {
        walk: [selected.animations!.walk.sha256],
      };
      garment.animations.push(alternate);
    }
    const original = f.mediaRead.getMockImplementation()!;
    const release = vi.fn();
    f.mediaRead.mockImplementation((reference) =>
      reference.url === shirt.media.url
        ? { resource: Promise.resolve(garment), release }
        : original(reference),
    );
    const definitions = new Map([
      ["body", f.body],
      ["shirt", f.shirt],
    ]);
    if (weapon) definitions.set(weapon.profile, weapon);
    const look = {
      ...appearance,
      layers: [
        ...appearance.layers,
        ...(weapon ? [{ profile: weapon.profile, slot: "HAND_1", color: "gray" }] : []),
      ],
    };
    const load = () =>
      loadCharacterModelAppearance(look, "walk", new AbortController().signal, {
        profiles: definitions,
      });
    const actor = await load();
    expect(actor.clip.tracks).toHaveLength(2);
    expect(actor.animationSources).toMatchObject({ motions: selected.animations });
    if (alternate) expect(actor.clip.tracks[0]).toBe(alternate.tracks[0]);
    else expect(actor.animationSources).toEqual({ motions, cloth: garment.animations });
    actor.dispose();
    expect(release).toHaveBeenCalledTimes(1);
    selected.animations = {
      ...selected.animations!,
      walk: { ...selected.animations!.walk, sha256: "f".repeat(64) },
    };
    await expect(load()).rejects.toThrow("does not match");
    expect(release).toHaveBeenCalledTimes(2);
    expect(f.releases.every((fn) => fn.mock.calls.length > 0)).toBe(true);
  },
);

it("loads saved native sources without consulting deployment geometry and releases every lease", async () => {
  const f = setup();
  const actor = await loadCharacterModelAppearance(
    appearance,
    "walk",
    new AbortController().signal,
    { sources: async () => f.directory },
  );
  expect(f.index).not.toHaveBeenCalled();
  expect(f.acquire).toHaveBeenCalledWith("shirt", f.directory.shirt);
  expect(f.assemble.mock.calls[0]?.[1][1]?.colors?.base).toEqual(
    f.shirt.metadata.materialPalette?.red,
  );
  actor.dispose();
  actor.dispose();
  expect(f.dispose).toHaveBeenCalledTimes(1);
  expect(f.releases.every((release) => release.mock.calls.length === 1)).toBe(true);
});

it("assembles a custom body on its own reduced rig without loading canonical or full geometry", async () => {
  const f = setup(),
    draft = structuredClone(f.body),
    motions = nativeCharacterAnimations();
  draft.profile = "custom-body";
  const selected = draft.variants.female;
  selected.animations = motions;
  selected.meleeReach = { punch: 1.4, slash: 1.25, thrust: 1.6 };
  selected.main[0]!.detail = {
    distant: {
      ...selected.main[0]!.media,
      sha256: "d".repeat(64),
      url: "https://uploadthing.b-cdn.net/f/custom-body-distant",
    },
  };
  // A different rest position fails the strict assembler when the human template is used.
  const root = new Group(),
    bone = new Bone(),
    geometry = new BufferGeometry(),
    material = new MeshStandardMaterial();
  bone.name = "root";
  bone.position.y = 0.8;
  root.add(bone);
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
  );
  geometry.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(12), 4));
  geometry.setAttribute(
    "skinWeight",
    new BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4),
  );
  const mesh = new SkinnedMesh(geometry, material);
  mesh.name = "Outfit";
  root.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new Skeleton([bone]));
  f.mediaRead.mockImplementation(() => ({
    resource: Promise.resolve({
      scene: root,
      animations: [],
      parser: {
        associations: new Map([[mesh, { nodes: 0 }]]),
        json: { nodes: [{ name: "Outfit" }] },
      },
    } as unknown as GLTF),
    release: vi.fn(),
  }));
  f.assemble.mockRestore();
  const actor = await loadCharacterModelAppearance(
    {
      ...appearance,
      layers: [{ profile: draft.profile, slot: "body", color: "light" }],
    },
    "walk",
    new AbortController().signal,
    {
      profiles: new Map([
        ["body", f.body],
        [draft.profile, draft],
      ]),
      detail: "distant",
      animations: ["punch", "walk"],
    },
  );
  try {
    expect(actor.skeleton.bones[0]?.position.y).toBeCloseTo(0.8);
    expect(actor.animationSources).toBe(motions);
    expect(actor.meleeReach).toEqual(selected.meleeReach);
    expect(actor.matchesDetail("distant")).toBe(true);
    expect(actor.matchesDetail("full")).toBe(false);
    expect(f.mediaRead.mock.calls.map(([ref]) => ref.sha256)).toEqual([
      "d".repeat(64),
      "d".repeat(64),
    ]);
    expect(animations.acquireCharacterModelAnimation).toHaveBeenCalledWith(
      "female",
      "punch",
      motions,
    );
    expect(animations.acquireCharacterModelAnimation).toHaveBeenCalledTimes(2);
  } finally {
    actor.dispose();
    mesh.skeleton.dispose();
    geometry.dispose();
    material.dispose();
  }
});
it("substitutes missing natural traits before acquiring the saved outfit", async () => {
  const f = setup();
  const saved: SpriteAppearance = {
    ...appearance,
    layers: [
      ...appearance.layers,
      { slot: "hair", profile: "hair-braid", color: "red" },
      { slot: "head", profile: "head-round", color: "light", eyes: "green" },
      { slot: "beard", profile: "beard-long", color: "red" },
      { slot: "tattoo", profile: "tattoo", color: "black" },
      { slot: "scar", profile: "scar", color: "black" },
    ],
  };
  const before = structuredClone(saved);
  const actor = await loadCharacterModelAppearance(
    saved,
    "walk",
    new AbortController().signal,
    {
      sources: async () => ({
        ...f.directory,
        "hair-short": reference("hair-short"),
        "head-hard": reference("head-hard"),
      }),
    },
  );
  try {
    expect(f.index).not.toHaveBeenCalled();
    expect(f.acquire.mock.calls.map(([id]) => id)).toEqual([
      "body",
      "shirt",
      "hair-short",
      "head-hard",
    ]);
    expect(saved).toEqual(before);
  } finally {
    actor.dispose();
  }
});

it.each([false, true])(
  "omits only unconverted equipment from the rendered outfit (draft %s)",
  async (draft) => {
    const f = setup();
    f.shirt.metadata.replacementSlots = [];
    const sword = nativeCharacterEquipment(f.body, "sword");
    const saved: SpriteAppearance = {
      ...appearance,
      layers: [
        ...appearance.layers,
        { slot: "HEAD", profile: "bandana-bordered", color: "red" },
        { slot: "WAIST", profile: "belt", color: "black" },
        { slot: "HAND_1", profile: "sword", color: "gray" },
      ],
    };
    const before = structuredClone(saved);
    const actor = await loadCharacterModelAppearance(
      saved,
      "walk",
      new AbortController().signal,
      {
        sources: async () => ({
          ...f.directory,
          "bandana-bordered": null,
          belt: reference("belt"),
          sword: null,
        }),
        profiles: draft ? new Map([["sword", sword]]) : undefined,
      },
    );
    try {
      expect(f.acquire.mock.calls.map(([id]) => id)).toEqual(["body", "shirt", "belt"]);
      expect(f.assemble.mock.calls[0]?.[1]).toHaveLength(draft ? 4 : 3);
      if (draft)
        expect(actor.animationSources).toBe(
          sword.variants.female.motionSets!.main.animations,
        );
      expect(saved).toEqual(before);
    } finally {
      actor.dispose();
    }
  },
);

it.each(["shirt", "preview"])("requires an unconverted %s layer", async (slot) => {
  const f = setup();
  await expect(
    loadCharacterModelAppearance(
      {
        ...appearance,
        layers: [{ slot, profile: "unconverted", color: "red" }],
      },
      "walk",
      new AbortController().signal,
      { sources: async () => ({ ...f.directory, unconverted: null }) },
    ),
  ).rejects.toThrow("unavailable: unconverted");
  expect(f.acquire).not.toHaveBeenCalled();
});

it("requires the base hair when a saved hairstyle is unavailable", async () => {
  const f = setup();
  await expect(
    loadCharacterModelAppearance(
      {
        ...appearance,
        layers: [
          ...appearance.layers,
          { slot: "hair", profile: "hair-braid", color: "red" },
        ],
      },
      "walk",
      new AbortController().signal,
      { sources: async () => f.directory },
    ),
  ).rejects.toThrow("unavailable: hair-short");
  expect(f.acquire).not.toHaveBeenCalled();
});

it("does not resurrect a deleted source from a deployment baseline", async () => {
  const f = setup();
  await expect(
    loadCharacterModelAppearance(appearance, "walk", new AbortController().signal, {
      sources: async () => ({ body: f.directory.body }),
    }),
  ).rejects.toThrow("unavailable: shirt");
  expect(f.index).not.toHaveBeenCalled();
  expect(f.acquire).not.toHaveBeenCalled();
});
it("shares a baseline lookup only for existing designs awaiting native conversion", async () => {
  const f = setup();
  const actor = await loadCharacterModelAppearance(
    appearance,
    "walk",
    new AbortController().signal,
    { sources: async () => ({ body: null, shirt: null }) },
  );
  expect(f.index).toHaveBeenCalledTimes(1);
  expect(f.acquire).toHaveBeenCalledWith("shirt", f.directory.shirt);
  actor.dispose();
});
it("uses an unsaved draft before a saved source while keeping the canonical body authoritative", async () => {
  const f = setup(),
    draft = structuredClone(f.shirt);
  draft.metadata.defaultColor = "blue";
  const actor = await loadCharacterModelAppearance(
    appearance,
    "walk",
    new AbortController().signal,
    {
      sources: async () => ({ body: f.directory.body }),
      profiles: new Map([["shirt", draft]]),
    },
  );
  expect(f.acquire).toHaveBeenCalledTimes(1);
  expect(f.acquire.mock.calls[0]?.[0]).toBe("body");
  expect(f.index).not.toHaveBeenCalled();
  actor.dispose();
});
it("acquires no profiles when a scene is cancelled during directory loading", async () => {
  const f = setup(),
    pending = deferred<typeof f.directory>(),
    controller = new AbortController();
  const request = loadCharacterModelAppearance(appearance, "walk", controller.signal, {
    sources: () => pending.promise,
  });
  controller.abort();
  pending.resolve(f.directory);
  await expect(request).rejects.toThrow();
  expect(f.acquire).not.toHaveBeenCalled();
});

it("cancels queued profiles, animations and models when a pending appearance is abandoned", async () => {
  const f = setup(),
    controller = new AbortController(),
    started = deferred(),
    pending = deferred<AnimationClip>(),
    releaseAnimation = vi.fn();
  vi.spyOn(animations, "acquireCharacterModelAnimation").mockImplementation(() => {
    started.resolve();
    return { resource: pending.promise, release: releaseAnimation };
  });
  const request = loadCharacterModelAppearance(appearance, "walk", controller.signal, {
    sources: async () => f.directory,
  });
  await started.promise;
  controller.abort();
  pending.reject(controller.signal.reason);
  await expect(request).rejects.toThrow();
  for (const release of [...f.releases, releaseAnimation]) {
    expect(release).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledWith("cancelQueued");
  }
  expect(f.assemble).not.toHaveBeenCalled();
});

it("loads only the selected geometry tier and shares it with the canonical rig", async () => {
  const f = setup();
  const base = f.body.variants.female.main[0]!,
    shirt = f.shirt.variants.female.main[0]!;
  base.detail = {
    distant: {
      ...base.media,
      sha256: "c".repeat(64),
      url: base.media.url + "-body-distant",
    },
  };
  shirt.detail = {
    distant: {
      ...shirt.media,
      sha256: "d".repeat(64),
      url: shirt.media.url + "-shirt-distant",
    },
  };
  const actor = await loadCharacterModelAppearance(
    appearance,
    "walk",
    new AbortController().signal,
    {
      sources: async () => f.directory,
      detail: "distant",
    },
  );
  const reads = f.mediaRead.mock.calls.map(([ref]) => ref.sha256);
  expect(reads).toEqual(["c".repeat(64), "c".repeat(64), "d".repeat(64)]);
  expect(actor.matchesDetail("distant")).toBe(true);
  expect(actor.matchesDetail("full")).toBe(false);
  actor.dispose();
});

it("reuses full geometry for absent detail levels without changing dyes or coverage", async () => {
  const f = setup();
  const actor = await loadCharacterModelAppearance(
    appearance,
    "walk",
    new AbortController().signal,
    {
      sources: async () => f.directory,
      detail: "distant",
    },
  );
  expect(actor.matchesDetail("full")).toBe(true);
  expect(actor.matchesDetail("medium")).toBe(true);
  expect(f.assemble.mock.calls[0]?.[1][1]?.colors?.base).toEqual(
    f.shirt.metadata.materialPalette?.red,
  );
  actor.dispose();
});

it.each(["male", "female"] as const)(
  "composes initial %s outfit contact without fetching additional media",
  async (body) => {
    const f = setup(),
      motions = nativeCharacterAnimations();
    f.body.variants[body].animations = motions;
    const original = f.mediaRead.getMockImplementation()!;
    f.mediaRead.mockImplementation((reference) => {
      const lease = original(reference);
      return {
        ...lease,
        resource: lease.resource.then((model) => {
          model.scene.userData.characterGroundContact = {
            version: 1,
            motions: {
              walk: [
                {
                  source: motions.walk.sha256,
                  times: [0, 0.5, 1],
                  heights: [0, 0.03, 0],
                },
              ],
            },
          };
          return model;
        }),
      };
    });
    const actor = await loadCharacterModelAppearance(
      { ...appearance, body },
      "walk",
      new AbortController().signal,
      {
        profiles: new Map([
          ["body", f.body],
          ["shirt", f.shirt],
        ]),
      },
    );
    expect(actor.clip.tracks.at(-1)?.name).toBe("character_ground_contact.position[y]");
    expect(actor.root.getObjectByName("character_ground_contact")).toBeTruthy();
    expect(
      actor.animationSources &&
        "contacts" in actor.animationSources &&
        actor.animationSources.contacts?.length,
    ).toBe(2);
    expect(f.mediaRead).toHaveBeenCalledTimes(3);
    actor.dispose();
    expect(f.releases.every((release) => release.mock.calls.length === 1)).toBe(true);
  },
);
