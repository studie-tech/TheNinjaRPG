import { expect, it, vi } from "bun:test";
import fitted from "@/drizzle/data/characterModels/fitted.json";
import {
  anonymousSpriteAppearance,
  previewSpriteDesign,
  resolveSpriteAppearance,
  withSpriteEquipment,
} from "@/libs/characterSprites/appearance";
import { LEMU_APPEARANCE } from "@/libs/characterSprites/lemu";
import { silentBladeOutlawLooks } from "@/libs/rendering/silentBladePresentation";
import { resolveWorldActorAppearance } from "@/libs/rendering/world3d/actorAppearance";
import {
  beardFitFor,
  beltCutFor,
  coveredBeadEnds,
  fittedArtworkFingerprint,
  fittedModelReferences,
  leatherCuffFor,
  matchesFittedArtwork,
  resolveFittedDesignPreview,
  resolveFittedModelReferences,
  resolveFittedOutfit,
  resolveWornOutfit,
  starterPairFit,
  tuckedClaspFor,
  usesCanonicalHands,
  usesWorkshopProportions,
} from "@/libs/rendering/world3d/fittedModelReferences";
import {
  foxEars,
  foxTailPants,
  foxTailShorts,
  foxTailSkirt,
  foxTails,
  longFoxEars,
} from "@/libs/rendering/world3d/foxEquipment";
import * as profiles from "@/libs/rendering/world3d/modelProfile";
import { worldNpcAppearances } from "@/libs/rendering/world3d/npcAppearances";
import { towerDefenseEnemyLooks } from "@/libs/rendering/world3d/towerDefenseActors";
import { SB_REGIONS } from "@/libs/silentBlade/content";
import { characterManifestReferenceValidator } from "@/validators/characterManifest";
import type { SpriteAppearance } from "@/validators/characterSprites";
import {
  faceShapeProfiles,
  facialHairStyleProfiles,
  hairStyleProfiles,
} from "@/validators/register";

import { defaultSpriteWardrobe } from "@/validators/spriteWardrobe";
import { nativeCharacterModel } from "../../setup/nativeCharacterModel";

const baseline = new Map(
  Object.entries(fitted).map(([id, entry]) => [
    id,
    characterManifestReferenceValidator.parse({
      ...entry.manifest,
      sha256: entry.source,
    }),
  ]),
);
const lookup = (id: string) => baseline.get(id);

it.each([false, true])(
  "fits only the complete anonymous uniform (ANBU: %s)",
  async (anbu) => {
    const appearance = anonymousSpriteAppearance(anbu);
    const saved = structuredClone(appearance);
    const publicLook = resolveWorldActorAppearance({
      spriteAppearance: appearance,
      isAi: true,
      avatar: "unrelated.png",
    });
    expect(publicLook).toEqual(saved);
    const refs = fittedModelReferences(appearance, lookup);
    expect(refs?.size).toBe(appearance.layers.length);
    expect(refs?.get("hood")?.sha256).toBe(fitted.hood.manifest.sha256);
    expect(refs?.has("mask")).toBe(anbu);
    expect(await resolveFittedModelReferences(appearance, lookup)).toEqual(refs);
    for (const layer of appearance.layers) {
      const missing = (id: string) => (id === layer.profile ? undefined : lookup(id));
      expect(fittedModelReferences(appearance, missing)).toBeUndefined();
      expect(await resolveFittedModelReferences(appearance, missing)).toBeUndefined();
    }
    for (const layers of [
      appearance.layers.slice(1),
      [...appearance.layers, { profile: "hair-short", color: "black" }],
      appearance.layers.map((layer) =>
        layer.profile === "shirt" ? { ...layer, color: "red" } : layer,
      ),
      appearance.layers.map((layer) =>
        layer.profile === "hood" ? { ...layer, mirror: true } : layer,
      ),
    ]) {
      const changed = { ...appearance, layers };
      expect(fittedModelReferences(changed, lookup)).toBeUndefined();
      expect(await resolveFittedModelReferences(changed, lookup)).toBeUndefined();
    }
    expect(appearance).toEqual(saved);
  },
);

it("fits complete side-game uniforms and falls back when a garment is unavailable", async () => {
  const tower = towerDefenseEnemyLooks();
  const mei = silentBladeOutlawLooks("mei");
  const horizon = silentBladeOutlawLooks("horizon");
  const akikaze = silentBladeOutlawLooks("akikaze");
  const wrapped = [
    mei.crew[0]!,
    akikaze.crew[2]!,
    tower[1]!.appearance,
    horizon.crew[0]!,
    silentBladeOutlawLooks("akasumi").crew[2]!,
  ];
  for (const outfit of wrapped) {
    expect(fittedModelReferences(outfit, lookup)?.get("kerchief")?.sha256).toBe(
      fitted.kerchief.withTuckedHair.sha256,
    );
  }
  const missingShirt = (id: string) =>
    id === "shirt-sleeveless" ? undefined : lookup(id);
  expect(fittedModelReferences(horizon.crew[2]!, missingShirt)).toBeUndefined();
  const knight = tower[2]!.appearance;
  expect(
    fittedModelReferences(
      {
        ...knight,
        layers: knight.layers.map((layer) => ({ ...layer, mirror: false })),
      },
      lookup,
    ),
  ).toBeUndefined();
  const mailed = [tower[2]!.appearance, tower[5]!.appearance, akikaze.captain];
  for (const outfit of mailed) {
    expect(outfit.layers).toContainEqual(
      expect.objectContaining({ slot: "legs", profile: "pants" }),
    );
    expect(
      fittedModelReferences(
        { ...outfit, layers: outfit.layers.filter((l) => l.slot !== "legs") },
        lookup,
      ),
    ).toBeUndefined();
  }
  expect(
    fittedModelReferences(tower[5]!.appearance, lookup)?.get("cloak")?.sha256,
  ).toBe(fitted.cloak.withNarrowShoulders.sha256);
  const hoodedGuard = silentBladeOutlawLooks("hyorin").crew[0]!;
  expect(hoodedGuard.layers).toContainEqual(
    expect.objectContaining({ slot: "shirt", profile: "shirt" }),
  );
  expect(fittedModelReferences(hoodedGuard, lookup)?.get("cloak")?.sha256).toBe(
    fitted.cloak.withNarrowShoulders.sha256,
  );
  expect(
    fittedModelReferences(hoodedGuard, (id) =>
      id === "shirt" ? undefined : lookup(id),
    ),
  ).toBeUndefined();
  const winter = silentBladeOutlawLooks("hyorin").captain;
  const winterFits = fittedModelReferences(winter, lookup);
  expect(winterFits?.get("hooded-cloak")?.sha256).toBe(
    fitted["hooded-cloak"].withLayeredHair.sha256,
  );
  expect(winterFits?.get("hair-long")?.sha256).toBe(
    fitted["hair-long"].withFoldedHood.sha256,
  );
  expect(fittedModelReferences(horizon.crew[1]!, lookup)?.get("bandana")?.sha256).toBe(
    fitted.bandana.withPonytail.sha256,
  );
  for (const [outfit, blade] of [
    [mei.captain, "rapier"],
    [mei.crew[0]!, "scimitar"],
  ] as const) {
    const fit = fittedModelReferences(outfit, lookup);
    expect(fit?.get(blade)).toEqual(lookup(blade));
    expect(fit?.get("wind-robe")?.sha256).toBe(fitted["wind-robe"].manifest.sha256);
  }
  const uniforms = [
    ...tower.map(({ appearance }) => appearance),
    ...SB_REGIONS.flatMap((region) => {
      const { crew, captain } = silentBladeOutlawLooks(region);
      return [...crew, captain];
    }),
  ];
  for (const uniform of uniforms) {
    const references = fittedModelReferences(uniform, lookup);
    expect(references?.size).toBe(uniform.layers.length);
    expect(await resolveFittedModelReferences(uniform, lookup)).toEqual(references);
    for (const { profile } of uniform.layers) {
      const missing = (id: string) => (id === profile ? undefined : lookup(id));
      expect(fittedModelReferences(uniform, missing)).toBeUndefined();
      expect(await resolveFittedModelReferences(uniform, missing)).toBeUndefined();
    }
  }
  expect(
    fittedModelReferences(silentBladeOutlawLooks("akasumi").crew[0]!, lookup)?.get(
      "hood-sack",
    )?.sha256,
  ).toBe(fitted["hood-sack"].withEyeOpenings.sha256);
  for (const outfit of [
    tower[4]!.appearance,
    silentBladeOutlawLooks("akasumi").captain,
  ]) {
    expect(fittedModelReferences(outfit, lookup)?.get("hooded-cloak")?.sha256).toBe(
      fitted["hooded-cloak"].withLayeredHair.sha256,
    );
    expect(
      fittedModelReferences(
        { ...outfit, layers: outfit.layers.filter((l) => l.slot !== "legs") },
        lookup,
      ),
    ).toBeUndefined();
  }
  expect(
    fittedModelReferences(silentBladeOutlawLooks("hyorin").crew[2]!, lookup)?.get(
      "scarf",
    )?.sha256,
  ).toBe(fitted.scarf.withFaceAccessory.sha256);
  expect(
    fittedModelReferences(silentBladeOutlawLooks("akikaze").crew[1]!, lookup)?.get(
      "headband-tied",
    )?.sha256,
  ).toBe(fitted["headband-tied"].withClockworkMask.sha256);
  expect(fittedModelReferences(horizon.captain, lookup)?.get("cloak")?.sha256).toBe(
    fitted.cloak.withNarrowShoulders.sha256,
  );
});

it("binds every fitted design to its artwork and published default dye", () => {
  for (const { artwork, defaultColor } of Object.values(fitted)) {
    expect(defaultColor).toBeTruthy();
    expect(artwork.length).toBeGreaterThan(0);
    for (const hash of artwork) expect(hash).toMatch(/^[a-f0-9]{64}$/);
  }
});

it("keeps the artwork identity across presentation, dye name and default dye edits", async () => {
  const source = nativeCharacterModel();
  source.metadata.materialLabels = { cloth: "Tunic" };
  const expected = await fittedArtworkFingerprint(source);
  const cosmetic = nativeCharacterModel();
  cosmetic.metadata.materialLabels = { cloth: "Fabric" };
  cosmetic.metadata.defaultColor = "red";
  delete cosmetic.presentation;
  expect(await fittedArtworkFingerprint(cosmetic)).toBe(expected);
  expect(await matchesFittedArtwork(cosmetic, "blue", [expected], "original")).toBe(
    true,
  );
  expect(await matchesFittedArtwork(cosmetic, "original", [expected], "original")).toBe(
    false,
  );
  expect(await matchesFittedArtwork(cosmetic, "original", [expected], "red")).toBe(
    true,
  );
  const painted = nativeCharacterModel();
  painted.metadata.materialPalette = { red: [1, 0, 0] };
  const altered = nativeCharacterModel();
  altered.variants.female.main[0]!.media.sha256 = "b".repeat(64);
  const coverage = nativeCharacterModel();
  coverage.metadata.replacesBodyParts = [];
  const fur = nativeCharacterModel();
  fur.metadata.materialLabels = { fur: "Coat" };
  for (const edit of [painted, altered, coverage, fur])
    expect(await fittedArtworkFingerprint(edit)).not.toBe(expected);
});

it.each(["Male", "Female"])(
  "uses the equipped %s fit for design previews while preserving edited geometry",
  async (gender) => {
    const base = resolveSpriteAppearance({ gender });
    const source = nativeCharacterModel("plate");
    source.metadata.replacementSlots = ["shirt"];
    const draft = structuredClone(source);
    delete draft.presentation;
    const appearance = previewSpriteDesign(
      base,
      "plate",
      draft.metadata,
      "black",
      "blue",
      false,
    );
    const release = vi.fn();
    const acquire = vi
      .spyOn(profiles, "acquireCharacterModelProfile")
      .mockImplementation(() => ({
        resource: Promise.resolve(source),
        release,
      }));
    const preview = (model: typeof source) =>
      resolveFittedDesignPreview(appearance, lookup, new Map([["plate", model]]));
    try {
      const expected = fittedModelReferences(
        withSpriteEquipment(base, [
          { slot: "CHEST", profile: "plate", color: "black" },
        ]),
        lookup,
      );
      expect(expected).toBeDefined();
      const result = await preview(draft);
      expect(result?.references).toEqual(expected);
      expect(result?.appearance.layers).toContainEqual(
        expect.objectContaining({ slot: "CHEST", profile: "plate" }),
      );
      expect(result?.appearance.layers).toContainEqual(
        expect.objectContaining({ slot: "shirt", profile: "shirt" }),
      );
      const changed = structuredClone(draft);
      changed.variants.female.main[0]!.media.sha256 = "b".repeat(64);
      expect(await preview(changed)).toBeUndefined();
      expect(release).toHaveBeenCalledTimes(2);
      const drafts = new Map([["plate", draft]]);
      expect(
        await resolveFittedDesignPreview(
          appearance,
          (id) => (id === "plate" ? null : lookup(id)),
          drafts,
        ),
      ).toBeUndefined();
      expect(await resolveFittedDesignPreview(base, lookup, drafts)).toBeUndefined();
      expect(
        await resolveFittedDesignPreview(
          appearance,
          lookup,
          new Map([...drafts, ["body", nativeCharacterModel("body")]]),
        ),
      ).toBeUndefined();
      expect(acquire).toHaveBeenCalledTimes(2);
      acquire.mockImplementationOnce(() => ({
        resource: Promise.reject(new Error("Source offline")),
        release,
      }));
      expect(await preview(draft)).toBeUndefined();
      expect(release).toHaveBeenCalledTimes(3);
    } finally {
      acquire.mockRestore();
    }
  },
);

it("checks only republished garments and rejects the whole fit for changed artwork", async () => {
  const appearance = resolveSpriteAppearance({ gender: "Female" });
  const lease = vi.fn();
  const model = nativeCharacterModel();
  model.metadata.materialPalette = { black: [0, 0, 0] };
  const acquire = vi
    .spyOn(profiles, "acquireCharacterModelProfile")
    .mockImplementation(() => ({
      resource: Promise.resolve(model),
      release: lease,
    }));
  try {
    expect(await resolveFittedModelReferences(appearance, lookup)).toEqual(
      fittedModelReferences(appearance, lookup),
    );
    expect(acquire).not.toHaveBeenCalled();
    const republished = characterManifestReferenceValidator.parse({
      ...fitted.shirt.manifest,
      sha256: "d".repeat(64),
    });
    const edited = (id: string) => (id === "shirt" ? republished : lookup(id));
    expect(await resolveFittedModelReferences(appearance, edited)).toBeUndefined();
    expect(acquire).toHaveBeenCalledTimes(1);
    expect(lease).toHaveBeenCalledTimes(1);
    acquire.mockImplementationOnce(() => ({
      resource: Promise.reject(new Error("unavailable")),
      release: lease,
    }));
    await expect(resolveFittedModelReferences(appearance, edited)).rejects.toThrow(
      "unavailable",
    );
    expect(lease).toHaveBeenCalledTimes(2);
  } finally {
    acquire.mockRestore();
  }
});

it.each([
  ["tunic-97a397650b", "HAND_1", "shoulders-4844969b1d"],
  ["trousers-8e1879c02a", "BACK", "shoulders-4844969b1d"],
  ["headwear-1477253d20", "HAND_1", "shoulders-90ddb9d770"],
] as const)(
  "fits the %s uniform and keeps its shoulder shape across dressing orders",
  (garment, attachment, shoulders) => {
    const source = worldNpcAppearances.find(({ appearance }) =>
      [garment, shoulders].every((id) =>
        appearance.layers.some((layer) => layer.profile === id),
      ),
    )?.appearance;
    if (!source) throw new Error("Missing NPC uniform");
    const layers = source.layers.filter((layer) => layer.slot !== attachment);
    const look = { ...source, layers };
    const fit = fittedModelReferences(look, lookup);
    expect(fit?.size).toBe(layers.length);
    expect(fit?.get(shoulders)?.sha256).toBe(fitted[shoulders].manifest.sha256);
    expect(
      fittedModelReferences({ ...look, layers: [...layers].reverse() }, lookup),
    ).toEqual(fit);
    if (garment === "headwear-1477253d20")
      expect(fit?.get("hood-sack")?.sha256).toBe(
        fitted["hood-sack"].withEyeOpenings.sha256,
      );
    expect(
      fittedModelReferences(
        { ...look, layers: layers.filter((layer) => layer.profile !== shoulders) },
        lookup,
      ),
    ).toBeUndefined();
  },
);

it.each([
  "tide-aureole",
  "scaled-guard-hood",
  "scaled-serpent-hood",
  "headwear-71a0d74ebd",
  "icebranch-crown",
] as const)("fits the %s clothing set independently of dressing order", (headwear) => {
  const source = worldNpcAppearances.find(({ appearance }) =>
    appearance.layers.some((layer) => layer.profile === headwear),
  )?.appearance;
  if (!source) throw new Error("Missing NPC uniform");
  const layers = source.layers.filter(
    ({ slot }) =>
      slot !== "HAND_1" &&
      slot !== "HAND_2" &&
      !(headwear === "icebranch-crown" && slot === "BACK"),
  );
  const look = { ...source, layers };
  const fit = fittedModelReferences(look, lookup);
  expect(fit?.size).toBe(layers.length);
  expect(fit?.get(headwear)?.sha256).toBe(fitted[headwear].manifest.sha256);
  expect(
    fittedModelReferences({ ...look, layers: [...layers].reverse() }, lookup),
  ).toEqual(fit);
  expect(
    fittedModelReferences(
      { ...look, layers: layers.filter(({ slot }) => slot !== "feet") },
      lookup,
    ),
  ).toBeUndefined();
});

it.each([
  ["male", ["hair-messy", "armarmour"]],
  ["male", ["draped-field-tabard", "long-field-scarf"]],
  ["male", ["ceremonial-wrap", "beads", "cloth-wrist-wraps"]],
  ["male", ["tunic-08a834ade5", "long-field-scarf"]],
  ["female", ["headwear-54ce832f68", "headband"]],
  ["male", ["tunic-aad010a02b", "hood"]],
  ["male", ["single-shoulder-wrap", "cloth-wrist-wraps"]],
  ["male", ["fingerless-gloves", "headwear-85d99e4047", "plate"]],
  ["male", ["conical-travel-hat", "field-shoulder-guards"]],
  ["male", ["footarmour", "cinder-mail"]],
  ["male", ["loose-field-trousers", "ragged-wrap-tunic"]],
] as const)(
  "fits the %s NPC clothing set with %j in either order",
  (body, profiles) => {
    const source = worldNpcAppearances.find(
      ({ appearance }) =>
        appearance.body === body &&
        profiles.every((id) => appearance.layers.some((layer) => layer.profile === id)),
    )?.appearance;
    if (!source) throw new Error("Missing NPC uniform");
    const layers = source.layers.filter(
      ({ slot, profile }) =>
        slot !== "HAND_1" &&
        slot !== "HAND_2" &&
        slot !== "SHEATH" &&
        (slot !== "BACK" || profile === "long-field-scarf"),
    );
    const look = { ...source, layers };
    const fit = fittedModelReferences(look, lookup);
    expect(fit?.size).toBe(layers.length);
    expect(
      fittedModelReferences({ ...look, layers: [...layers].reverse() }, lookup),
    ).toEqual(fit);
    expect(
      fittedModelReferences(
        { ...look, layers: layers.filter(({ slot }) => slot !== "feet") },
        lookup,
      ),
    ).toBeUndefined();
  },
);

it.each([
  ["tunic-26461ceca3", "paired-katana"],
  ["tunic-aad010a02b", "paired-katana"],
  ["tunic-97a397650b", "sword-arming"],
  ["tide-aureole", "tide-trident"],
  ["headwear-71a0d74ebd", "cinder-sabre"],
  ["headwear-1477253d20", "great-katana"],
  ["rounded-hood", "streamered-leaf-spear"],
  ["long-sleeved-field-coat", "archer-quiver"],
  ["icebranch-crown", "archer-quiver"],
  ["ragged-wrap-tunic", "archer-quiver"],
  ["plate", "back-polearm"],
  ["tunic-499b33e637", "back-polearm"],
  ["cinder-mail", "back-polearm"],
  ["single-shoulder-wrap", "back-mounted-staff"],
  ["scaled-serpent-hood", "gem-rim-roundshield"],
  ["mask", "backwear-a82035900a"],
  ["tunic-08a834ade5", "hip-sheathed-knife"],
  ["ceremonial-wrap", "patrol-leaf-spear"],
  ["conical-travel-hat", "patrol-leaf-spear"],
  ["scaled-guard-hood", "riveted-roundshield"],
] as const)(
  "fits the complete %s uniform with %s and preserves its garment cuts",
  async (garment, profile) => {
    const look = worldNpcAppearances.find(({ appearance }) =>
      [garment, profile].every((id) =>
        appearance.layers.some((layer) => layer.profile === id),
      ),
    )?.appearance;
    if (!look) throw new Error("Missing equipped NPC");
    const clothes = look.layers.filter(
      ({ slot, profile }) =>
        slot !== "HAND_1" &&
        slot !== "HAND_2" &&
        slot !== "SHEATH" &&
        (slot !== "BACK" ||
          profile === "long-field-scarf" ||
          profile === "plain-travel-cloak" ||
          profile === "ragged-serpent-cloak"),
    );
    const uniform = fittedModelReferences({ ...look, layers: clothes }, lookup);
    expect(uniform).toBeDefined();
    const fit = fittedModelReferences(look, lookup);
    expect(fit?.size).toBe(new Set(look.layers.map((layer) => layer.profile)).size);
    for (const [id, manifest] of uniform ?? []) expect(fit?.get(id)).toEqual(manifest);
    if (garment === "long-sleeved-field-coat") {
      for (const id of [
        "long-sleeved-field-coat",
        "loose-training-trousers",
        "fingerless-gloves",
      ] as const) {
        expect(fit?.get(id)?.sha256).toBe(fitted[id].withArcherGuards.sha256);
      }
    }
    if (profile === "archer-quiver") {
      const bow = fitted["field-archer-bow"];
      expect(fit?.get("field-archer-bow")).toEqual(
        characterManifestReferenceValidator.parse(
          garment === "icebranch-crown" ? bow.withFrayedMantle : bow.manifest,
        ),
      );
    }
    expect(fit?.get(profile)?.sha256).toBe(fitted[profile].manifest.sha256);
    expect(
      await resolveFittedModelReferences(
        { ...look, layers: [...look.layers].reverse() },
        lookup,
      ),
    ).toEqual(fit);
    expect(
      fittedModelReferences(look, (id) =>
        id === profile ? lookup("body") : lookup(id),
      ),
    ).toBeUndefined();
    const without = (slot: string) =>
      fittedModelReferences(
        { ...look, layers: look.layers.filter((layer) => layer.slot !== slot) },
        lookup,
      );
    expect(without("feet")).toBeUndefined();
    if (look.layers.length > clothes.length + 1) {
      for (const layer of look.layers)
        if (layer.slot && !clothes.includes(layer))
          expect(without(layer.slot)).toBeUndefined();
    }
  },
);

it("keeps the courier uniform fitted only with the matching footwear and trousers", () => {
  const appearance = {
    version: 1 as const,
    body: "male" as const,
    layers: [
      { slot: "body", profile: "body", color: "black" as const },
      { slot: "head", profile: "head-hard", color: "black" as const },
      { slot: "legs", profile: "pants", color: "black" as const },
      { slot: "feet", profile: "sandals", color: "black" as const },
      { slot: "CHEST", profile: "tunic-26461ceca3", color: "black" as const },
      { slot: "LEGS", profile: "trousers-dc67cb83f6", color: "black" as const },
      { slot: "FEET", profile: "shoes-eee79e3fc1", color: "black" as const },
      { slot: "HEAD", profile: "headwear-85d99e4047", color: "black" as const },
      { slot: "NECKLACE", profile: "scarf", color: "black" as const },
      { slot: "HAND", profile: "gloves", color: "black" as const },
      { slot: "BELT", profile: "belt", color: "black" as const },
      { slot: "MASK", profile: "mask", color: "black" as const },
    ],
  };
  const fit = fittedModelReferences(appearance, lookup);
  expect(fit?.size).toBe(appearance.layers.length);
  expect(
    fittedModelReferences(
      { ...appearance, layers: [...appearance.layers].reverse() },
      lookup,
    ),
  ).toEqual(fit);
  expect(
    fittedModelReferences(
      {
        ...appearance,
        layers: appearance.layers.filter((layer) => layer.slot !== "FEET"),
      },
      lookup,
    ),
  ).toBeUndefined();
  const starter = resolveSpriteAppearance({ gender: "Male" });
  const shoes = { slot: "FEET", profile: "shoes-eee79e3fc1", color: "black" as const };
  for (const profile of ["tabi", "shoes-f30e45cd9d"]) {
    const stacked = withSpriteEquipment(starter, [
      shoes,
      { slot: "wardrobe-footwear", profile, color: "black" },
    ]);
    expect(fittedModelReferences(stacked, lookup)).toBeUndefined();
  }
  for (const profile of ["skirt", "legarmour", "loose-training-trousers"]) {
    const dressed = withSpriteEquipment(starter, [
      shoes,
      { slot: "LEGS", profile, color: "black" },
    ]);
    expect(fittedModelReferences(dressed, lookup)).toBeUndefined();
  }
});

it.each(["Male", "Female"])(
  "uses the same fitted layers in the %s playground and inventory",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const select = (slot: string, profile: string) =>
      resolveFittedModelReferences(
        {
          ...starter,
          layers: [...starter.layers, { slot, profile, color: "original" }],
        },
        lookup,
      );
    for (const [draft, inventory, profile] of [
      ["wardrobe-tops", "CHEST", "rugged-flak-jacket"],
      ["wardrobe-outfits", "CHEST", "robe"],
      ["wardrobe-headwear", "HEAD", "wide-hat"],
      ["wardrobe-bottoms-hips", "LEGS", "loose-training-trousers"],
      ["wardrobe-bottoms-legs", "LEGS", "legarmour"],
      ["wardrobe-footwear", "FEET", "tabi"],
      ["wardrobe-footwear", "FEET", "shoes-eee79e3fc1"],
      ["wardrobe-footwear", "FEET", "shoes-731f9d5ace"],
      ["wardrobe-footwear", "FEET", "shoes-f30e45cd9d"],
      ["wardrobe-arms-hands", "HAND_1", "gloves"],
      ["wardrobe-arms-lower", "ITEM_1", "armarmour"],
      ["accessory-2", "WAIST", "sash"],
      ["weapon-right", "ITEM_1", "gem"],
    ] as const) {
      const equipped = await select(inventory, profile);
      expect(equipped?.has(profile)).toBe(true);
      expect(await select(draft, profile)).toEqual(equipped);
    }
    expect(await select("wardrobe-tops", "tabi")).toBeUndefined();
    const layered = await resolveFittedModelReferences(
      {
        ...starter,
        layers: [
          ...starter.layers,
          { slot: "accessory-2", profile: "plate", color: "gray" },
          { slot: "wardrobe-tops", profile: "rugged-flak-jacket", color: "green" },
        ],
      },
      lookup,
    );
    expect(layered?.get("plate")?.sha256).toBe(fitted.plate.overJacket.sha256);
    expect(await select("accessory-33", "sash")).toBeUndefined();
    expect(await select("weapon-right", "sash")).toBeUndefined();
    expect(await select("extra-invalid", "robe")).toBeUndefined();
    expect(
      await resolveFittedModelReferences(
        {
          ...starter,
          layers: [
            ...starter.layers,
            { slot: "wardrobe-tops", profile: "plate", color: "gray" },
            { slot: "CHEST", profile: "rugged-flak-jacket", color: "green" },
          ],
        },
        lookup,
      ),
    ).toBeUndefined();
  },
);

it.each(["Male", "Female"])(
  "matches stacked %s playground pieces to distinct inventory slots without changing the draft",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const stack = (...profiles: string[]) =>
      withSpriteEquipment(
        starter,
        profiles.map((profile, i) => ({
          slot: `extra-abcd1234-00${i}`,
          profile,
          color: "original",
        })),
      );
    for (const pieces of [
      [
        ["gloves", "HAND_1"],
        ["armarmour", "ITEM_1"],
      ],
      [
        ["crown", "KEYSTONE"],
        ["hood", "HEAD"],
      ],
      [
        ["plate", "ITEM_1"],
        ["kitsune-armor", "CHEST"],
      ],
      [
        ["robe", "CHEST"],
        ["skirt", "WAIST"],
        ["tabi", "FEET"],
      ],
    ] as const) {
      const expected = fittedModelReferences(
        withSpriteEquipment(
          starter,
          pieces.map(([profile, slot]) => ({ profile, slot, color: "original" })),
        ),
        lookup,
      );
      expect(expected).toBeDefined();
      for (const order of [pieces, [...pieces].reverse()]) {
        const draft = stack(...order.map(([profile]) => profile));
        const saved = structuredClone(draft);
        expect(await resolveFittedModelReferences(draft, lookup)).toEqual(expected);
        expect(draft).toEqual(saved);
      }
    }
    const mixed = withSpriteEquipment(stack("crown"), [
      { profile: "hood", slot: "wardrobe-headwear", color: "black" },
    ]);
    expect(fittedModelReferences(mixed, lookup)?.has("hood")).toBe(true);
    for (const invalid of [
      stack("sandals", "tabi"),
      stack("hood", "wide-hat"),
      stack("ring", "ring"),
      stack("hair-short"),
      stack("plate", "robe", "kitsune-armor"),
    ])
      expect(fittedModelReferences(invalid, lookup)).toBeUndefined();
  },
);

it.each(["Male", "Female"])(
  "paints published %s skin traits without changing the fitted wardrobe",
  async (gender) => {
    const source = new Map([
      ["scar", "195d276397fc1a86ce888b222522f3654788bdd0cc31a401c73ed10564c11158"],
      ["tattoo", "da15ddbb9cf4a174b2fa94bc981ceef3deb79c16b2fb2657a8f4a8255fae8a29"],
    ]);
    const published = (id: string) => {
      const sha256 = source.get(id);
      return sha256
        ? {
            ...fitted.robe.manifest,
            format: "model" as const,
            category: "equipment" as const,
            sha256,
          }
        : lookup(id);
    };
    const wardrobe = (traits: string[]) =>
      withSpriteEquipment(
        resolveSpriteAppearance({ gender, attributes: ["Bald", ...traits] }),
        [{ slot: "CHEST", profile: "robe", color: "blue" }],
      );
    const expected = fittedModelReferences(wardrobe([]), lookup);
    expect(expected?.has("robe")).toBe(true);
    for (const traits of [["Scar"], ["Tattoo"], ["Scar", "Tattoo"]]) {
      const look = wardrobe(traits);
      expect(fittedModelReferences(look, published)).toEqual(expected);
      expect(await resolveFittedModelReferences(look, published)).toEqual(expected);
      expect(fittedModelReferences(look, lookup)).toBeUndefined();
      for (const trait of traits) {
        const id = trait.toLowerCase();
        expect(
          await resolveFittedModelReferences(look, (k) =>
            k === id ? lookup("shirt") : published(k),
          ),
        ).toBeUndefined();
        const recolored = {
          ...look,
          layers: look.layers.map((l) => (l.slot === id ? { ...l, color: "red" } : l)),
        };
        expect(fittedModelReferences(recolored, published)).toBeUndefined();
      }
    }
  },
);

it.each(["Male", "Female"])(
  "selects the complete %s fitted starter rig and preserves saved choices",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const selected = fittedModelReferences(starter, lookup);
    expect(selected?.size).toBe(starter.layers.length);
    expect(selected?.get("body")).toEqual(
      characterManifestReferenceValidator.parse(fitted.body.manifest),
    );
    expect(selected?.get(gender === "Male" ? "head-hard" : "head-soft")?.category).toBe(
      "head",
    );
    for (const [slot, profile] of [
      ["CHEST", "shirt"],
      ["LEGS", "pants"],
      ["FEET", "sandals"],
    ] as const) {
      const worn = withSpriteEquipment(starter, [{ slot, profile, color: "blue" }]);
      expect(fittedModelReferences(worn, lookup)?.get(profile)?.sha256).toBe(
        fitted[profile].manifest.sha256,
      );
    }
    const equipped = withSpriteEquipment(
      resolveSpriteAppearance({
        gender,
        attributes: ["Ponytail", "Blonde Hair", "Green Eyes", "Dark Skin"],
      }),
      [
        {
          profile: "loose-training-trousers",
          color: "blue",
          slot: "LEGS",
          materialColors: { trim: "red" },
        },
      ],
    );
    const saved = structuredClone(equipped);
    const references = fittedModelReferences(equipped, lookup);
    expect(references?.get("hair-ponytail")).toEqual(
      characterManifestReferenceValidator.parse(fitted["hair-ponytail"].manifest),
    );
    expect(references?.get("loose-training-trousers")).toEqual(
      characterManifestReferenceValidator.parse(
        fitted["loose-training-trousers"].manifest,
      ),
    );
    expect(equipped).toEqual(saved);
  },
);

it.each(["Male", "Female"])(
  "ties the %s ponytail under face accessories and restores it when the cloak is removed",
  (gender) => {
    const starter = resolveSpriteAppearance({
      gender,
      attributes: ["Ponytail", "Blonde Hair"],
    });
    const saved = structuredClone(starter);
    for (const slot of ["CHEST", "ITEM_6"]) {
      const cloak = { slot, profile: "hooded-cloak", color: "blue" };
      const worn = withSpriteEquipment(starter, [cloak]);
      const refs = fittedModelReferences(worn, lookup);
      expect(refs?.get("hair-ponytail")?.sha256).toBe(
        fitted["hair-ponytail"].withFoldedCloak.sha256,
      );
      expect(refs?.get("hooded-cloak")?.sha256).toBe(
        fitted["hooded-cloak"].withLayeredHair.sha256,
      );
      expect(
        fittedModelReferences({ ...worn, layers: [...worn.layers].reverse() }, lookup),
      ).toEqual(refs);
      for (const changed of ["hair-ponytail", "hooded-cloak"]) {
        expect(
          fittedModelReferences(worn, (id) =>
            id === changed ? lookup("shirt") : lookup(id),
          ),
        ).toBeUndefined();
      }
      const covered = withSpriteEquipment(starter, [
        cloak,
        { slot: "HEAD", profile: "hood", color: "blue" },
      ]);
      const hooded = fittedModelReferences(covered, lookup);
      expect(hooded?.get("hair-ponytail")?.sha256).toBe(
        fitted["hair-ponytail"].manifest.sha256,
      );
      expect(hooded?.get("hooded-cloak")?.sha256).toBe(
        fitted["hooded-cloak"].manifest.sha256,
      );
      for (const profile of ["mask", "glasses"] as const) {
        const crowded = withSpriteEquipment(starter, [
          cloak,
          { slot: "HEAD", profile, color: "blue" },
        ]);
        const selected = fittedModelReferences(crowded, lookup);
        expect(selected?.get("hair-ponytail")?.sha256).toBe(
          fitted["hair-ponytail"].withFoldedCloak.sha256,
        );
        expect(selected?.get(profile)?.sha256).toBe(fitted[profile].manifest.sha256);
      }
    }
    expect(fittedModelReferences(starter, lookup)?.get("hair-ponytail")?.sha256).toBe(
      fitted["hair-ponytail"].manifest.sha256,
    );
    expect(starter).toEqual(saved);
  },
);

it.each(["Male", "Female"])(
  "respects garment fits when tucking %s hair",
  async (gender) => {
    const scarf = { slot: "WAIST", profile: "scarf", color: "red" };
    const jacket = { slot: "CHEST", profile: "rugged-flak-jacket", color: "blue" };
    const plate = { slot: "ITEM_1", profile: "plate", color: "black" };
    const cloak = { slot: "CHEST", profile: "hooded-cloak", color: "black" };
    const necklace = { slot: "ITEM_2", profile: "necklace", color: "silver" };
    const mask = { slot: "HEAD", profile: "mask", color: "black" };
    for (const [trait, profile] of [
      ["Ponytail", "hair-ponytail"],
      ["Messy Hair", "hair-messy"],
      ["Parted Hair", "hair-parted"],
      ["Wavy Hair", "hair-wavy"],
      ["Flame Spikes", "hairstyle-8ce97878bc"],
    ] as const) {
      const base = resolveSpriteAppearance({ gender, attributes: [trait, "Red Hair"] });
      const saved = structuredClone(base);
      const cut =
        profile === "hair-ponytail"
          ? fitted[profile].withFoldedCloak
          : fitted[profile].withRaisedCollar;
      for (const [equipment, design, shape] of [
        [[jacket, plate], "plate", fitted.plate.overJacket],
        [[jacket, scarf], "scarf", fitted.scarf.overHighCollar],
        [[necklace, scarf], "scarf", fitted.scarf.manifest],
        [[cloak, necklace, mask], "hooded-cloak", fitted["hooded-cloak"].withLowRim],
      ] as const) {
        const look = withSpriteEquipment(base, [...equipment]);
        const refs = fittedModelReferences(look, lookup);
        expect(refs?.get(profile)?.sha256).toBe(cut.sha256);
        expect(refs?.get(design)?.sha256).toBe(shape.sha256);
        expect(
          await resolveFittedModelReferences(
            withSpriteEquipment(base, [...equipment].reverse()),
            lookup,
          ),
        ).toEqual(refs);
        expect(
          fittedModelReferences(look, (key) =>
            key === design ? undefined : lookup(key),
          ),
        ).toBeUndefined();
      }
      const raised = fittedModelReferences(
        withSpriteEquipment(base, [cloak, plate]),
        lookup,
      );
      expect(raised?.get("hooded-cloak")?.sha256).toBe(
        fitted["hooded-cloak"].aboveShoulders.sha256,
      );
      expect(
        await resolveFittedModelReferences(
          withSpriteEquipment(base, [plate, cloak]),
          lookup,
        ),
      ).toEqual(raised);
      const tail = { slot: "LEGS", profile: "VdFaEliF0d6rz-1orjL6S", color: "black" };
      const draped = fittedModelReferences(
        withSpriteEquipment(base, [cloak, tail]),
        lookup,
      );
      expect(draped?.get("hooded-cloak")?.sha256).toBe(
        fitted["hooded-cloak"].withFoxTail.sha256,
      );
      expect(
        await resolveFittedModelReferences(
          withSpriteEquipment(base, [tail, cloak]),
          lookup,
        ),
      ).toEqual(draped);
      expect(base).toEqual(saved);
    }
  },
);

it.each(["Male", "Female"])(
  "uses fitted layered hair on the %s starter and keeps collar clearance",
  (gender) => {
    for (const [trait, profile] of [
      ["Messy Hair", "hair-messy"],
      ["Wavy Hair", "hair-wavy"],
      ["Parted Hair", "hair-parted"],
      ["Flame Spikes", "hairstyle-8ce97878bc"],
    ] as const) {
      const starter = resolveSpriteAppearance({
        gender,
        attributes: [trait, "Red Hair"],
      });
      const saved = structuredClone(starter);
      for (const gear of [
        [],
        [{ slot: "WAIST", profile: "sash", color: "red" }],
        [{ slot: "FEET", profile: "tabi", color: "blue" }],
        ...["HEAD", "CHEST", "LEGS", "ITEM_1", "ITEM_6"].map((slot) => [
          { slot, profile: "necklace", color: "blue" },
        ]),
      ]) {
        const look = withSpriteEquipment(starter, gear);
        expect(fittedModelReferences(look, lookup)?.get(profile)?.sha256).toBe(
          fitted[profile].manifest.sha256,
        );
        expect(
          fittedModelReferences(look, (id) =>
            id === profile ? lookup("shirt") : lookup(id),
          ),
        ).toBeUndefined();
      }
      for (const [slot, design] of [
        ["CHEST", "robe"],
        ["CHEST", "kitsune-armor"],
        ["CHEST", "plate"],
        ["ITEM_1", "plate"],
        ["CHEST", "rugged-flak-jacket"],
        ["ITEM_6", "beads"],
        ["WAIST", "scarf"],
        ["ITEM_1", "scarf"],
      ] as const) {
        const look = withSpriteEquipment(starter, [
          { slot, profile: design, color: "black" },
        ]);
        const refs = fittedModelReferences(look, lookup);
        expect(refs?.get(design)?.sha256).toBe(
          design === "scarf"
            ? fitted.scarf.withLayeredHair.sha256
            : fitted[design].manifest.sha256,
        );
        expect(refs?.get(profile)?.sha256).toBe(
          fitted[profile].withRaisedCollar.sha256,
        );
        expect(
          fittedModelReferences(look, (id) =>
            id === profile ? lookup("shirt") : lookup(id),
          ),
        ).toBeUndefined();
      }
      for (const slot of ["CHEST", "ITEM_6"]) {
        const cloak = withSpriteEquipment(starter, [
          { slot, profile: "hooded-cloak", color: "blue" },
        ]);
        const refs = fittedModelReferences(cloak, lookup);
        expect(refs?.get("hooded-cloak")?.sha256).toBe(
          fitted["hooded-cloak"].withLayeredHair.sha256,
        );
        expect(refs?.get(profile)?.sha256).toBe(
          fitted[profile].withRaisedCollar.sha256,
        );
        expect(
          fittedModelReferences(cloak, (id) =>
            id === "hooded-cloak" ? lookup("shirt") : lookup(id),
          ),
        ).toBeUndefined();
      }
      for (const [slot, design] of [
        ["HEAD", "mask"],
        ["KEYSTONE", "mask"],
        ["KEYSTONE", "piercing"],
        ["piercing", "piercing"],
        ["HEAD", "glasses"],
      ] as const) {
        const look = withSpriteEquipment(starter, [
          { slot, profile: design, color: "black" },
        ]);
        const refs = fittedModelReferences(look, lookup);
        expect(refs?.get(design)?.sha256).toBe(fitted[design].manifest.sha256);
        expect(refs?.get(profile)?.sha256).toBe(
          fitted[profile].withRaisedCollar.sha256,
        );
      }
      expect(starter).toEqual(saved);
      expect(starter.layers.find((l) => l.slot === "hair")?.color).toBe("red");
    }
  },
);

it.each(["Male", "Female"])(
  "checks every accessory before fitting %s hair above a collar",
  (gender) => {
    const starter = resolveSpriteAppearance({
      gender,
      attributes: ["Messy Hair", "Red Hair"],
    });
    const robe = { slot: "CHEST", profile: "robe", color: "blue" };
    const mask = { slot: "HEAD", profile: "mask", color: "black" };
    const ear = { slot: "KEYSTONE", profile: "piercing", color: "blue" };
    const scarf = { slot: "WAIST", profile: "scarf", color: "blue" };
    for (const extra of [mask, ear]) {
      for (const layers of [
        [extra, scarf],
        [scarf, extra],
      ]) {
        const look = withSpriteEquipment(starter, layers);
        const selected = fittedModelReferences(look, lookup);
        expect(selected?.get("scarf")?.sha256).toBe(
          fitted.scarf.withFaceAccessory.sha256,
        );
        expect(selected?.get(extra.profile)?.sha256).toBe(
          extra.profile === "mask"
            ? fitted.mask.manifest.sha256
            : fitted.piercing.manifest.sha256,
        );
        expect(
          fittedModelReferences(look, (id) =>
            id === "scarf" ? lookup("shirt") : lookup(id),
          ),
        ).toBeUndefined();
      }
    }
    const dressed = withSpriteEquipment(starter, [robe, mask, ear]);
    const refs = fittedModelReferences(dressed, lookup);
    expect(refs?.get("hair-messy")?.sha256).toBe(
      fitted["hair-messy"].withRaisedCollar.sha256,
    );
    expect(refs?.get("mask")?.sha256).toBe(fitted.mask.manifest.sha256);
    expect(refs?.get("piercing")?.sha256).toBe(fitted.piercing.manifest.sha256);
    const glasses = { slot: "HEAD", profile: "glasses", color: "black" };
    for (const gear of [
      [robe, glasses],
      [glasses, robe],
    ]) {
      const refs = fittedModelReferences(withSpriteEquipment(starter, gear), lookup);
      expect(refs?.get("hair-messy")?.sha256).toBe(
        fitted["hair-messy"].withRaisedCollar.sha256,
      );
      expect(refs?.get("glasses")?.sha256).toBe(fitted.glasses.manifest.sha256);
    }
    const hood = { slot: "HEAD", profile: "hood", color: "black" };
    const covered = withSpriteEquipment(starter, [robe, hood]);
    expect(fittedModelReferences(covered, lookup)?.get("hair-messy")?.sha256).toBe(
      fitted["hair-messy"].manifest.sha256,
    );
  },
);

it.each(["Male", "Female"])(
  "keeps the saved %s hair palette under fitted headwear without relaxing outfit checks",
  (gender) => {
    for (const [trait, profile] of [
      ["Messy Hair", "hair-messy"],
      ["Wavy Hair", "hair-wavy"],
      ["Parted Hair", "hair-parted"],
      ["Flame Spikes", "hairstyle-8ce97878bc"],
      ["Bob Hair", "hair-bob"],
      ["Flowing Hair", "hair-flowing"],
      ["Windswept Hair", "hair-windswept"],
      ["Waist Length Hair", "hairstyle-0f0698794a"],
    ] as const) {
      const starter = resolveSpriteAppearance({
        gender,
        attributes: [trait, "Blue Hair"],
      });
      const saved = structuredClone(starter);
      for (const design of [
        "hood",
        "hood-horned",
        "wide-hat",
        "helmet-horned",
        "ce0mFLGVHWramfRoOzc-g",
        "H910LySdhM5FzVjAiMOo-",
      ] as const) {
        const look = withSpriteEquipment(starter, [
          { slot: "HEAD", profile: design, color: "black" },
        ]);
        const refs = fittedModelReferences(look, lookup);
        expect(refs?.get(profile)?.sha256).toBe(fitted[profile].manifest.sha256);
        expect(refs?.get(design)?.sha256).toBe(fitted[design].manifest.sha256);
        expect(
          fittedModelReferences(look, (id) =>
            id === profile ? lookup("shirt") : lookup(id),
          ),
        ).toBeUndefined();
        const crowned = withSpriteEquipment(look, [
          { slot: "KEYSTONE", profile: "crown", color: "gold" },
        ]);
        const crownedRefs = fittedModelReferences(crowned, lookup);
        expect(crownedRefs?.get(profile)?.sha256).toBe(fitted[profile].manifest.sha256);
        const shape =
          design === "wide-hat"
            ? fitted.crown.withWideHat
            : design === "helmet-horned"
              ? fitted.crown.withHelmet
              : design === "hood" || design === "hood-horned"
                ? fitted.crown.withHood
                : fitted.crown.withFoxEars;
        expect(crownedRefs?.get("crown")?.sha256).toBe(shape.sha256);
        expect(
          fittedModelReferences(crowned, (id) =>
            id === profile ? lookup("shirt") : lookup(id),
          ),
        ).toBeUndefined();
        const bare = fittedModelReferences(
          { ...crowned, layers: crowned.layers.filter((l) => l.slot !== "hair") },
          lookup,
        );
        const head = gender === "Male" ? "head-hard" : "head-soft";
        expect(bare?.get(head)?.sha256).toBe(fitted[head].withoutHair.sha256);
        expect(bare?.get("crown")?.sha256).toBe(shape.sha256);
        expect(bare?.has(profile)).toBe(false);
      }
      expect(starter).toEqual(saved);
    }
  },
);

it.each(["Male", "Female"])(
  "keeps the %s bob above raised necklines and flowing hair clear of mask straps",
  (gender) => {
    const bob = resolveSpriteAppearance({ gender, attributes: ["Bob Hair"] });
    for (const profile of ["plate", "kitsune-armor"]) {
      const outfit = withSpriteEquipment(bob, [
        { slot: "CHEST", profile, color: "black" },
        { slot: "HEAD", profile: "glasses", color: "black" },
      ]);
      expect(fittedModelReferences(outfit, lookup)?.get("hair-bob")?.sha256).toBe(
        fitted["hair-bob"].withStarterShirt.sha256,
      );
    }
    const flowing = resolveSpriteAppearance({ gender, attributes: ["Flowing Hair"] });
    const mask = { slot: "KEYSTONE", profile: "mask", color: "black" };
    const covered = withSpriteEquipment(flowing, [
      mask,
      { slot: "HEAD", profile: "crown", color: "gold" },
    ]);
    expect(fittedModelReferences(covered, lookup)?.has("hair-flowing")).toBe(true);
    const jacket = withSpriteEquipment(flowing, [
      mask,
      { slot: "CHEST", profile: "rugged-flak-jacket", color: "blue" },
    ]);
    const refs = fittedModelReferences(jacket, lookup);
    expect(refs?.has("hair-flowing")).toBe(true);
    expect(refs?.has("rugged-flak-jacket")).toBe(true);
    expect(refs?.has("mask")).toBe(true);
  },
);

it.each(["Male", "Female"])(
  "restores the %s open-collar hairstyle after removing a hood",
  (gender) => {
    for (const [trait, profile] of [
      ["Bob Hair", "hair-bob"],
      ["Flowing Hair", "hair-flowing"],
      ["Windswept Hair", "hair-windswept"],
      ["Waist Length Hair", "hairstyle-0f0698794a"],
    ] as const) {
      const starter = resolveSpriteAppearance({
        gender,
        attributes: [trait, "Blue Hair"],
      });
      const hood = { slot: "HEAD", profile: "hood", color: "black" };
      const covered = withSpriteEquipment(starter, [hood]);
      expect(fittedModelReferences(covered, lookup)?.get(profile)?.sha256).toBe(
        fitted[profile].manifest.sha256,
      );
      const bare = {
        ...covered,
        layers: covered.layers.filter((l) => l.slot !== "HEAD"),
      };
      expect(bare).toEqual(starter);
      expect(fittedModelReferences(bare, lookup)?.get(profile)?.sha256).toBe(
        fitted[profile].withStarterShirt.sha256,
      );
      expect(
        fittedModelReferences(bare, (id) =>
          id === profile ? lookup("shirt") : lookup(id),
        ),
      ).toBeUndefined();
      for (const layer of [
        { slot: "CHEST", profile: "robe", color: "blue" },
        { slot: "ITEM_1", profile: "scarf", color: "red" },
        { slot: "LEGS", profile: "yT1hFiwBqw7ZTu3eQOW9P", color: "black" },
      ]) {
        const selected = fittedModelReferences(
          withSpriteEquipment(bare, [layer]),
          lookup,
        );
        expect(selected?.get(profile)?.sha256).toBe(
          fitted[profile].withStarterShirt.sha256,
        );
      }
    }
  },
);

it.each(["Male", "Female"])("checks %s loose ends in both equip orders", (gender) => {
  for (const [cut, slot, profile] of [
    ["Bob Hair", "CHEST", "plate"],
    ["Bob Hair", "CHEST", "kitsune-armor"],
    ["Flowing Hair", "HEAD", "mask"],
    ["Flowing Hair", "CHEST", "rugged-flak-jacket"],
    ["Waist Length Hair", "HEAD", "glasses"],
    ["Flowing Hair", "LEGS", "AOIDPvY_Ko3lPbdUxofKL"],
    ["Flowing Hair", "LEGS", "VdFaEliF0d6rz-1orjL6S"],
  ] as const) {
    const look = resolveSpriteAppearance({ gender, attributes: [cut] });
    const item = { slot, profile, color: "black" };
    const ring = { slot: "ITEM_1", profile: "ring", color: "black" };
    for (const layers of [
      [ring, item],
      [item, ring],
    ]) {
      const covered = withSpriteEquipment(look, layers);
      const selected = fittedModelReferences(covered, lookup);
      expect(selected?.has(profile)).toBe(true);
      const short = withSpriteEquipment(
        resolveSpriteAppearance({ gender, attributes: ["Short Hair"] }),
        layers,
      );
      expect(fittedModelReferences(short, lookup)?.has(profile)).toBe(true);
    }
  }
});

it("retains the original outfit when a design changes or a required piece is absent", () => {
  const starter = resolveSpriteAppearance({ gender: "Female" });
  for (const layer of starter.layers) {
    expect(
      fittedModelReferences(starter, (id) =>
        id === layer.profile ? undefined : lookup(id),
      ),
    ).toBeUndefined();
    expect(
      fittedModelReferences(starter, (id) =>
        id === layer.profile
          ? {
              ...characterManifestReferenceValidator.parse(fitted.body.manifest),
              sha256: "f".repeat(64),
              category: "body",
            }
          : lookup(id),
      ),
    ).toBeUndefined();
    if (layer.slot === "hair") continue;
    expect(
      fittedModelReferences(
        { ...starter, layers: starter.layers.filter((l) => l !== layer) },
        lookup,
      ),
    ).toBeUndefined();
  }
  for (const extra of [
    { slot: "CHEST", profile: "headband" },
    { slot: "HAND_1", profile: "pants" },
    { slot: "legs", profile: "pants" },
    { slot: "LEGS", profile: "loose-training-trousers", mirror: true },
  ]) {
    expect(
      fittedModelReferences(
        { ...starter, layers: [...starter.layers, { ...extra, color: "red" }] },
        lookup,
      ),
    ).toBeUndefined();
  }
});

it.each(["Male", "Female"])(
  "keeps the %s rig when the same accessory design is worn in different inventory slots",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const wear = (slot: string, profile: string) => ({ slot, profile, color: "blue" });
    for (const slot of ["HEAD", "CHEST", "LEGS", "ITEM_1", "ITEM_6"]) {
      const dressed = withSpriteEquipment(starter, [wear(slot, "necklace")]);
      expect(fittedModelReferences(dressed, lookup)?.get("necklace")?.sha256).toBe(
        fitted.necklace.manifest.sha256,
      );
    }
    const layers = [
      wear("glasses", "glasses"),
      wear("piercing", "piercing"),
      wear("KEYSTONE", "mask"),
      wear("ITEM_2", "ring"),
      wear("WAIST", "sash"),
      wear("CHEST", "necklace"),
    ];
    const covered = withSpriteEquipment(starter, layers);
    expect(fittedModelReferences(covered, lookup)?.size).toBe(covered.layers.length);
    for (const conflict of [
      wear("ITEM_1", "beads"),
      wear("ITEM_3", "ring"),
      wear("HEAD", "glasses"),
      wear("ITEM_7", "necklace"),
    ]) {
      expect(
        fittedModelReferences(withSpriteEquipment(covered, [conflict]), lookup),
      ).toBeUndefined();
    }
  },
);

it("fits the complete arena plate set from both portrait sizes", () => {
  for (const avatar of [
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-8Zb-tCyDv56qXWMtYR52O-main-863a4993bae9.webp",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-8Zb-tCyDv56qXWMtYR52O-thumbnail-18c2350f16a0.png",
  ]) {
    const look = resolveWorldActorAppearance({ isAi: true, avatar });
    if (!look) throw Error("Missing arena appearance");
    expect(fittedModelReferences(look, lookup)?.size).toBe(9);
    expect(
      fittedModelReferences(look, (id) => (id === "boots" ? null : lookup(id))),
    ).toBeUndefined();
    expect(
      fittedModelReferences(
        { ...look, layers: look.layers.filter((layer) => layer.slot !== "feet") },
        lookup,
      ),
    ).toBeUndefined();
    expect(fittedModelReferences({ ...look, body: "female" }, lookup)).toBeUndefined();
  }
});

it.each(["Male", "Female"])(
  "fits %s waist and arm pieces over one matching layer",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    for (const [slot, inner, outer, profile, variant] of [
      ["CHEST", "plate", "WAIST", "sash", fitted.sash.overArmor],
      ["CHEST", "robe", "WAIST", "sash", fitted.sash.overArmor],
      ["CHEST", "kitsune-armor", "WAIST", "sash", fitted.sash.overArmor],
      ["CHEST", "rugged-flak-jacket", "WAIST", "sash", fitted.sash.underPockets],
      ["LEGS", "skirt", "WAIST", "sash", fitted.sash.overSkirt],
      ["CHEST", "plate", "ITEM_1", "armarmour", fitted.armarmour.overSleeves],
      ["CHEST", "robe", "ITEM_1", "armarmour", fitted.armarmour.overRobe],
      [
        "CHEST",
        "rugged-flak-jacket",
        "ITEM_1",
        "armarmour",
        fitted.armarmour.overSleeves,
      ],
      ["CHEST", "plate", "KEYSTONE", "bracelet", fitted.bracelet.overPlate],
      ["CHEST", "rugged-flak-jacket", "KEYSTONE", "bracelet", fitted.bracelet.overCuff],
      ["ITEM_1", "armarmour", "KEYSTONE", "bracelet", fitted.bracelet.overCuff],
      ["ITEM_1", "gloves", "KEYSTONE", "ring", fitted.ring.overGlove],
    ] as const) {
      const below = { slot, profile: inner, color: "gray" };
      const above = { slot: outer, profile, color: "red" };
      for (const layers of [
        [below, above],
        [above, below],
      ]) {
        const look = withSpriteEquipment(starter, layers);
        const refs = fittedModelReferences(look, lookup);
        expect(refs?.get(profile)?.sha256).toBe(variant.sha256);
        expect(await resolveFittedModelReferences(look, lookup)).toEqual(refs);
        expect(
          fittedModelReferences(look, (key) =>
            key === inner ? lookup("shirt") : lookup(key),
          ),
        ).toBeUndefined();
        const beaded = fittedModelReferences(
          withSpriteEquipment(starter, [
            ...layers,
            { slot: "ITEM_2", profile: "beads", color: "red" },
          ]),
          lookup,
        );
        expect(beaded?.get(profile)?.sha256).toBe(variant.sha256);
      }
    }
  },
);
it.each(["Male", "Female"])(
  "selects compatible %s guards and rejects competing layers",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const wear = (slot: string, profile: string) => ({ slot, profile, color: "white" });
    const gear = [
      wear("FEET", "footarmour"),
      wear("HAND_1", "gloves"),
      wear("LEGS", "legarmour"),
      wear("ITEM_1", "armarmour"),
      wear("WAIST", "scarf"),
    ];
    const worn = withSpriteEquipment(starter, gear);
    expect(fittedModelReferences(worn, lookup)?.size).toBe(worn.layers.length);
    for (const conflict of [
      wear("HEAD", "necklace"),
      wear("ITEM_2", "beads"),
      wear("KEYSTONE", "ring"),
      wear("KEYSTONE", "bracelet"),
      wear("ITEM_3", "gloves"),
    ]) {
      expect(
        fittedModelReferences(withSpriteEquipment(worn, [conflict]), lookup),
      ).toBeUndefined();
    }
    for (const layer of [
      wear("FEET", "tabi"),
      wear("ITEM_1", "scarf"),
      wear("ITEM_1", "gem"),
      wear("ITEM_1", "gloves"),
    ]) {
      expect(
        fittedModelReferences(withSpriteEquipment(starter, [layer]), lookup)?.has(
          layer.profile,
        ),
      ).toBe(true);
    }
  },
);

it.each([
  "76agufMNnRmDMqFvfCNhC",
  "qbpVUXSCQ43qrxTBVCGhk",
  "VidPR8ZOB0NFHfVkAqNKn",
  "y5NvXwqU9D7_28loEi9Cf",
])("matches the complete wind outfit for quest actor %s", (id) => {
  const avatar = `https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-${id}-main-f66abae157c0.webp`;
  const look = resolveWorldActorAppearance({ isAi: true, avatar });
  if (!look) throw Error("Missing quest outfit");
  const selected = fittedModelReferences(look, lookup);
  expect(selected?.get("wind-robe")?.sha256).toBe(fitted["wind-robe"].manifest.sha256);
  expect(selected?.size).toBe(look.layers.length);
  for (const slot of ["HEAD", "BACK", "CHEST"]) {
    expect(
      fittedModelReferences(
        { ...look, layers: look.layers.filter((layer) => layer.slot !== slot) },
        lookup,
      ),
    ).toBeUndefined();
  }
  expect(
    fittedModelReferences(
      {
        ...look,
        layers: look.layers.map((layer) =>
          layer.slot === "HEAD" ? { ...layer, profile: "crown" } : layer,
        ),
      },
      lookup,
    ),
  ).toBeUndefined();
});

it("keeps the exam outfit fitted across the quest portrait and thumbnail", () => {
  const look = resolveWorldActorAppearance({
    isAi: true,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-main-fcbea1b32546.webp",
  });
  if (!look) throw Error("Missing exam outfit");
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-thumbnail-b6b3f4d1f36b.png",
    }),
  ).toEqual(look);
  const refs = fittedModelReferences(look, lookup);
  expect(refs?.size).toBe(look.layers.length);
  expect(refs?.get("tunic-aad010a02b")?.sha256).toBe(
    fitted["tunic-aad010a02b"].manifest.sha256,
  );
  expect(
    look.layers.find((layer) => layer.slot === "HEAD")?.materialColors?.secondary,
  ).toBe("silver");
  for (const layer of look.layers) {
    expect(
      fittedModelReferences(
        { ...look, layers: look.layers.filter((other) => other !== layer) },
        lookup,
      ),
    ).toBeUndefined();
  }
  expect(
    fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
  ).toEqual(refs);
});

it("keeps the complete Sealwright coat and guards together across portrait sizes", () => {
  const look = resolveWorldActorAppearance({
    isAi: true,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-main-5cda5e3df1ac.webp",
  });
  if (!look) throw Error("Missing Sealwright");
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-thumbnail-d8585a1cbbce.png",
    }),
  ).toEqual(look);
  const refs = fittedModelReferences(look, lookup);
  expect(refs?.size).toBe(14);
  expect(refs?.get("tidebound-travel-coat")?.sha256).toBe(
    fitted["tidebound-travel-coat"].manifest.sha256,
  );
  expect(
    fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
  ).toEqual(refs);
  for (const layer of look.layers) {
    expect(
      fittedModelReferences(
        { ...look, layers: look.layers.filter((other) => other !== layer) },
        lookup,
      ),
    ).toBeUndefined();
  }
  expect(
    fittedModelReferences(look, (id) => (id === "hood" ? undefined : lookup(id))),
  ).toBeUndefined();
});
it.each(["Male", "Female"])(
  "keeps the %s hood drape when a mask is added in either order",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    for (const hood of ["hood", "hood-horned"]) {
      for (const jewel of ["beads", "necklace"] as const) {
        const layers = [
          { slot: "HEAD", profile: hood, color: "black" },
          { slot: "ITEM_1", profile: jewel, color: "red" },
          { slot: "KEYSTONE", profile: "mask", color: "brown" },
        ];
        for (const order of [layers, [...layers].reverse()]) {
          const look = withSpriteEquipment(starter, order);
          const refs = fittedModelReferences(look, lookup);
          expect(refs?.get(jewel)?.sha256).toBe(fitted[jewel].belowCollar.sha256);
          expect(refs?.get("mask")?.sha256).toBe(fitted.mask.manifest.sha256);
          expect(await resolveFittedModelReferences(look, lookup)).toEqual(refs);
        }
      }
    }
  },
);

it.each(["Male", "Female"])(
  "preserves the %s plate and robe fits under accessories",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const plate = { slot: "CHEST", profile: "plate", color: "gray" };
    const gem = { slot: "ITEM_1", profile: "gem", color: "red" };
    const scarf = { slot: "ITEM_2", profile: "scarf", color: "blue" };
    const sash = { slot: "WAIST", profile: "sash", color: "red" };
    for (const [layer, cut] of [
      [scarf, fitted.scarf.overHighCollar],
      [sash, fitted.sash.overArmor],
    ] as const) {
      for (const layers of [
        [plate, layer, gem],
        [gem, layer, plate],
      ]) {
        const refs = fittedModelReferences(
          withSpriteEquipment(starter, layers),
          lookup,
        );
        expect(refs?.get(layer.profile)?.sha256).toBe(cut.sha256);
        expect(refs?.get("gem")?.sha256).toBe(fitted.gem.manifest.sha256);
      }
    }
    const robe = { slot: "CHEST", profile: "robe", color: "gray" };
    const helm = { slot: "HEAD", profile: "helmet-horned", color: "gray" };
    const wrapped = fittedModelReferences(
      withSpriteEquipment(starter, [robe, helm, scarf]),
      lookup,
    );
    expect(wrapped?.get("helmet-horned")?.sha256).toBe(
      fitted["helmet-horned"].aboveCollar.sha256,
    );
    expect(wrapped?.get("scarf")?.sha256).toBe(fitted.scarf.manifest.sha256);
  },
);

it.each(["Male", "Female"])(
  "pins %s earrings to headwear above a collar in either order",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const drops = { slot: "KEYSTONE", profile: "piercing", color: "red" };
    for (const profile of ["hood", "hood-horned", "helmet-horned"]) {
      const headwear = { slot: "HEAD", profile, color: "gray" };
      const helmet = profile === "helmet-horned";
      const earrings = fitted.piercing;
      const pair = fittedModelReferences(
        withSpriteEquipment(starter, [headwear, drops]),
        lookup,
      );
      expect(pair?.get("piercing")?.sha256).toBe(
        (helmet ? earrings.withHelmet : earrings.withHood).sha256,
      );
      for (const top of [
        "plate",
        "kitsune-armor",
        "rugged-flak-jacket",
        "robe",
        "scarf",
      ]) {
        const collar = {
          slot: top === "scarf" ? "ITEM_1" : "CHEST",
          profile: top,
          color: "blue",
        };
        const layers = [headwear, collar, drops];
        for (const order of [layers, [drops, collar, headwear]]) {
          const refs = fittedModelReferences(
            withSpriteEquipment(starter, order),
            lookup,
          );
          expect(refs?.get("piercing")?.sha256).toBe(
            (helmet ? earrings.onHelmet : earrings.onHood).sha256,
          );
          if (top === "scarf")
            expect(refs?.get("scarf")?.sha256).toBe(
              (helmet ? fitted.scarf.withHeadwear : fitted.scarf.aroundHood).sha256,
            );
        }
      }
    }
  },
);

it.each(["Male", "Female"])(
  "keeps the %s cloak opening and collar fit independent",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const cloak = { slot: "CHEST", profile: "hooded-cloak", color: "black" };
    const tail = { slot: "LEGS", profile: "yT1hFiwBqw7ZTu3eQOW9P", color: "white" };
    for (const [slot, profile] of [
      ["HEAD", "helmet-horned"],
      ["HEAD", "hood"],
      ["HEAD", "hood-horned"],
      ["HEAD", "mask"],
      ["HEAD", "wide-hat"],
      ["ITEM_1", "scarf"],
      ["ITEM_1", "beads"],
      ["KEYSTONE", "piercing"],
    ] as const) {
      const accessory = { slot, profile, color: "red" };
      const pair = fittedModelReferences(
        withSpriteEquipment(starter, [cloak, accessory]),
        lookup,
      );
      expect(pair?.has(profile)).toBe(true);
      for (const layers of [
        [tail, cloak, accessory],
        [accessory, cloak, tail],
      ]) {
        const refs = fittedModelReferences(
          withSpriteEquipment(starter, layers),
          lookup,
        );
        expect(refs?.get("hooded-cloak")?.sha256).toBe(
          fitted["hooded-cloak"].withFoxTail.sha256,
        );
        expect(refs?.get(profile)).toEqual(pair?.get(profile));
      }
    }
    const skirt = { slot: "WAIST", profile: "skirt", color: "red" };
    expect(
      fittedModelReferences(
        withSpriteEquipment(starter, [cloak, tail, skirt]),
        lookup,
      )?.get("hooded-cloak")?.sha256,
    ).toBe(fitted["hooded-cloak"].splitMantle.sha256);
  },
);

it.each(["Male", "Female"])(
  "fits the %s cloak to the tail or ears while retaining the sash",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const layers = [
      { slot: "CHEST", profile: "hooded-cloak", color: "black" },
      { slot: "WAIST", profile: "sash", color: "red" },
    ];
    const tail = { slot: "LEGS", profile: "VdFaEliF0d6rz-1orjL6S", color: "black" };
    const hair = { slot: "HEAD", profile: "ce0mFLGVHWramfRoOzc-g", color: "black" };
    const refs = fittedModelReferences(
      withSpriteEquipment(starter, [...layers, tail]),
      lookup,
    );
    expect(refs?.get("hooded-cloak")?.sha256).toBe(
      fitted["hooded-cloak"].withFoxTail.sha256,
    );
    const folded = fittedModelReferences(
      withSpriteEquipment(starter, [...layers, hair]),
      lookup,
    );
    expect(folded?.get("hooded-cloak")?.sha256).toBe(
      fitted["hooded-cloak"].withLayeredHair.sha256,
    );
    expect(folded?.get("sash")).toEqual(refs?.get("sash"));
  },
);

it.each(["Male", "Female"])(
  "drapes %s jewelry over the outer collar under either hood",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    for (const profile of ["necklace", "beads"] as const) {
      const jewel = { slot: "ITEM_1", profile, color: "red" };
      for (const [top, variant] of [
        ["plate", "overPlate"],
        ["kitsune-armor", "overKitsuneArmor"],
        ["rugged-flak-jacket", "overFlakJacket"],
        ["hooded-cloak", "overCloak"],
      ] as const) {
        const garment = { slot: "CHEST", profile: top, color: "black" };
        for (const hat of ["hood", "hood-horned"]) {
          const hood = { slot: "HEAD", profile: hat, color: "blue" };
          const look = withSpriteEquipment(starter, [jewel, hood, garment]);
          const refs = fittedModelReferences(look, lookup);
          expect(refs?.get(profile)?.sha256).toBe(fitted[profile][variant].sha256);
          expect(
            await resolveFittedModelReferences(
              withSpriteEquipment(starter, [garment, hood, jewel]),
              lookup,
            ),
          ).toEqual(refs);
          expect(
            fittedModelReferences(look, (id) => (id === hat ? undefined : lookup(id))),
          ).toBeUndefined();
        }
      }
    }
    const layered = withSpriteEquipment(starter, [
      { slot: "CHEST", profile: "rugged-flak-jacket", color: "black" },
      { slot: "ITEM_1", profile: "plate", color: "gray" },
      { slot: "ITEM_2", profile: "beads", color: "red" },
    ]);
    const refs = fittedModelReferences(layered, lookup);
    expect(refs?.get("plate")?.sha256).toBe(fitted.plate.overJacket.sha256);
    expect(refs?.get("beads")?.sha256).toBe(fitted.beads.overFlakJacket.sha256);
  },
);

it.each(["Male", "Female"])(
  "pins the %s pendant to the outer chest layer in either equip order",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const necklace = { slot: "ITEM_2", profile: "necklace", color: "gold" };
    for (const [top, extra, key] of [
      ["plate", "hooded-cloak", "pinnedToPlate"],
      ["rugged-flak-jacket", "plate", "pinnedToPlatedJacket"],
      ["robe", "plate", "pinnedToPlatedRobe"],
      ["robe", "hooded-cloak", "pinnedToCloak"],
      ["kitsune-armor", "hooded-cloak", "pinnedToKitsune"],
      ["rugged-flak-jacket", "hooded-cloak", "pinnedToJacket"],
    ] as const) {
      const chest = { slot: "CHEST", profile: top, color: "gray" };
      const layers = [
        chest,
        { slot: "ITEM_1", profile: extra, color: "red" },
        necklace,
      ];
      const refs = fittedModelReferences(withSpriteEquipment(starter, layers), lookup);
      expect(refs?.get("necklace")?.sha256).toBe(fitted.necklace[key].sha256);
      if (extra === "hooded-cloak")
        expect(refs?.get(extra)?.sha256).toBe(
          fitted["hooded-cloak"].aboveShoulders.sha256,
        );
      expect(
        await resolveFittedModelReferences(
          withSpriteEquipment(starter, [...layers].reverse()),
          lookup,
        ),
      ).toEqual(refs);
      expect(
        fittedModelReferences(
          withSpriteEquipment(starter, [chest, necklace]),
          lookup,
        )?.get("necklace")?.sha256,
      ).not.toBe(fitted.necklace[key].sha256);
    }
  },
);

it.each(["Male", "Female"] as const)(
  "tucks the %s scarf below a masked helmet in either accessory slot",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const helmet = { slot: "HEAD", profile: "helmet-horned", color: "gold" };
    const mask = { slot: "KEYSTONE", profile: "mask", color: "brown" };
    for (const slot of ["ITEM_1", "WAIST"]) {
      const scarf = { slot, profile: "scarf", color: "black" };
      for (const layers of [
        [helmet, mask, scarf],
        [scarf, helmet, mask],
        [mask, scarf, helmet],
      ]) {
        const fit = fittedModelReferences(withSpriteEquipment(starter, layers), lookup);
        expect(fit?.get("scarf")?.sha256).toBe(fitted.scarf.withHeadwear.sha256);
        expect(fit?.get("helmet-horned")?.sha256).toBe(
          fitted["helmet-horned"].aboveCollar.sha256,
        );
      }
    }
  },
);

it.each(["Male", "Female"] as const)(
  "tucks the %s bead ends under the collar for moving headwear",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const beads = { slot: "ITEM_1", profile: "beads", color: "red" };
    for (const [profile, shape, counts] of [
      ["plate", fitted.beads.overPlate, [2, 3, 4]],
      ["kitsune-armor", fitted.beads.overKitsuneArmor, [2, 3, 4]],
      ["hooded-cloak", fitted.beads.overCloak, [2, 2, 3]],
      ["rugged-flak-jacket", fitted.beads.overFlakJacket, [1, 1, 3]],
    ] as const) {
      const top = { slot: "CHEST", profile, color: "gray" };
      expect(coveredBeadEnds([top, beads])).toBeUndefined();
      for (const [i, id] of ["mask", "wide-hat", "ce0mFLGVHWramfRoOzc-g"].entries()) {
        const hat = { slot: "HEAD", profile: id, color: "gray" };
        for (const layers of [
          [hat, beads, top],
          [top, beads, hat],
        ]) {
          const look = withSpriteEquipment(starter, layers);
          expect(fittedModelReferences(look, lookup)?.get("beads")?.sha256).toBe(
            shape.sha256,
          );
          expect(coveredBeadEnds(look.layers)).toBe(counts[i]);
        }
      }
    }
  },
);

it.each(["plate", "kitsune-armor"])(
  "clears both the mask and wide hat over %s beads in either order",
  async (profile) => {
    const starter = resolveSpriteAppearance({});
    const top = { slot: "CHEST", profile, color: "gray" };
    const beads = { slot: "ITEM_1", profile: "beads", color: "gray" };
    const mask = { slot: "KEYSTONE", profile: "mask", color: "gray" };
    const hat = { slot: "HEAD", profile: "wide-hat", color: "gray" };
    for (const layers of [
      [top, beads, mask, hat],
      [top, beads, hat, mask],
    ]) {
      const look = withSpriteEquipment(starter, layers);
      const worn = await resolveWornOutfit(look, lookup);
      expect(worn?.appearance).toEqual(look);
      expect(coveredBeadEnds(look.layers)).toBe(3);
    }
  },
);

it.each(["Male", "Female"])(
  "drapes the %s beads over one garment in either order",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const beads = { slot: "ITEM_1", profile: "beads", color: "red" };
    for (const [slot, profile, variant, pendant] of [
      ["CHEST", "plate", fitted.beads.overPlate, fitted.necklace.onPlateBeads],
      [
        "CHEST",
        "kitsune-armor",
        fitted.beads.overKitsuneArmor,
        fitted.necklace.onKitsuneBeads,
      ],
      [
        "CHEST",
        "rugged-flak-jacket",
        fitted.beads.overFlakJacket,
        fitted.necklace.onJacketBeads,
      ],
      ["CHEST", "hooded-cloak", fitted.beads.overCloak, fitted.necklace.onCloakBeads],
      ["HEAD", "hood", fitted.beads.belowCollar, fitted.necklace.onLowerBeads],
      ["HEAD", "hood-horned", fitted.beads.belowCollar, fitted.necklace.onLowerBeads],
      ["HEAD", "helmet-horned", fitted.beads.belowCollar, fitted.necklace.onLowerBeads],
      ["WAIST", "scarf", fitted.beads.belowCollar, fitted.necklace.belowCollar],
    ] as const) {
      const garment = { slot, profile, color: "gray" };
      for (const layers of [
        [garment, beads],
        [beads, garment],
      ]) {
        const look = withSpriteEquipment(starter, layers);
        const refs = fittedModelReferences(look, lookup);
        expect(refs?.get("beads")?.sha256).toBe(variant.sha256);
        expect(await resolveFittedModelReferences(look, lookup)).toEqual(refs);
        expect(
          fittedModelReferences(look, (id) =>
            id === "beads" ? lookup("shirt") : lookup(id),
          ),
        ).toBeUndefined();
        const necklace = { slot: "ITEM_2", profile: "necklace", color: "yellow" };
        const stack = withSpriteEquipment(starter, [...layers, necklace]);
        const layered = fittedModelReferences(stack, lookup);
        expect(layered?.get("beads")?.sha256).toBe(variant.sha256);
        expect(layered?.get("necklace")?.sha256).toBe(pendant.sha256);
        expect(
          await resolveFittedModelReferences(
            withSpriteEquipment(starter, [necklace, ...layers]),
            lookup,
          ),
        ).toEqual(layered);
        expect(
          fittedModelReferences(stack, (id) =>
            id === "beads" ? undefined : lookup(id),
          ),
        ).toBeUndefined();
      }
    }
  },
);

it.each(["Male", "Female"])(
  "lowers the %s cloak rim for a pendant and face accessory in either order",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const cloak = { slot: "CHEST", profile: "hooded-cloak", color: "black" };
    const jewel = { slot: "ITEM_1", profile: "necklace", color: "blue" };
    for (const face of [
      { slot: "HEAD", profile: "mask", color: "white" },
      { slot: "KEYSTONE", profile: "piercing", color: "blue" },
    ]) {
      const look = withSpriteEquipment(starter, [cloak, jewel, face]);
      const refs = fittedModelReferences(look, lookup);
      expect(refs?.get(cloak.profile)?.sha256).toBe(
        fitted["hooded-cloak"].withLowRim.sha256,
      );
      expect(refs?.get(jewel.profile)?.sha256).toBe(fitted.necklace.overCloak.sha256);
      expect(
        fittedModelReferences(
          withSpriteEquipment(starter, [face, jewel, cloak]),
          lookup,
        ),
      ).toEqual(refs);
      expect(
        fittedModelReferences(
          withSpriteEquipment(starter, [cloak, jewel]),
          lookup,
        )?.get(cloak.profile)?.sha256,
      ).toBe(fitted["hooded-cloak"].manifest.sha256);
      expect(
        fittedModelReferences(look, (id) =>
          id === cloak.profile ? lookup("shirt") : lookup(id),
        ),
      ).toBeUndefined();
    }
  },
);

it.each(["Male", "Female"])(
  "preserves the %s fitted silhouette across headwear and accessory order",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    for (const [head, top, accessory] of [
      ["helmet-horned", "robe", "necklace"],
      ["hood", "robe", "necklace"],
      ["hood-horned", "robe", "necklace"],
      ["hood", "rugged-flak-jacket", "hooded-cloak"],
      ["hood-horned", "rugged-flak-jacket", "hooded-cloak"],
      ["H910LySdhM5FzVjAiMOo-", "hooded-cloak", "gem"],
      ["ce0mFLGVHWramfRoOzc-g", "hooded-cloak", "gem"],
    ] as const) {
      const layers = [
        { slot: "HEAD", profile: head, color: "black" },
        { slot: "CHEST", profile: top, color: "blue" },
        {
          slot: "ITEM_1",
          profile: accessory,
          color: "red",
        },
      ];
      const refs = fittedModelReferences(withSpriteEquipment(starter, layers), lookup);
      expect(refs?.has(accessory)).toBe(true);
      expect(
        await resolveFittedModelReferences(
          withSpriteEquipment(starter, [...layers].reverse()),
          lookup,
        ),
      ).toEqual(refs);
    }
    const tucked = withSpriteEquipment(starter, [
      { slot: "CHEST", profile: "rugged-flak-jacket", color: "blue" },
      { slot: "ITEM_1", profile: "hooded-cloak", color: "black" },
      { slot: "ITEM_2", profile: "scarf", color: "red" },
    ]);
    const tuckedFit = fittedModelReferences(tucked, lookup);
    expect(tuckedFit?.size).toBe(tucked.layers.length);
    expect(tuckedFit?.has("scarf")).toBe(true);
    expect(tuckedFit?.has("hooded-cloak")).toBe(true);
  },
);

it.each(["Male", "Female"])(
  "tucks the %s scarf under headwear while keeping the jewelry on its fold",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const scarf = { slot: "WAIST", profile: "scarf", color: "red" };
    for (const hat of [
      "hood",
      "hood-horned",
      "wide-hat",
      "H910LySdhM5FzVjAiMOo-",
      "ce0mFLGVHWramfRoOzc-g",
    ] as const) {
      const head = { slot: "HEAD", profile: hat, color: "black" };
      for (const profile of ["necklace", "beads"] as const) {
        const jewel = { slot: "ITEM_1", profile, color: "blue" };
        const look = withSpriteEquipment(starter, [scarf, head, jewel]);
        const refs = fittedModelReferences(look, lookup);
        expect(refs?.get("scarf")?.sha256).toBe(fitted.scarf.withHeadwear.sha256);
        expect(refs?.get(profile)?.sha256).toBe(fitted[profile].withLowScarf.sha256);
        expect(refs?.get(hat)?.sha256).toBe(
          (hat === "hood" || hat === "hood-horned"
            ? fitted[hat].aboveCollar
            : fitted[hat].manifest
          ).sha256,
        );
        expect(
          fittedModelReferences(
            withSpriteEquipment(starter, [jewel, head, scarf]),
            lookup,
          ),
        ).toEqual(refs);
        expect(
          fittedModelReferences(look, (id) =>
            id === "scarf" ? lookup("shirt") : lookup(id),
          ),
        ).toBeUndefined();
      }
    }
  },
);

it.each(["Male", "Female"])(
  "fastens the %s jewelry to a lowered scarf in either equipment order",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const scarf = { slot: "WAIST", profile: "scarf", color: "black" };
    for (const profile of ["beads", "necklace"] as const) {
      const jewel = { slot: "ITEM_1", profile, color: "red" };
      for (const face of [
        { slot: "HEAD", profile: "mask", color: "white" },
        { slot: "KEYSTONE", profile: "piercing", color: "blue" },
      ]) {
        const look = withSpriteEquipment(starter, [jewel, scarf, face]);
        const refs = fittedModelReferences(look, lookup);
        expect(refs?.get(profile)?.sha256).toBe(fitted[profile].withLowScarf.sha256);
        expect(refs?.get("scarf")?.sha256).toBe(fitted.scarf.withFaceAccessory.sha256);
        expect(
          await resolveFittedModelReferences(
            { ...look, layers: [...look.layers].reverse() },
            lookup,
          ),
        ).toEqual(refs);
        expect(
          fittedModelReferences(look, (id) =>
            id === "scarf" ? lookup("shirt") : lookup(id),
          ),
        ).toBeUndefined();
        expect(
          fittedModelReferences(
            withSpriteEquipment(starter, [
              jewel,
              scarf,
              face,
              { slot: "ITEM_2", profile: "plate", color: "black" },
            ]),
            lookup,
          ),
        ).toBeUndefined();
      }
    }
  },
);

it.each(["Male", "Female"])(
  "fits the %s scarf to a single collar or hood in either order",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    for (const [slot, profile, variant] of [
      ["CHEST", "plate", fitted.scarf.overHighCollar],
      ["CHEST", "kitsune-armor", fitted.scarf.overHighCollar],
      ["CHEST", "rugged-flak-jacket", fitted.scarf.overHighCollar],
      ["CHEST", "hooded-cloak", fitted.scarf.overHighCollar],
      ["HEAD", "hood", fitted.scarf.aroundHood],
      ["HEAD", "hood-horned", fitted.scarf.aroundHood],
    ] as const) {
      const garment = { slot, profile, color: "gray" };
      const scarf = { slot: "WAIST", profile: "scarf", color: "blue" };
      for (const layers of [
        [garment, scarf],
        [scarf, garment],
      ] as const) {
        const look = withSpriteEquipment(starter, [...layers]);
        const refs = fittedModelReferences(look, lookup);
        expect(refs?.get("scarf")?.sha256).toBe(variant.sha256);
        expect(await resolveFittedModelReferences(look, lookup)).toEqual(refs);
        expect(
          fittedModelReferences(look, (id) =>
            id === "scarf" ? lookup("shirt") : lookup(id),
          ),
        ).toBeUndefined();
        const hood = profile === "hood" || profile === "hood-horned";
        for (const jewel of ["beads", "necklace"] as const) {
          const clasp = { slot: "ITEM_2", profile: jewel, color: "red" };
          for (const order of [
            [...layers, clasp],
            [clasp, ...layers],
            [layers[0], clasp, layers[1]],
          ]) {
            const outfit = withSpriteEquipment(starter, order);
            const dressed = fittedModelReferences(outfit, lookup);
            expect(dressed?.get("scarf")?.sha256).toBe(
              hood ? fitted.scarf.withHeadwear.sha256 : variant.sha256,
            );
            expect(dressed?.get(jewel)?.sha256).toBe(
              hood
                ? fitted[jewel].withLowScarf.sha256
                : fitted[jewel].withHighScarf.sha256,
            );
            expect(await resolveFittedModelReferences(outfit, lookup)).toEqual(dressed);
          }
        }
      }
    }
  },
);

it.each(["Male", "Female"])(
  "routes the %s pendant around one garment in either order",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const necklace = { slot: "ITEM_1", profile: "necklace", color: "blue" };
    for (const [profile, variant] of [
      ["plate", fitted.necklace.overPlate],
      ["hooded-cloak", fitted.necklace.overCloak],
      ["kitsune-armor", fitted.necklace.overKitsuneArmor],
      ["rugged-flak-jacket", fitted.necklace.overFlakJacket],
    ] as const) {
      const top = { slot: "CHEST", profile, color: "gray" };
      for (const layers of [
        [top, necklace],
        [necklace, top],
      ]) {
        const look = withSpriteEquipment(starter, layers);
        const refs = fittedModelReferences(look, lookup);
        expect(refs?.get("necklace")?.sha256).toBe(variant.sha256);
        expect(await resolveFittedModelReferences(look, lookup)).toEqual(refs);
        expect(
          fittedModelReferences(look, (id) =>
            id === profile ? undefined : lookup(id),
          ),
        ).toBeUndefined();
        expect(
          fittedModelReferences(
            withSpriteEquipment(starter, [
              ...layers,
              { ...necklace, slot: "ITEM_2", color: "red" },
            ]),
            lookup,
          ),
        ).toBeUndefined();
      }
    }
  },
);
it.each(["Male", "Female"])(
  "selects the %s pendant drape for layered neckwear",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const necklace = { slot: "LEGS", profile: "necklace", color: "blue" };
    for (const [slot, profile] of [
      ["HEAD", "hood"],
      ["HEAD", "hood-horned"],
      ["HEAD", "helmet-horned"],
      ["ITEM_1", "beads"],
      ["WAIST", "scarf"],
    ] as const) {
      const pendant =
        profile === "beads"
          ? fitted.necklace.onLowerBeads
          : fitted.necklace.belowCollar;
      const collar = { slot, profile, color: "black" };
      for (const pair of [
        [necklace, collar],
        [collar, necklace],
      ]) {
        const dressed = withSpriteEquipment(starter, pair);
        expect(fittedModelReferences(dressed, lookup)?.get("necklace")?.sha256).toBe(
          pendant.sha256,
        );
        expect(
          fittedModelReferences(dressed, (id) =>
            id === "necklace" ? lookup("shirt") : lookup(id),
          ),
        ).toBeUndefined();
        const withGloves = withSpriteEquipment(dressed, [
          { slot: "HAND_1", profile: "gloves", color: "black" },
        ]);
        expect(fittedModelReferences(withGloves, lookup)?.get("necklace")?.sha256).toBe(
          pendant.sha256,
        );
        for (const extra of [
          { slot: "ITEM_2", profile: "necklace", color: "black" },
          { slot: "ITEM_3", profile: "scarf", color: "black" },
          { slot: "CHEST", profile: "hooded-cloak", color: "black" },
        ]) {
          const stack = fittedModelReferences(
            withSpriteEquipment(dressed, [extra]),
            lookup,
          );
          if (profile === "beads" && extra.profile === "hooded-cloak") {
            expect(stack?.get("necklace")?.sha256).toBe(
              fitted.necklace.onCloakBeads.sha256,
            );
          } else if (profile === "scarf" && extra.profile === "hooded-cloak") {
            expect(stack?.get("necklace")?.sha256).toBe(
              fitted.necklace.withHighScarf.sha256,
            );
          } else if (slot === "HEAD" && extra.profile === "hooded-cloak") {
            expect(stack?.get("necklace")?.sha256).toBe(
              fitted.necklace.overCloak.sha256,
            );
          } else if (
            (profile === "helmet-horned" || profile === "beads") &&
            extra.profile === "scarf"
          ) {
            expect(stack?.get("necklace")?.sha256).toBe(
              fitted.necklace.belowCollar.sha256,
            );
          } else if (
            (profile === "hood" || profile === "hood-horned") &&
            extra.profile === "scarf"
          ) {
            expect(stack?.get("necklace")?.sha256).toBe(
              fitted.necklace.withLowScarf.sha256,
            );
          } else expect(stack).toBeUndefined();
        }
      }
    }
  },
);
it.each(["Male", "Female"])(
  "raises the %s headwear rim above one collar in either order",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    for (const id of ["hood", "hood-horned", "helmet-horned"] as const) {
      const head = { slot: "HEAD", profile: id, color: "gray" };
      const collars: [string, string][] = [
        ["CHEST", "plate"],
        ["ITEM_1", "plate"],
        ["CHEST", "kitsune-armor"],
        ["CHEST", "rugged-flak-jacket"],
      ];
      if (id === "helmet-horned")
        collars.push(
          ["CHEST", "robe"],
          ["CHEST", "hooded-cloak"],
          ["ITEM_1", "hooded-cloak"],
          ["ITEM_1", "scarf"],
          ["WAIST", "scarf"],
        );
      for (const [slot, profile] of collars) {
        const garment = { slot, profile, color: "blue" };
        for (const layers of [
          [garment, head],
          [head, garment],
        ]) {
          const look = withSpriteEquipment(starter, layers);
          const refs = fittedModelReferences(look, lookup);
          expect(refs?.get(id)?.sha256).toBe(fitted[id].aboveCollar.sha256);
          expect(await resolveFittedModelReferences(look, lookup)).toEqual(refs);
          expect(
            fittedModelReferences(look, (key) =>
              key === id ? lookup("shirt") : lookup(key),
            ),
          ).toBeUndefined();
          const beaded = fittedModelReferences(
            withSpriteEquipment(starter, [
              ...layers,
              { slot: "ITEM_2", profile: "beads", color: "red" },
            ]),
            lookup,
          );
          expect(beaded?.get(id)?.sha256).toBe(fitted[id].aboveCollar.sha256);
          const cuts = new Map([
            ["plate", fitted.beads.overPlate.sha256],
            ["kitsune-armor", fitted.beads.overKitsuneArmor.sha256],
            ["rugged-flak-jacket", fitted.beads.overFlakJacket.sha256],
            ["hooded-cloak", fitted.beads.overCloak.sha256],
            ["scarf", fitted.beads.belowCollar.sha256],
            ["robe", fitted.beads.belowCollar.sha256],
          ]);
          expect(beaded?.get("beads")?.sha256).toBe(cuts.get(profile));
        }
      }
    }
  },
);

it.each(["Male", "Female"])(
  "keeps %s face accessories clear of folded collars",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const cloak = { slot: "CHEST", profile: "hooded-cloak", color: "black" };
    const plate = { slot: "ITEM_1", profile: "plate", color: "blue" };
    const crown = { slot: "KEYSTONE", profile: "crown", color: "gold" };
    for (const layers of [
      [cloak, plate, crown],
      [crown, plate, cloak],
    ]) {
      const look = withSpriteEquipment(starter, layers);
      const refs = fittedModelReferences(look, lookup);
      expect(refs?.get("hooded-cloak")?.sha256).toBe(
        fitted["hooded-cloak"].aboveShoulders.sha256,
      );
      expect(refs?.get("crown")?.sha256).toBe(fitted.crown.manifest.sha256);
      expect(
        fittedModelReferences(look, (id) =>
          id === "crown" ? lookup("shirt") : lookup(id),
        ),
      ).toBeUndefined();
      for (const profile of ["mask", "piercing"]) {
        const swapped = withSpriteEquipment(look, [{ ...crown, profile }]);
        const fittedLook = fittedModelReferences(swapped, lookup);
        expect(fittedLook?.has(profile)).toBe(true);
        expect(fittedLook?.get("hooded-cloak")?.sha256).toBe(
          fitted["hooded-cloak"].aboveShoulders.sha256,
        );
      }
    }
  },
);

it.each(["Male", "Female"])(
  "fits the %s head accessory to its rim in both equip orders",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    for (const [id, profile, variant] of [
      ...["hood", "hood-horned"].flatMap(
        (id) =>
          [
            [id, "crown", fitted.crown.withHood],
            [id, "piercing", fitted.piercing.withHood],
          ] as const,
      ),
      ["wide-hat", "crown", fitted.crown.withWideHat],
      ["wide-hat", "piercing", fitted.piercing.withWideHat],
      ["helmet-horned", "crown", fitted.crown.withHelmet],
      ["helmet-horned", "piercing", fitted.piercing.withHelmet],
      ...["H910LySdhM5FzVjAiMOo-", "ce0mFLGVHWramfRoOzc-g"].flatMap(
        (id) =>
          [
            [id, "crown", fitted.crown.withFoxEars],
            [id, "hooded-cloak", fitted["hooded-cloak"].withLayeredHair],
          ] as const,
      ),
    ] as const) {
      const head = { slot: "HEAD", profile: id, color: "gray" };
      const accessory = {
        slot: profile === "hooded-cloak" ? "CHEST" : "KEYSTONE",
        profile,
        color: "blue",
      };
      for (const layers of [
        [head, accessory],
        [accessory, head],
      ]) {
        const look = withSpriteEquipment(starter, layers);
        const refs = fittedModelReferences(look, lookup);
        expect(refs?.get(profile)?.sha256).toBe(variant.sha256);
        expect(await resolveFittedModelReferences(look, lookup)).toEqual(refs);
        expect(
          fittedModelReferences(look, (key) =>
            key === id ? lookup("shirt") : lookup(key),
          ),
        ).toBeUndefined();
        const beaded = withSpriteEquipment(starter, [
          ...layers,
          { slot: "ITEM_2", profile: "beads", color: "red" },
        ]);
        const withBeads = fittedModelReferences(beaded, lookup);
        if (
          id === "wide-hat" ||
          (profile === "crown" &&
            (id === "H910LySdhM5FzVjAiMOo-" || id === "ce0mFLGVHWramfRoOzc-g"))
        ) {
          expect(withBeads?.get(profile)?.sha256).toBe(variant.sha256);
          expect(withBeads?.get("beads")?.sha256).toBe(fitted.beads.manifest.sha256);
        } else if (profile === "hooded-cloak") {
          expect(withBeads?.get(profile)?.sha256).toBe(variant.sha256);
          expect(withBeads?.get("beads")?.sha256).toBe(fitted.beads.overCloak.sha256);
        } else if (id !== "hood" && id !== "hood-horned" && id !== "helmet-horned") {
          expect(withBeads).toBeUndefined();
        } else {
          expect(withBeads?.get(profile)?.sha256).toBe(variant.sha256);
          expect(withBeads?.get("beads")?.sha256).toBe(fitted.beads.belowCollar.sha256);
        }
      }
    }
  },
);
it.each(["Male", "Female"])(
  "keeps the %s hood clear of other collars and headwear",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const hood = { slot: "HEAD", profile: "hood", color: "black" } as const;
    const worn = withSpriteEquipment(starter, [hood]);
    expect(fittedModelReferences(worn, lookup)?.get("hood")?.sha256).toBe(
      fitted.hood.manifest.sha256,
    );
    const wrapped = withSpriteEquipment(starter, [
      hood,
      { slot: "ITEM_1", profile: "scarf", color: "black" },
    ]);
    expect(fittedModelReferences(wrapped, lookup)?.get("scarf")?.sha256).toBe(
      fitted.scarf.aroundHood.sha256,
    );
    const glasses = { slot: "glasses", profile: "glasses", color: "black" };
    const withGlasses = { ...starter, layers: [...starter.layers, glasses] };
    expect(fittedModelReferences(withGlasses, lookup)?.has("glasses")).toBe(true);
    expect(
      fittedModelReferences({ ...worn, layers: [...worn.layers, glasses] }, lookup),
    ).toBeUndefined();
  },
);

it.each(["Male", "Female"])(
  "resolves the %s robe, folded cloak and tassets as one outfit",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const wear = (slot: string, profile: string) => ({ slot, profile, color: "black" });
    const worn = withSpriteEquipment(starter, [
      wear("HEAD", "hood"),
      wear("CHEST", "robe"),
      wear("ITEM_1", "hooded-cloak"),
      wear("WAIST", "skirt"),
      wear("LEGS", "legarmour"),
      wear("FEET", "footarmour"),
    ]);
    const refs = fittedModelReferences(worn, lookup);
    expect(refs?.size).toBe(worn.layers.length);
    expect(refs?.get("robe")?.sha256).toBe(fitted.robe.manifest.sha256);
    expect(
      fittedModelReferences({ ...worn, layers: [...worn.layers].reverse() }, lookup),
    ).toEqual(refs);
    for (const [slot, profile] of [
      ["HEAD", "hood-horned"],
      ["HEAD", "wide-hat"],
      ["LEGS", "skirt"],
      ["CHEST", "hooded-cloak"],
    ] as const) {
      const look = withSpriteEquipment(starter, [wear(slot, profile)]);
      expect(fittedModelReferences(look, lookup)?.get(profile)?.sha256).toBe(
        fitted[profile].manifest.sha256,
      );
    }
    const conflict = withSpriteEquipment(starter, [
      wear("WAIST", "skirt"),
      wear("LEGS", "loose-training-trousers"),
    ]);
    expect(fittedModelReferences(conflict, lookup)).toBeUndefined();
  },
);

it.each(["Male", "Female"])(
  "keeps the %s tail opening and upper garment fit independent of equip order",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const wear = (slot: string, profile: string) => ({ slot, profile, color: "black" });
    for (const id of [
      "yT1hFiwBqw7ZTu3eQOW9P",
      "AOIDPvY_Ko3lPbdUxofKL",
      "VdFaEliF0d6rz-1orjL6S",
    ]) {
      const tail = wear("LEGS", id);
      for (const [top, extra, opened] of [
        ["robe", wear("ITEM_1", "gem"), "robe"],
        ["robe", wear("WAIST", "sash"), "robe"],
        ["plate", wear("WAIST", "skirt"), "skirt"],
        ["robe", wear("HEAD", "necklace"), "robe"],
        ["robe", wear("ITEM_1", "necklace"), "robe"],
        ["robe", wear("ITEM_1", "beads"), "robe"],
        ["robe", wear("ITEM_1", "plate"), "robe"],
        ["robe", wear("ITEM_1", "scarf"), "robe"],
        ["robe", wear("WAIST", "scarf"), "robe"],
        ["rugged-flak-jacket", wear("WAIST", "skirt"), "skirt"],
      ] as const) {
        const chest = wear("CHEST", top);
        const pair = fittedModelReferences(
          withSpriteEquipment(starter, [chest, extra]),
          lookup,
        );
        const outer = opened === "robe" ? extra.profile : top;
        expect(pair?.has(outer)).toBe(true);
        for (const layers of [
          [tail, chest, extra],
          [extra, tail, chest],
          [chest, extra, tail],
        ]) {
          const selected = fittedModelReferences(
            withSpriteEquipment(starter, layers),
            lookup,
          );
          expect(selected?.get(opened)?.sha256).toBe(fitted[opened].withFoxTail.sha256);
          expect(selected?.get(outer)).toEqual(pair?.get(outer));
        }
      }
      const layered = [tail, wear("CHEST", "robe"), wear("WAIST", "skirt")];
      for (const layers of [layered, [...layered].reverse()]) {
        const refs = fittedModelReferences(
          withSpriteEquipment(starter, layers),
          lookup,
        );
        expect(refs?.get("robe")?.sha256).toBe(fitted.robe.withFoxTail.sha256);
        expect(refs?.get("skirt")?.sha256).toBe(fitted.skirt.withFoxTail.sha256);
      }
    }
  },
);

it.each(["Male", "Female"])(
  "opens the %s garment around a single tail in either order",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    for (const id of [
      "yT1hFiwBqw7ZTu3eQOW9P",
      "AOIDPvY_Ko3lPbdUxofKL",
      "VdFaEliF0d6rz-1orjL6S",
    ]) {
      const tail = { slot: "LEGS", profile: id, color: "white" };
      for (const [slot, profile] of [
        ["CHEST", "robe"],
        ["CHEST", "hooded-cloak"],
        ["ITEM_1", "hooded-cloak"],
        ["WAIST", "skirt"],
      ] as const) {
        const garment = { slot, profile, color: "gray" };
        for (const layers of [
          [garment, tail],
          [tail, garment],
        ]) {
          const look = withSpriteEquipment(starter, layers);
          const refs = fittedModelReferences(look, lookup);
          expect(refs?.get(profile)?.sha256).toBe(fitted[profile].withFoxTail.sha256);
          expect(await resolveFittedModelReferences(look, lookup)).toEqual(refs);
          expect(
            fittedModelReferences(look, (key) =>
              key === id ? lookup("shirt") : lookup(key),
            ),
          ).toBeUndefined();
          const extra =
            profile === "skirt"
              ? { slot: "CHEST", profile: "robe" }
              : { slot: "WAIST", profile: "skirt" };
          const layered = fittedModelReferences(
            withSpriteEquipment(starter, [...layers, { ...extra, color: "red" }]),
            lookup,
          );
          if (profile === "hooded-cloak") {
            expect(layered?.get(profile)?.sha256).toBe(
              fitted[profile].splitMantle.sha256,
            );
            expect(layered?.get("skirt")?.sha256).toBe(fitted.skirt.withFoxTail.sha256);
          } else {
            expect(layered?.get("robe")?.sha256).toBe(fitted.robe.withFoxTail.sha256);
            expect(layered?.get("skirt")?.sha256).toBe(fitted.skirt.withFoxTail.sha256);
          }
        }
      }
    }
  },
);

it.each(["Male", "Female"])(
  "keeps %s long fox hair clear of the pendant on fitted tops",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const necklace = { slot: "ITEM_1", profile: "necklace", color: "gold" };
    const short = { slot: "HEAD", profile: "H910LySdhM5FzVjAiMOo-", color: "black" };
    const long = { ...short, profile: "ce0mFLGVHWramfRoOzc-g" };
    for (const profile of ["plate", "kitsune-armor", "rugged-flak-jacket"]) {
      const chest = { slot: "CHEST", profile, color: "black" };
      const refs = fittedModelReferences(
        withSpriteEquipment(starter, [chest, necklace]),
        lookup,
      );
      expect(refs?.has("necklace")).toBe(true);
      for (const hair of [short, long]) {
        const worn = withSpriteEquipment(starter, [chest, hair, necklace]);
        const actual = fittedModelReferences(worn, lookup);
        expect(actual?.has(hair.profile)).toBe(true);
        if (hair === long && profile !== "plate") {
          const pin =
            profile === "kitsune-armor"
              ? fitted.necklace.pinnedToKitsune
              : fitted.necklace.pinnedToJacket;
          expect(actual?.get("necklace")?.sha256).toBe(pin.sha256);
        } else expect(actual?.get("necklace")).toEqual(refs?.get("necklace"));
        expect(
          await resolveFittedModelReferences(
            withSpriteEquipment(starter, [necklace, hair, chest]),
            lookup,
          ),
        ).toEqual(actual);
      }
    }
  },
);

it.each(["Male", "Female"])(
  "reserves clearance between the %s wide hat and scarf when adding earrings",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const hat = { slot: "HEAD", profile: "wide-hat", color: "black" };
    const piercing = { slot: "KEYSTONE", profile: "piercing", color: "gold" };
    const scarf = { slot: "ITEM_1", profile: "scarf", color: "red" };
    const pair = withSpriteEquipment(starter, [hat, piercing]);
    expect(fittedModelReferences(pair, lookup)?.get("piercing")?.sha256).toBe(
      fitted.piercing.withWideHat.sha256,
    );
    for (const layers of [
      [hat, piercing, scarf],
      [scarf, piercing, hat],
    ]) {
      const refs = fittedModelReferences(withSpriteEquipment(starter, layers), lookup);
      expect(refs?.get("piercing")?.sha256).toBe(fitted.piercing.withWideHat.sha256);
      expect(refs?.get("scarf")?.sha256).toBe(fitted.scarf.withFaceAccessory.sha256);
    }
  },
);

it.each(["Male", "Female"])(
  "splits the %s cloak for a tail or skirt without changing the saved hair",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const cloak = { slot: "CHEST", profile: "hooded-cloak", color: "red" };
    const ears = { slot: "HEAD", profile: "ce0mFLGVHWramfRoOzc-g", color: "black" };
    const plate = { slot: "ITEM_1", profile: "plate", color: "gray" };
    for (const profile of [
      "skirt",
      "AOIDPvY_Ko3lPbdUxofKL",
      "VdFaEliF0d6rz-1orjL6S",
      "yT1hFiwBqw7ZTu3eQOW9P",
    ]) {
      const legs = { slot: "LEGS", profile, color: "blue" };
      const layers = [cloak, ears, legs];
      const refs = fittedModelReferences(withSpriteEquipment(starter, layers), lookup);
      expect(refs?.get(cloak.profile)?.sha256).toBe(
        fitted["hooded-cloak"].splitMantle.sha256,
      );
      expect(refs?.get(ears.profile)?.sha256).toBe(
        fitted["ce0mFLGVHWramfRoOzc-g"].withRaisedCloak.sha256,
      );
      expect(
        await resolveFittedModelReferences(
          withSpriteEquipment(starter, [legs, ears, cloak]),
          lookup,
        ),
      ).toEqual(refs);
      if (profile !== "skirt") {
        const armored = fittedModelReferences(
          withSpriteEquipment(starter, [legs, plate, cloak]),
          lookup,
        );
        expect(armored?.get(cloak.profile)).toEqual(refs?.get(cloak.profile));
      }
    }
    const pair = fittedModelReferences(
      withSpriteEquipment(starter, [cloak, ears]),
      lookup,
    );
    expect(pair?.get(ears.profile)?.sha256).toBe(
      fitted["ce0mFLGVHWramfRoOzc-g"].manifest.sha256,
    );
    expect(pair?.get(cloak.profile)?.sha256).toBe(
      fitted["hooded-cloak"].withLayeredHair.sha256,
    );
  },
);

it.each(["Male", "Female"])(
  "preserves %s outer layers across changes in equip order",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    for (const [top, accessory, detail, fits] of [
      ["hooded-cloak", "hood", "plate", true],
      ["hooded-cloak", "hood-horned", "plate", true],
      ["hooded-cloak", "plate", "scarf", true],
      ["robe", "hood", "plate", true],
      ["plate", "hood", "mask", true],
      ["rugged-flak-jacket", "hood-horned", "mask", true],
      ["kitsune-armor", "hood", "mask", true],
      ["robe", "hood-horned", "scarf", true],
      ["robe", "plate", "scarf", true],
      ["rugged-flak-jacket", "hood-horned", "plate", true],
      ["rugged-flak-jacket", "plate", "scarf", true],
      ["rugged-flak-jacket", "plate", "hooded-cloak", true],
      ["kitsune-armor", "hood", "hooded-cloak", true],
      ["robe", "necklace", "beads", true],
      ["robe", "necklace", "scarf", true],
      ["hooded-cloak", "mask", "plate", true],
      ["hooded-cloak", "hood", "piercing", true],
      ["hooded-cloak", "wide-hat", "piercing", true],
      ["hooded-cloak", "helmet-horned", "piercing", true],
      ["robe", "beads", "scarf", false],
    ] as const) {
      const layers = [
        { slot: "CHEST", profile: top, color: "blue" },
        {
          slot: accessory === "plate" ? "ITEM_2" : "HEAD",
          profile: accessory,
          color: "gold",
        },
        {
          slot: detail === "piercing" ? "KEYSTONE" : "ITEM_1",
          profile: detail,
          color: "red",
        },
      ];
      const refs = fittedModelReferences(withSpriteEquipment(starter, layers), lookup);
      expect(
        fittedModelReferences(withSpriteEquipment(starter, layers.reverse()), lookup),
      ).toEqual(refs);
      if (fits) {
        for (const layer of layers) expect(refs?.has(layer.profile)).toBe(true);
      } else expect(refs).toBeUndefined();
    }
  },
);

it.each(["Male", "Female"])(
  "keeps %s neckwear clear of cuffs and waist layers",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const necklace = { slot: "ITEM_2", profile: "necklace", color: "gold" };
    const sash = { slot: "WAIST", profile: "sash", color: "red" };
    const cuffs = { slot: "ITEM_1", profile: "armarmour", color: "black" };
    const chest = (profile: string) => ({ slot: "CHEST", profile, color: "blue" });
    const plate = chest("plate");
    for (const [top, part] of [
      [plate, cuffs],
      [chest("robe"), cuffs],
      [chest("kitsune-armor"), sash],
    ] as const) {
      const pair = fittedModelReferences(
        withSpriteEquipment(starter, [top, part]),
        lookup,
      );
      const layers = [top, part, necklace];
      const refs = fittedModelReferences(withSpriteEquipment(starter, layers), lookup);
      expect(refs).toBeDefined();
      expect(refs?.get(part.profile)).toEqual(pair?.get(part.profile));
      expect(
        fittedModelReferences(withSpriteEquipment(starter, layers.reverse()), lookup),
      ).toEqual(refs);
    }
    for (const slot of ["ITEM_2", "WAIST"]) {
      const layers = [
        chest("robe"),
        { slot: "ITEM_1", profile: "beads", color: "red" },
        { slot, profile: "scarf", color: "gray" },
      ];
      const refs = fittedModelReferences(withSpriteEquipment(starter, layers), lookup);
      expect(refs?.get("beads")?.sha256).toBe(fitted.beads.belowCollar.sha256);
      expect(
        fittedModelReferences(withSpriteEquipment(starter, layers.reverse()), lookup),
      ).toEqual(refs);
    }
    const belted = fittedModelReferences(
      withSpriteEquipment(starter, [plate, sash, necklace]),
      lookup,
    );
    expect(belted?.get("necklace")?.sha256).toBe(fitted.necklace.pinnedToPlate.sha256);
    const strand = fittedModelReferences(
      withSpriteEquipment(starter, [
        chest("rugged-flak-jacket"),
        cuffs,
        { ...necklace, profile: "beads" },
      ]),
      lookup,
    );
    expect(strand?.get("beads")?.sha256).toBe(fitted.beads.overFlakJacket.sha256);
    expect(strand?.get("armarmour")?.sha256).toBe(fitted.armarmour.overSleeves.sha256);
  },
);

it.each(["Male", "Female"])(
  "preserves independent %s sleeve and waist fits in either layer order",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const layers = [
      { slot: "CHEST", profile: "plate", color: "black" },
      { slot: "ITEM_1", profile: "armarmour", color: "gold" },
      { slot: "WAIST", profile: "sash", color: "red" },
    ];
    const outfit = withSpriteEquipment(starter, layers);
    const refs = fittedModelReferences(outfit, lookup);
    expect(refs?.get("sash")?.sha256).toBe(fitted.sash.overArmor.sha256);
    expect(refs?.get("armarmour")?.sha256).toBe(fitted.armarmour.overSleeves.sha256);
    expect(
      fittedModelReferences(
        withSpriteEquipment(starter, [...layers].reverse()),
        lookup,
      ),
    ).toEqual(refs);
    expect(
      fittedModelReferences(outfit, (id) => (id === "sash" ? null : lookup(id))),
    ).toBeUndefined();
    for (const profile of ["robe", "sash", "armarmour"]) {
      const stack = withSpriteEquipment(starter, [
        ...layers,
        { slot: "ITEM_2", profile, color: "blue" },
      ]);
      expect(fittedModelReferences(stack, lookup)).toBeUndefined();
    }
  },
);

it.each(["Male", "Female"])(
  "resolves the %s Kitsune layers and keeps the tail clear",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const ears = "ce0mFLGVHWramfRoOzc-g";
    const tail = "yT1hFiwBqw7ZTu3eQOW9P";
    const wear = (slot: string, profile: string, color = "black") => ({
      slot,
      profile,
      color,
    });
    const layers = [
      wear("HEAD", ears, "yellow"),
      wear("LEGS", tail, "white"),
      wear("CHEST", "kitsune-armor", "original"),
      wear("WAIST", "belt", "brown"),
      wear("FEET", "tabi"),
    ];
    const worn = withSpriteEquipment(starter, layers);
    const refs = fittedModelReferences(worn, lookup);
    expect(refs?.size).toBe(worn.layers.length);
    expect(
      fittedModelReferences({ ...worn, layers: [...worn.layers].reverse() }, lookup),
    ).toEqual(refs);
    for (const [slot, profile] of [
      ["HEAD", ears],
      ["LEGS", tail],
      ["CHEST", "kitsune-armor"],
    ] as const) {
      const look = withSpriteEquipment(starter, [wear(slot, profile)]);
      expect(fittedModelReferences(look, lookup)?.get(profile)?.sha256).toBe(
        fitted[profile].manifest.sha256,
      );
      expect(
        fittedModelReferences(worn, (id) => (id === profile ? null : lookup(id))),
      ).toBeUndefined();
    }
    const shortEars = "H910LySdhM5FzVjAiMOo-";
    for (const garment of ["AOIDPvY_Ko3lPbdUxofKL", "VdFaEliF0d6rz-1orjL6S"] as const) {
      const set = [
        wear("HEAD", shortEars, "orange"),
        wear("LEGS", garment, "prismatic"),
      ];
      const outfit = withSpriteEquipment(starter, set);
      const selected = fittedModelReferences(outfit, lookup);
      expect(selected?.get(garment)?.sha256).toBe(fitted[garment].manifest.sha256);
      expect(selected?.get(shortEars)?.sha256).toBe(fitted[shortEars].manifest.sha256);
      for (const [extra, expected] of [
        [wear("CHEST", "robe"), fitted.robe.withFoxTail],
        [wear("WAIST", "skirt"), fitted.skirt.withFoxTail],
        [wear("KEYSTONE", "crown"), fitted.crown.withFoxEars],
      ] as const) {
        const look = withSpriteEquipment(starter, [...set, extra]);
        const refs = fittedModelReferences(look, lookup);
        expect(refs?.get(extra.profile)?.sha256).toBe(expected.sha256);
        expect(refs?.get(garment)).toEqual(selected?.get(garment));
        expect(refs?.get(shortEars)).toEqual(selected?.get(shortEars));
      }
      expect(
        fittedModelReferences(
          withSpriteEquipment(starter, [...set, wear("WAIST", "belt")]),
          lookup,
        ),
      ).toBeUndefined();
    }
    const belt = withSpriteEquipment(starter, [wear("WAIST", "belt")]);
    expect(fittedModelReferences(belt, lookup)?.get("belt")?.sha256).toBe(
      fitted.belt.manifest.sha256,
    );
  },
);

it.each(["Male", "Female"])(
  "resolves the %s vest, plate and helmet without redundant sleeves",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const wear = (slot: string, profile: string, color = "black") => ({
      slot,
      profile,
      color,
    });
    for (const [slot, profile, color] of [
      ["HEAD", "helmet-horned", "gold"],
      ["CHEST", "rugged-flak-jacket", "original"],
      ["CHEST", "plate", "black"],
      ["ITEM_1", "plate", "gray"],
    ] as const) {
      const look = withSpriteEquipment(starter, [wear(slot, profile, color)]);
      expect(fittedModelReferences(look, lookup)?.get(profile)?.sha256).toBe(
        fitted[profile].manifest.sha256,
      );
    }
    for (const [slot, inner, outer, profile, variant] of [
      ["CHEST", "rugged-flak-jacket", "ITEM_1", "plate", fitted.plate.overJacket],
      ["CHEST", "kitsune-armor", "ITEM_2", "plate", fitted.plate.overKitsune],
      ["CHEST", "robe", "ITEM_1", "plate", fitted.plate.overRobe],
      [
        "CHEST",
        "plate",
        "ITEM_1",
        "hooded-cloak",
        fitted["hooded-cloak"].aboveShoulders,
      ],
      [
        "CHEST",
        "rugged-flak-jacket",
        "ITEM_1",
        "hooded-cloak",
        fitted["hooded-cloak"].aboveShoulders,
      ],
      [
        "ITEM_1",
        "plate",
        "CHEST",
        "hooded-cloak",
        fitted["hooded-cloak"].aboveShoulders,
      ],
      [
        "ITEM_2",
        "plate",
        "ITEM_1",
        "hooded-cloak",
        fitted["hooded-cloak"].aboveShoulders,
      ],
    ] as const) {
      const pair = [wear(slot, inner), wear(outer, profile)];
      const worn = withSpriteEquipment(starter, pair);
      const refs = fittedModelReferences(worn, lookup);
      expect(refs?.get(profile)?.sha256).toBe(variant.sha256);
      expect(refs?.get(inner)?.sha256).toBe(fitted[inner].manifest.sha256);
      expect(
        fittedModelReferences(
          withSpriteEquipment(starter, [...pair].reverse()),
          lookup,
        ),
      ).toEqual(refs);
      expect(
        fittedModelReferences(worn, (id) => (id === inner ? undefined : lookup(id))),
      ).toBeUndefined();
      const belted = fittedModelReferences(
        withSpriteEquipment(starter, [...pair, wear("WAIST", "sash")]),
        lookup,
      );
      expect(belted?.get(profile)?.sha256).toBe(variant.sha256);
      expect(belted?.get("sash")?.sha256).toBe(
        inner === "rugged-flak-jacket"
          ? fitted.sash.underPockets.sha256
          : fitted.sash.overArmor.sha256,
      );
    }
  },
);

it("keeps the complete Taro Rockveil tunic and bandana together across portrait sizes", () => {
  const look = resolveWorldActorAppearance({
    isAi: true,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-68rxfOxV_k6fD8QetaMBe-main-6c7a0c968a66.webp",
  });
  if (!look) throw Error("Missing Taro Rockveil");
  expect(
    resolveWorldActorAppearance({
      isAi: true,
      avatarLight:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-68rxfOxV_k6fD8QetaMBe-thumbnail-9ff216bf799c.png",
    }),
  ).toEqual(look);
  const refs = fittedModelReferences(look, lookup);
  expect(refs?.size).toBe(8);
  expect(refs?.get("tunic-08a834ade5")?.sha256).toBe(
    fitted["tunic-08a834ade5"].manifest.sha256,
  );
  expect(
    fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
  ).toEqual(refs);
  for (const layer of look.layers) {
    expect(
      fittedModelReferences(
        { ...look, layers: look.layers.filter((other) => other !== layer) },
        lookup,
      ),
    ).toBeUndefined();
  }
  expect(
    fittedModelReferences(look, (id) => (id === "bandana" ? undefined : lookup(id))),
  ).toBeUndefined();
});

it.each([
  {
    name: "Houndmaster Tetsuo",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIz5ShLwG3k4sAT0ftkQShaR5EpVFJWLueXM6co",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-9Vc74gDCmLZboby4BRje9.png",
    size: 11,
    profile: "leather-work-apron",
  },
  {
    name: "The Salvager",
    avatar: "https://ui0arpl8sm.ufs.sh/f/wHdMkNhHnxwykGYKLtXXj.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/wHdMkNhHnxwykGYKLtXXj.webp",
    size: 8,
    profile: "long-sleeved-field-wrap",
  },
  {
    name: "Masquerade Doorman",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-wIvRTu5-w3t-ztCKLg2_F-main-4b4a6638fc6d.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-wIvRTu5-w3t-ztCKLg2_F-thumbnail-ecc0f8554bd8.png",
    size: 9,
    profile: "court-coat",
  },
  {
    name: "Foundry Overseer (C3)",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-5nfTe8PUxNO4ktfL1-OgP-main-4d1117c9265c.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-exsb7b2vxzpBuMx3zqIdd.png",
    size: 14,
    profile: "plate",
  },
  {
    name: "Foundry Overseer",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-5nfTe8PUxNO4ktfL1-OgP-main-4d1117c9265c.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-5nfTe8PUxNO4ktfL1-OgP-thumbnail-3dcd47ca534c.png",
    size: 14,
    profile: "plate",
  },
  {
    name: "Goro Blackthorn",
    avatar: "https://ui0arpl8sm.ufs.sh/f/content-0V_CpyH3J27X49WFr_gHR-0.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-DR2ABx4bAgudtZcLkOqxn.png",
    size: 9,
    profile: "long-sleeved-field-coat",
  },
  {
    name: "Maia of the Pleiades",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-mGZm1NTqwcRNkDr5bLsaQ-main-5f2587d5e159.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-mGZm1NTqwcRNkDr5bLsaQ-thumbnail-8af5cfb86078.png",
    size: 8,
    profile: "robe",
  },
  {
    name: "Yuki Onna",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-OJ4mfMTWWr0sITFH8C2Au-main-14aa580ddd66.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-OJ4mfMTWWr0sITFH8C2Au-thumbnail-7d715d4bad61.png",
    size: 7,
    profile: "ceremonial-wrap",
  },
  {
    name: "The Countess",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3GgiBgw-ysNtvTqvMJYqL-main-99d690d91c42.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3GgiBgw-ysNtvTqvMJYqL-thumbnail-6d561baee61a.png",
    size: 10,
    profile: "ceremonial-wrap",
  },
  {
    name: "Yokai: Momo",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-kkRImVBXHpsbT5umRzTEo-main-e1ecfa3b3e99.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-kkRImVBXHpsbT5umRzTEo-thumbnail-16d46154826b.png",
    size: 7,
    profile: "open-travel-kimono",
  },
  {
    name: "Sun Praiser",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-z-5yOixqfgvxakGkP-2mE-main-b349f9771cb4.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-z-5yOixqfgvxakGkP-2mE-thumbnail-97dba04fe7eb.png",
    size: 9,
    profile: "open-travel-kimono",
  },
  {
    name: "Amaterasu's Avatar",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2ynvJXB7NSFaa-Ygyuy_c-main-3905dd4ba72b.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2ynvJXB7NSFaa-Ygyuy_c-thumbnail-1d4d1c113295.png",
    size: 8,
    profile: "open-travel-kimono",
  },
  {
    name: "Herald of the House",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-rd192n7iA32QKYWJD6o93-main-d45b635239f2.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-rd192n7iA32QKYWJD6o93-thumbnail-78b892475f2e.png",
    size: 8,
    profile: "court-coat",
  },
  {
    name: "The Curator",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-1zEgkU9zAeIyOpxu1GPto-main-27c9c15a089a.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-1zEgkU9zAeIyOpxu1GPto-thumbnail-954de682b4ae.png",
    size: 8,
    profile: "court-coat",
  },
  {
    name: "The Cellarer",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-fHo_dn7STwHkDe4_4geXp-main-f5d76b7b932a.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-fHo_dn7STwHkDe4_4geXp-thumbnail-0c033c0a6ef4.png",
    size: 8,
    profile: "leather-work-apron",
  },
  {
    name: "Crown Herald",
    avatar: "https://ui0arpl8sm.ufs.sh/f/VShwDbcrioVMHPyaxQXu-.webp",
    avatarLight:
      "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
    size: 14,
    profile: "sleeved-segmented-cuirass",
  },
  {
    name: "Last Watch",
    avatar: "https://ui0arpl8sm.ufs.sh/f/_UkBt5Mh77IUp6GOh-cUT.webp",
    avatarLight:
      "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
    size: 15,
    profile: "sleeved-segmented-cuirass",
  },
  {
    name: "The First Impression",
    avatar: "https://ui0arpl8sm.ufs.sh/f/FQz_E6Th6IhXnQWWHmJyT.webp",
    avatarLight:
      "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
    size: 9,
    profile: "crystal-guardian-armor",
  },
  {
    name: "The Second",
    avatar: "https://ui0arpl8sm.ufs.sh/f/gopYfpegWNAse4ykX4erP.webp",
    avatarLight:
      "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
    size: 9,
    profile: "crystal-guardian-armor",
  },
  {
    name: "Miserable Company - Zakku",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-MGpps-kXOFm4aNBYahJ0_-main-ae828c004b3c.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-MGpps-kXOFm4aNBYahJ0_-thumbnail-2b72ba4a436f.png",
    size: 14,
    profile: "flame-fists",
  },
  {
    name: "Vulcan-Infernal Reaper",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Q1ufQB8unfxIqkoGmRjuj-main-b61bc6509ad7.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Q1ufQB8unfxIqkoGmRjuj-thumbnail-6a4d300bc936.png",
    size: 13,
    profile: "flame-fists",
  },
  {
    name: "Gatemaster Monzen",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzPdc6U4YLO23pR7lfVXK58YSMqjdWDakGBhJA",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-ZcnO756FBRnsTIQSimdLt.png",
    size: 13,
    profile: "lapped-guard-cuirass",
  },
  {
    name: "Veteran Skyglass Sentinel",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-main-782112d1afca.webp",
    avatarLight:
      "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
    size: 14,
    profile: "lapped-guard-cuirass",
  },
  {
    name: "Skyglass Sentinel",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-main-782112d1afca.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-thumbnail-722e20ed5d0f.png",
    size: 14,
    profile: "lapped-guard-cuirass",
  },
  {
    name: "Looting Sentinel",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-main-782112d1afca.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-_qoItl47G3PrNevcPsxw7.png",
    size: 14,
    profile: "lapped-guard-cuirass",
  },
  {
    name: "The Cellar Thing",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-bkncKN-sTAXeXbcdbaqG_-main-fc89ab2aee37.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-bkncKN-sTAXeXbcdbaqG_-thumbnail-d5f926c5d488.png",
    size: 3,
    profile: "cooper-regalia",
  },
  {
    name: "Mummy",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ne75niX4whUEkou0bYcTC-main-b8443238b426.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ne75niX4whUEkou0bYcTC-thumbnail-654bc172ecde.png",
    size: 3,
    profile: "linen-wrappings",
  },
  {
    name: "Akaibako",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-x8WbnaeJe4fkH-vCi4itG-main-e58bfa93e1e4.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-x8WbnaeJe4fkH-vCi4itG-thumbnail-49f68c4f7a03.png",
    size: 6,
    profile: "thread-doll-mask",
  },
  {
    name: "Recolio",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-BUxrRsXKaEEPV01CUKbl6-main-2cfc68fccf4b.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-BUxrRsXKaEEPV01CUKbl6-thumbnail-7361fd6a3c91.png",
    size: 10,
    profile: "jester-cap",
  },
  {
    name: "Lost Shinobi",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-YjFWldMKZ3HrNYLJRYOBH-main-aa597564d23e.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-YjFWldMKZ3HrNYLJRYOBH-thumbnail-149f874afb0e.png",
    size: 9,
    profile: "conical-travel-hat",
  },
  {
    name: "AI Loadout: Default Rotation",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-d-t1xbnAoIZWEE2F8U8iS-main-ffdb05f48f77.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-d-t1xbnAoIZWEE2F8U8iS-thumbnail-69affe0aa189.png",
    size: 9,
    profile: "headband-tied",
  },
  {
    name: "AI Loadout: Default Rotation - copy",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7rTiCa1loO3kyEewmxHJH-main-ffdb05f48f77.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7rTiCa1loO3kyEewmxHJH-thumbnail-69affe0aa189.png",
    size: 9,
    profile: "headband-tied",
  },
  {
    name: "Sayo, Mother of Echoes",
    avatar: "https://ui0arpl8sm.ufs.sh/f/4Kd-UlQJzx1V62ibh0pc_.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-1-15q1XnneFeU_QdtXDkg.png",
    size: 7,
    profile: "echo-fan",
  },
  {
    name: "Sayo, Glasswright of the Stilling",
    avatar: "https://ui0arpl8sm.ufs.sh/f/0Skp5PQiFhTfLt6UNO9a0.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-qyYzfYj0gCystRA9TpIgh.png",
    size: 8,
    profile: "echo-fan",
  },
  {
    name: "Crown Sealbearer",
    avatar: "https://ui0arpl8sm.ufs.sh/f/NZKVM_yx5ZHfXSRvzYvX4.webp",
    avatarLight:
      "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
    size: 16,
    profile: "seal-card-fan",
  },
  {
    name: "Arsenal Keeper",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-main-e5ee91c495de.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-thumbnail-cf69cebe4abd.png",
    size: 15,
    profile: "ampoule-toolcase",
  },
  {
    name: "Arsenal Keeper (Magazine)",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-main-e5ee91c495de.webp",
    avatarLight:
      "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
    size: 15,
    profile: "ampoule-toolcase",
  },
  {
    name: "Arsenal Keeper (Chart)",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-main-e5ee91c495de.webp",
    avatarLight:
      "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
    size: 15,
    profile: "ampoule-toolcase",
  },
  {
    name: "Arsenal Keeper (Haul)",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-main-e5ee91c495de.webp",
    avatarLight:
      "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
    size: 15,
    profile: "ampoule-toolcase",
  },
  {
    name: "Unmeishi",
    avatar: "https://ui0arpl8sm.ufs.sh/f/WcRihRlPNO7qFWEsAbpUr.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-vnf2i5Gwoqzk_HCO6f_3w.png",
    size: 8,
    profile: "ceremonial-lantern",
  },
  {
    name: "Divine Unmeishi",
    avatar: "https://ui0arpl8sm.ufs.sh/f/_4klyO6uSAhyewLQ-6qYu.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-WATKlqdJAijW0gyXlgyqP.png",
    size: 8,
    profile: "ceremonial-lantern",
  },
  {
    name: "Terriator, Safe-mode",
    avatar:
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuPc3g1CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b",
    avatarLight:
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJrtvrVLqhuJPmdY8zI2ptZXAoEj1c6BMKvrQO",
    size: 8,
    profile: "head-hard",
  },
  {
    name: "Terriator, Turbo-mode",
    avatar:
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJh2nXBjMfUBdnwAX5LTajlNc4mrgzi0RJtqpM",
    avatarLight:
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJypy1jpukVH2MI5Lo4ehEfAXvZdcmtWqPg7rp",
    size: 9,
    profile: "head-hard",
  },
  {
    name: "Terriator, Blade-mode",
    avatar:
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ53hXBY797jl4ubX8xrRqTZasyMp2WA5eLGUP",
    avatarLight:
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJy2ME4mqukVH2MI5Lo4ehEfAXvZdcmtWqPg7r",
    size: 10,
    profile: "head-hard",
  },
  {
    name: "Spiral Saboteur",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-_YNqmh1xbL43c_aXS2ehP-main-a4e9eeeef4bb.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-_YNqmh1xbL43c_aXS2ehP-thumbnail-7461ed19aed9.png",
    size: 11,
    profile: "spiral-scout-wrap",
  },
  {
    name: "Spiral Scout",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-z-GRVaZZ6NG_FCig4UwhD-main-9230149bf0d5.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-z-GRVaZZ6NG_FCig4UwhD-thumbnail-97d536b171b2.png",
    size: 11,
    profile: "spiral-scout-wrap",
  },
  {
    name: "Spiral Dust Adept",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-0Jf6KNZgKQWtVGUzFkpnk-main-ad99cd83a31d.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-0Jf6KNZgKQWtVGUzFkpnk-thumbnail-9e12aa240a95.png",
    size: 12,
    profile: "spiral-scout-wrap",
  },
  {
    name: "Mara Vane",
    avatar: "https://ui0arpl8sm.ufs.sh/f/content-AIIydZ6pbGGpU1JTXPNRP-0.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-adG0NzQWm_h2PD5PQdNls.png",
    size: 9,
    profile: "long-sleeved-field-coat",
  },
  {
    name: "Haki",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-T7TYehJfXths45JKAutZe-main-05c6b2e5aa80.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-T7TYehJfXths45JKAutZe-thumbnail-99202f0704e9.png",
    size: 9,
    profile: "long-sleeved-field-wrap",
  },
  {
    name: "Sable Crow",
    avatar: "https://ui0arpl8sm.ufs.sh/f/content-L-g9faFE3GKLVRSs-LTid-0.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-Lx9kRwgV8kZZFQcG7AuyA.png",
    size: 9,
    profile: "long-sleeved-field-coat",
  },
  {
    name: "Old Ghost",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-g8l7lt-ua1ptrWvhqjrnl-main-7118349e6c67.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-g8l7lt-ua1ptrWvhqjrnl-thumbnail-965cf9a0101b.png",
    size: 8,
    profile: "open-travel-kimono",
  },
  {
    name: "The Count Unmasked",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-DzhOZMl_FOPwO8XzqsGhP-main-d0425a869eb2.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-DzhOZMl_FOPwO8XzqsGhP-thumbnail-4d987797f2da.png",
    size: 8,
    profile: "court-coat",
  },
  {
    name: "The Count",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-FhRaJlJJoBZgYeeqseBmz-main-5ff98cfc1881.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-FhRaJlJJoBZgYeeqseBmz-thumbnail-52bb524ddb76.png",
    size: 9,
    profile: "court-coat",
  },
] as const)(
  "fits the complete $name outfit from its portrait",
  ({ name, avatar, avatarLight, size, profile }) => {
    const look = resolveWorldActorAppearance({ isAi: true, avatar });
    if (!look) throw Error("Missing character outfit");
    const thumbnail = resolveWorldActorAppearance({ isAi: true, avatarLight });
    if (
      avatarLight ===
      "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp"
    ) {
      expect(thumbnail).toBeUndefined();
    } else {
      expect(thumbnail).toEqual(look);
    }
    const refs = fittedModelReferences(look, lookup);
    expect(refs?.size).toBe(size);
    if (profile === "ceremonial-lantern") {
      const robe = look.layers.find((layer) => layer.slot === "CHEST");
      const color = name === "Divine Unmeishi" ? "white" : "purple";
      expect(robe?.color).toBe(color);
      expect(robe?.materialColors?.cloth).toBe(color);
    }
    if (refs?.has("ceremonial-wrap")) {
      const robe = fitted["ceremonial-wrap"];
      const expected =
        profile === "echo-fan"
          ? robe.withEchoFan
          : profile === "ceremonial-lantern"
            ? robe.withRadiantWheel
            : robe.manifest;
      expect(refs.get("ceremonial-wrap")?.sha256).toBe(expected.sha256);
    }
    expect(refs?.get(profile)?.sha256).toBe(fitted[profile].manifest.sha256);
    expect(
      fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
    ).toEqual(refs);
    expect(
      fittedModelReferences(
        { ...look, body: look.body === "female" ? "male" : "female" },
        lookup,
      ),
    ).toBeUndefined();
    for (const layer of look.layers) {
      const remaining = fittedModelReferences(
        { ...look, layers: look.layers.filter((other) => other !== layer) },
        lookup,
      );
      // A garment set can also be complete without its optional weapon or sash.
      if (
        (name === "Sayo, Glasswright of the Stilling" && layer.profile === "sash") ||
        (name === "Terriator, Blade-mode" && layer.profile === "great-katana")
      ) {
        const withoutAccessory = new Map(refs);
        withoutAccessory.delete(layer.profile);
        expect(remaining).toEqual(withoutAccessory);
      } else {
        expect(remaining).toBeUndefined();
      }
      expect(
        fittedModelReferences(look, (id) =>
          id === layer.profile ? undefined : lookup(id),
        ),
      ).toBeUndefined();
    }
  },
);

it("fits the sash over the crossed robe only with a matching source", () => {
  const look = resolveWorldActorAppearance({
    isAi: true,
    avatar: "https://ui0arpl8sm.ufs.sh/f/0Skp5PQiFhTfLt6UNO9a0.webp",
  });
  if (!look) throw Error("Missing ceremonial outfit");
  expect(fittedModelReferences(look, lookup)?.get("sash")).toEqual(
    characterManifestReferenceValidator.parse(fitted.sash.withEchoFan),
  );
  expect(
    fittedModelReferences(look, (id) => (id === "sash" ? lookup("shirt") : lookup(id))),
  ).toBeUndefined();
});

it("keeps hand orientation and the wide sash together on the Keeper", () => {
  const look = resolveWorldActorAppearance({
    isAi: true,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-main-e5ee91c495de.webp",
  });
  if (!look) throw Error("Missing Keeper outfit");
  expect(fittedModelReferences(look, lookup)?.get("ragged-guard-sash")).toEqual(
    characterManifestReferenceValidator.parse(
      fitted["ragged-guard-sash"].withQuestTools,
    ),
  );
  for (const slot of ["HAND_1", "HAND_2"]) {
    const layers = look.layers.map((layer) =>
      layer.slot === slot ? { ...layer, mirror: !layer.mirror } : layer,
    );
    expect(fittedModelReferences({ ...look, layers }, lookup)).toBeUndefined();
    expect(
      fittedModelReferences(
        { ...look, layers: look.layers.filter((layer) => layer.slot !== slot) },
        lookup,
      ),
    ).toBeUndefined();
  }
});

it("keeps the extended idle and robe specific to the complete lantern outfit", () => {
  const look = resolveWorldActorAppearance({
    isAi: true,
    avatar: "https://ui0arpl8sm.ufs.sh/f/WcRihRlPNO7qFWEsAbpUr.webp",
  });
  if (!look) throw Error("Missing lantern outfit");
  const refs = fittedModelReferences(look, lookup);
  for (const id of [
    "body",
    "hair-wavy",
    "ceremonial-wrap",
    "loose-training-trousers",
  ] as const) {
    expect(refs?.get(id)).toEqual(
      characterManifestReferenceValidator.parse(fitted[id].withRadiantWheel),
    );
    expect(refs?.get(id)?.sha256).not.toBe(fitted[id].manifest.sha256);
  }
  const layers = look.layers.filter((layer) => layer.slot !== "HAND_2");
  expect(fittedModelReferences({ ...look, layers }, lookup)).toBeUndefined();
  expect(
    fittedModelReferences(look, (id) =>
      id === "radiant-wheel" ? lookup("shirt") : lookup(id),
    ),
  ).toBeUndefined();
});

it("fits the complete Academy outfit without accepting partial substitutions", () => {
  const selected = fittedModelReferences(LEMU_APPEARANCE, lookup);
  expect(selected?.size).toBe(LEMU_APPEARANCE.layers.length);
  expect(selected?.get("tactical-cuirass")?.sha256).toBe(
    fitted["tactical-cuirass"].manifest.sha256,
  );
  expect(selected?.get("hair-long")?.sha256).toBe(fitted["hair-long"].manifest.sha256);
  expect(
    fittedModelReferences(
      {
        ...LEMU_APPEARANCE,
        layers: LEMU_APPEARANCE.layers.filter((layer) => layer.slot !== "belt"),
      },
      lookup,
    ),
  ).toBeUndefined();
});

it.each(["Male", "Female"])(
  "keeps open-collar %s cuts clear of raised clothing",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender, attributes: ["Long Hair"] });
    expect(starter.layers.find((layer) => layer.slot === "hair")?.profile).toBe(
      "hair-long",
    );
    const jacket = { slot: "CHEST", profile: "rugged-flak-jacket", color: "blue" };
    const plate = { slot: "ITEM_1", profile: "plate", color: "black" };
    for (const piece of [jacket, plate]) {
      const refs = fittedModelReferences(withSpriteEquipment(starter, [piece]), lookup);
      expect(refs?.has(piece.profile)).toBe(true);
    }
    for (const pieces of [
      [plate, jacket],
      [jacket, plate],
    ]) {
      const refs = fittedModelReferences(withSpriteEquipment(starter, pieces), lookup);
      expect(refs?.get("plate")?.sha256).toBe(fitted.plate.overJacket.sha256);
      expect(refs?.get("hair-long")?.sha256).toBe(fitted["hair-long"].manifest.sha256);
      const short = resolveSpriteAppearance({ gender, attributes: ["Short Hair"] });
      expect(
        fittedModelReferences(withSpriteEquipment(short, pieces), lookup)?.get("plate")
          ?.sha256,
      ).toBe(fitted.plate.overJacket.sha256);
    }
    for (const profile of ["hair-long", "hair-low-spikes"] as const) {
      const look = {
        ...starter,
        layers: starter.layers.map((layer) =>
          layer.slot === "hair" ? { ...layer, profile } : layer,
        ),
      };
      expect(fittedModelReferences(look, lookup)?.get(profile)?.sha256).toBe(
        fitted[profile].manifest.sha256,
      );
      const cloak = withSpriteEquipment(look, [
        { slot: "CHEST", profile: "hooded-cloak", color: "black" },
      ]);
      const refs = fittedModelReferences(cloak, lookup);
      if (profile === "hair-long")
        expect(refs?.get(profile)?.sha256).toBe(
          fitted["hair-long"].withFoldedHood.sha256,
        );
      expect(refs?.get("hooded-cloak")?.sha256).toBe(
        fitted["hooded-cloak"].withLayeredHair.sha256,
      );
    }
  },
);

const expectChangedArtworkRejected = async (
  look: SpriteAppearance,
  profile: string,
) => {
  const revision = { ...lookup(profile)!, sha256: "d".repeat(64) };
  const changed = (id: string) => (id === profile ? revision : lookup(id));
  const model = nativeCharacterModel(profile);
  model.metadata.defaultColor = fitted[profile as keyof typeof fitted].defaultColor;
  const acquire = vi.spyOn(profiles, "acquireCharacterModelProfile").mockReturnValue({
    resource: Promise.resolve(model),
    release: vi.fn(),
  });
  try {
    expect(await resolveFittedOutfit(look, changed)).toBeUndefined();
    expect(acquire).toHaveBeenCalledWith(profile, revision);
  } finally {
    acquire.mockRestore();
  }
};

it.each(["sword", "katana", "whip", "sickle"] as const)(
  "uses the fitted %s handle on either canonical hand only for the matching design",
  async (profile) => {
    const starter = resolveSpriteAppearance({ gender: "Male" });
    expect(usesCanonicalHands(profile)).toBe(true);
    expect(fitted[profile].manifest.sha256).not.toBe(fitted[profile].source);
    for (const slot of ["HAND_1", "HAND_2"] as const) {
      const look = withSpriteEquipment(starter, [
        { slot, profile, color: "original", mirror: slot === "HAND_2" },
      ]);
      expect((await resolveFittedModelReferences(look, lookup))?.get(profile)).toEqual(
        characterManifestReferenceValidator.parse(fitted[profile].manifest),
      );
      await expectChangedArtworkRejected(look, profile);
    }
  },
);

it.each(["Male", "Female"])(
  "preserves reviewed rigid layers on the %s starter rig",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const accessories = Object.entries(fitted).flatMap(([profile, fit]) =>
      "starterSlots" in fit
        ? fit.starterSlots.map((slot) => ({ profile, fit, slot }))
        : [],
    );
    expect(accessories.length).toBeGreaterThan(0);
    for (const { profile, fit, slot } of accessories) {
      const layer = { profile, slot, color: "original" as const };
      const look = { ...starter, layers: [...starter.layers, layer] };
      expect(fittedModelReferences(look, lookup)?.get("body")?.sha256).toBe(
        fitted.body.manifest.sha256,
      );
      expect(
        (await resolveFittedModelReferences(look, lookup))?.get(profile)?.sha256,
      ).toBe(fit.manifest.sha256);
      await expectChangedArtworkRejected(look, profile);
      for (const invalid of [
        { ...layer, mirror: true },
        { ...layer, slot: "WAIST" },
      ]) {
        expect(
          fittedModelReferences(
            { ...look, layers: [...starter.layers, invalid] },
            lookup,
          ),
        ).toBeUndefined();
      }
    }
  },
);

it.each([
  {
    name: "Chunin Outlaw 1",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-kHYEy1VxYMXj6etdI0LUW-main-31b8c51c1a04.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-kHYEy1VxYMXj6etdI0LUW-thumbnail-8f0fdf671bd2.png",
    layers: 11,
  },
  {
    name: "Chunin Outlaw 2",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-oLHZBrmZhEg2qpchCblNw-main-31b8c51c1a04.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-oLHZBrmZhEg2qpchCblNw-thumbnail-8f0fdf671bd2.png",
    layers: 11,
  },
  {
    name: "Mizu no Seirei",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-71AN-IjKcA8FrjirWLyDY-main-e04323156f1a.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-71AN-IjKcA8FrjirWLyDY-thumbnail-d489f42a7ebf.png",
    layers: 7,
  },
  {
    name: "Ravena Bloodsilk",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Vg5Tqp6mBvOJsm5zPMpdv-main-6727156fd8c8.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Vg5Tqp6mBvOJsm5zPMpdv-thumbnail-9fe48d3fa557.png",
    layers: 12,
  },
  {
    name: "Kaze no Seirei",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-SAZrjNFK30GatL9QsPZlN-main-4266bd4afe06.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-SAZrjNFK30GatL9QsPZlN-thumbnail-acd4b8defa12.png",
    layers: 9,
  },
])(
  "keeps the complete $name outfit across both portrait sizes",
  ({ avatar, avatarLight, layers }) => {
    const look = resolveWorldActorAppearance({ isAi: true, avatar });
    if (!look) throw Error("Missing portrait outfit");
    expect(resolveWorldActorAppearance({ isAi: true, avatarLight })).toEqual(look);
    expect(look.layers).toHaveLength(layers);
    expect(fittedModelReferences(look, lookup)?.size).toBe(layers);
    expect(
      fittedModelReferences(
        { ...look, layers: look.layers.filter((layer) => layer.slot !== "CHEST") },
        lookup,
      ),
    ).toBeUndefined();
  },
);

it.each([
  {
    name: "Stern Captain",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-QY69h271Nx9uHrBeR6jwW-main-b2d624ff6f62.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-6gg4LB4ngFIUeddXEl9nP.png",
    thumb: true,
  },
  {
    name: "Crown Runner",
    avatar: "https://ui0arpl8sm.ufs.sh/f/MF86Oy_bOE3NZUQauinAm.webp",
    avatarLight:
      "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
    thumb: false,
  },
  {
    name: "Bilge Pump Hand",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-d6g0mOM7RBSsYI1hrUVT9-main-ae7a2d4e4029.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-5SHaomx0z1qE9gQler2UN.png",
    thumb: true,
  },
  {
    name: "Mira Kagetsu",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-V2qtmcqQ7encMGIbay1TS-main-bd36ddc3bbe7.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-V2qtmcqQ7encMGIbay1TS-thumbnail-963eacc528a8.png",
    thumb: true,
  },
])(
  "matches the $name outfit without claiming shared thumbnails",
  ({ avatar, avatarLight, thumb }) => {
    const look = resolveWorldActorAppearance({ isAi: true, avatar });
    if (!look) throw Error("Missing encounter outfit");
    const alternate = resolveWorldActorAppearance({ isAi: true, avatarLight });
    if (thumb) expect(alternate).toEqual(look);
    else expect(alternate).toBeFalsy();
    const refs = fittedModelReferences(look, lookup);
    expect(refs?.size).toBe(new Set(look.layers.map((l) => l.profile)).size);
    for (const layer of look.layers) expect(refs?.has(layer.profile)).toBe(true);
    expect(
      fittedModelReferences(
        { ...look, layers: look.layers.filter((layer) => layer.slot !== "CHEST") },
        lookup,
      ),
    ).toBeUndefined();
  },
);

it.each([
  {
    name: "Unmarked Blade",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-JBTjl1mvOWRfTPX0Igj03-main-d255a2fffa3a.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-JBTjl1mvOWRfTPX0Igj03-thumbnail-4db30c39b6e3.png",
    thumb: true,
  },
  {
    name: "Ninjutsu Specialist",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ZokDoe5lurxifxdivMmPE-main-40774f74fd50.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ZokDoe5lurxifxdivMmPE-thumbnail-5e43ffbbef67.png",
    thumb: true,
  },
  {
    name: "Mermaid Jade",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RPyVKLWMVYK6nkznxkJas-main-772821913a45.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RPyVKLWMVYK6nkznxkJas-thumbnail-224a77740a5b.png",
    thumb: true,
  },
  {
    name: "Water Grunt #1",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-f8F9ZRiwifvb5qkFVXW0W-main-d5db3c80aea1.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-f8F9ZRiwifvb5qkFVXW0W-thumbnail-a491bce6d674.png",
    thumb: true,
  },
  {
    name: "Moon Shrine Guardian",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-A65jEDcPuAXRGryWd6_05-main-7d6a53e18c41.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-A65jEDcPuAXRGryWd6_05-thumbnail-97139251fd42.png",
    thumb: true,
  },
  {
    name: "Vaultshade Guard",
    avatar: "https://ui0arpl8sm.ufs.sh/f/Y9Fl-qUUSb6HJWuOlHDUx.png",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6Epsi6Q6XFmZi2XnV2EUg-thumbnail-f5af92f09187.png",
    thumb: true,
  },
  {
    name: "Samurai Guard",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-LmDfPrPIIJY-f9hzv7IJE-main-4e5cb7f3ea34.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-LmDfPrPIIJY-f9hzv7IJE-thumbnail-50526a6e56e2.png",
    thumb: true,
  },
  {
    name: "ANBU Member Mot-Zoella",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ZBIkFSPX25psvyIS2Is_y-main-b29d27c797e0.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ZBIkFSPX25psvyIS2Is_y-thumbnail-8053c06f190d.png",
    thumb: true,
  },
  {
    name: "Furuki no Seirei",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Zp0PnhIagkMf-2jyi5NbB-main-60e8e9dfeb26.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Zp0PnhIagkMf-2jyi5NbB-thumbnail-b27a67291358.png",
    thumb: true,
  },
  {
    name: "Masked Chunin",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-7oiYCe2ls73QiFhQVRnEf-main-fe5b2d202b62.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-7oiYCe2ls73QiFhQVRnEf-thumbnail-53ae8a99c088.png",
    thumb: false,
  },
  {
    name: "Faceless Blade",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-SJs7nn-cUwy-VtLt_vMwC-main-1ce543afc1c1.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-SJs7nn-cUwy-VtLt_vMwC-thumbnail-079d5f7ad07d.png",
    thumb: true,
  },
  {
    name: "Faceless Shadow",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2ZF5jMvECgiNBgrr4icqk-main-bed7ec52b7fd.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2ZF5jMvECgiNBgrr4icqk-thumbnail-11412b99be5b.png",
    thumb: true,
  },
  {
    name: "Fire Grunt 1",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-3K5S1f3bguURTXtIArEkD-main-3d4685f5ea89.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-3K5S1f3bguURTXtIArEkD-thumbnail-f25ea719a7cf.png",
    thumb: true,
  },
  {
    name: "Faceless Stray",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-rKWmoT0Ez1q4r8jEqprWP-main-648922cea9c5.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-rKWmoT0Ez1q4r8jEqprWP-thumbnail-ade046c3a5ce.png",
    thumb: true,
  },
  {
    name: "Thorn Bounty Hunter",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3LRn9KO0o17R4ojbzvifJ-main-8778f57b8a4f.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3LRn9KO0o17R4ojbzvifJ-thumbnail-c70c7469c043.png",
    thumb: true,
  },
  {
    name: "Brigg Tusk",
    avatar: "https://ui0arpl8sm.ufs.sh/f/content-pIFYUPRaHCsD0ZWO4Kybu-0.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-tdAPtqoF4bdYxk3jfh6Gb.png",
    thumb: true,
  },
  {
    name: "Yara Reed",
    avatar: "https://ui0arpl8sm.ufs.sh/f/content-K3PiEiOZOkYKFCwVtHhT3-0.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-HC7ILE4Kl0gbYMuvaC5CW.png",
    thumb: true,
  },
])("fits the complete $name encounter outfit", (encounter) => {
  const { name, avatar, avatarLight, thumb } = encounter;
  const look = resolveWorldActorAppearance({ isAi: true, avatar });
  if (!look) throw Error("Missing encounter outfit");
  const alternate = resolveWorldActorAppearance({ isAi: true, avatarLight });
  if (thumb) expect(alternate).toEqual(look);
  else expect(alternate).toBeFalsy();
  const refs = fittedModelReferences(look, lookup);
  if (name.startsWith("Faceless ")) {
    for (const id of ["rounded-hood", "smooth-face-mask"] as const) {
      expect(refs?.get(id)?.sha256).toBe(fitted[id].withSlitVisor.sha256);
    }
  }
  if (name === "Yara Reed") {
    expect(refs?.get("rounded-hood")?.sha256).toBe(
      fitted["rounded-hood"].manifest.sha256,
    );
  }
  expect(refs?.size).toBe(new Set(look.layers.map((l) => l.profile)).size);
  for (const layer of look.layers) {
    expect(refs?.has(layer.profile)).toBe(true);
    const layers = look.layers.filter((other) => other !== layer);
    expect(fittedModelReferences({ ...look, layers }, lookup)).toBeUndefined();
  }
});

it.each([
  {
    name: "Yokuboshi",
    avatar: "https://ui0arpl8sm.ufs.sh/f/55Uzobts_jcI-H_opXvbX.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-VY33_-DAeQhIm9c6plf0e.png",
  },
  {
    name: "Divine Yokuboshi",
    avatar: "https://ui0arpl8sm.ufs.sh/f/4c0hmOGMzteoNyfD8d6hw.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-tfTlwP-UZwRrJp4MCDl1o.png",
  },
])(
  "keeps the ceremonial plate and robe paired for $name",
  ({ avatar, avatarLight }) => {
    const look = resolveWorldActorAppearance({ isAi: true, avatar });
    if (!look) throw Error("Missing ceremonial outfit");
    expect(resolveWorldActorAppearance({ isAi: true, avatarLight })).toEqual(look);
    const refs = fittedModelReferences(look, lookup);
    for (const id of ["ceremonial-wrap", "close-segmented-armour"] as const) {
      expect(refs?.get(id)).toEqual(
        characterManifestReferenceValidator.parse(fitted[id].withCeremonialPlate),
      );
      expect(refs?.get(id)?.sha256).not.toBe(fitted[id].manifest.sha256);
    }
    const layers = look.layers.filter((layer) => layer.slot !== "PLATE");
    expect(fittedModelReferences({ ...look, layers }, lookup)).toBeUndefined();
    expect(
      fittedModelReferences(look, (id) =>
        id === "close-segmented-armour" ? lookup("shirt") : lookup(id),
      ),
    ).toBeUndefined();
  },
);

it.each(["Male", "Female"])(
  "matches the complete %s leather set with both trouser slots",
  (gender) => {
    const equipment = [
      { slot: "CHEST", profile: "leather", color: "brown" },
      { slot: "FEET", profile: "boots", color: "brown" },
      { slot: "HAND_1", profile: "armarmour", color: "gold" },
      { slot: "HAND_2", profile: "katana", color: "blue", mirror: true },
      { slot: "HEAD", profile: "headband", color: "black" },
      { slot: "ITEM_1", profile: "mask", color: "red" },
      { slot: "KEYSTONE", profile: "necklace", color: "red" },
      { slot: "LEGS", profile: "pants", color: "black" },
      { slot: "WAIST", profile: "belt", color: "brown" },
    ];
    const look = withSpriteEquipment(resolveSpriteAppearance({ gender }), equipment);
    expect(fittedModelReferences(look, lookup)?.get("leather")?.sha256).toBe(
      fitted.leather.manifest.sha256,
    );
    const layers = look.layers.filter((layer) => layer.slot !== "LEGS");
    expect(fittedModelReferences({ ...look, layers }, lookup)).toBeUndefined();
  },
);

it.each(["Male", "Female"])(
  "keeps the %s fitted head when bald or wearing facial hair",
  (gender) => {
    const head = gender === "Male" ? "head-hard" : "head-soft";
    for (const attributes of [[], ["Full Beard"], ["Stubble"]]) {
      const bare = resolveSpriteAppearance({
        gender,
        attributes: ["Bald", ...attributes],
      });
      const normal = resolveSpriteAppearance({ gender, attributes });
      const refs = fittedModelReferences(bare, lookup);
      expect(refs?.get(head)?.sha256).toBe(fitted[head].withoutHair.sha256);
      expect(fittedModelReferences(normal, lookup)?.get(head)?.sha256).toBe(
        fitted[head].manifest.sha256,
      );
      if (attributes.includes("Full Beard"))
        expect(refs?.get("beard-full")?.sha256).toBe(
          fitted["beard-full"].withOpenCollar.sha256,
        );
      if (attributes.includes("Stubble"))
        expect(refs?.get("beard-stubble")?.sha256).toBe(
          fitted["beard-stubble"].manifest.sha256,
        );
      const hooded = fittedModelReferences(
        withSpriteEquipment(bare, [{ slot: "HEAD", profile: "hood", color: "black" }]),
        lookup,
      );
      if (attributes.length) expect(hooded).toBeUndefined();
      else expect(hooded?.get(head)).toEqual(refs?.get(head));
      if (attributes.length) {
        for (const look of [normal, bare]) {
          const masked = withSpriteEquipment(look, [
            { slot: "HEAD", profile: "mask", color: "black" },
          ]);
          expect(fittedModelReferences(masked, lookup)?.get(head)).toEqual(
            fittedModelReferences(look, lookup)?.get(head),
          );
          expect(
            fittedModelReferences(masked, (id) =>
              id.startsWith("beard-") ? null : lookup(id),
            ),
          ).toBeUndefined();
        }
        expect(
          fittedModelReferences(bare, (id) =>
            id.startsWith("beard-") ? null : lookup(id),
          ),
        ).toBeUndefined();
      }
    }
  },
);

it.each(["Male", "Female"])(
  "keeps the %s sash below the jacket pockets in every equip order",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const jacket = { slot: "CHEST", profile: "rugged-flak-jacket", color: "black" };
    const plate = { slot: "ITEM_1", profile: "plate", color: "gray" };
    const sash = { slot: "WAIST", profile: "sash", color: "red" };
    for (const order of [
      [jacket, plate, sash],
      [plate, sash, jacket],
      [sash, jacket, plate],
    ]) {
      for (const layers of [order, [...order].reverse()]) {
        const look = withSpriteEquipment(starter, layers);
        const refs = fittedModelReferences(look, lookup);
        expect(refs?.get("sash")?.sha256).toBe(fitted.sash.underPockets.sha256);
        expect(refs?.get("plate")?.sha256).toBe(fitted.plate.overJacket.sha256);
        expect(
          fittedModelReferences(look, (id) =>
            id === "sash" ? lookup("shirt") : lookup(id),
          ),
        ).toBeUndefined();
        expect(
          fittedModelReferences(
            withSpriteEquipment(starter, [
              ...layers,
              { slot: "ITEM_2", profile: "beads", color: "red" },
            ]),
            lookup,
          ),
        ).toBeUndefined();
      }
    }
  },
);

it.each(["Male", "Female"])(
  "fits paired %s arm garments in either inventory hand without changing the sleeve cut",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const jacket = { slot: "CHEST", profile: "rugged-flak-jacket", color: "blue" };
    for (const profile of ["armarmour", "gloves"]) {
      const item = { slot: "ITEM_1", profile, color: "brown" };
      const expected = fittedModelReferences(
        withSpriteEquipment(starter, [jacket, item]),
        lookup,
      );
      expect(expected?.has(profile)).toBe(true);
      for (const glove of [
        { ...item, slot: "HAND_1", mirror: false },
        { ...item, slot: "HAND_2", mirror: true },
      ]) {
        const look = withSpriteEquipment(starter, [jacket, glove]);
        expect(fittedModelReferences(look, lookup)).toEqual(expected);
        expect(await resolveFittedModelReferences(look, lookup)).toEqual(expected);
        expect(
          fittedModelReferences(withSpriteEquipment(starter, [glove, jacket]), lookup),
        ).toEqual(expected);
        expect(
          fittedModelReferences(look, (id) =>
            id === profile ? lookup("shirt") : lookup(id),
          ),
        ).toBeUndefined();
        expect(
          fittedModelReferences(
            withSpriteEquipment(starter, [{ ...glove, mirror: !glove.mirror }]),
            lookup,
          ),
        ).toBeUndefined();
        expect(
          fittedModelReferences(withSpriteEquipment(starter, [glove, item]), lookup),
        ).toBeUndefined();
      }
    }
  },
);

it.each(["Male", "Female"])(
  "uses the same %s face fit for masks worn in any inventory accessory slot",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender, attributes: ["Full Beard"] });
    const mask = { slot: "KEYSTONE", profile: "mask", color: "black" };
    const hood = { slot: "HEAD", profile: "hood", color: "blue" };
    const wear = (slot: string) =>
      withSpriteEquipment(starter, [hood, { ...mask, slot }]);
    const expected = fittedModelReferences(wear("KEYSTONE"), lookup);
    expect(expected?.get("mask")?.sha256).toBe(fitted.mask.manifest.sha256);
    for (let i = 1; i <= 6; i++) {
      const outfit = wear(`ITEM_${i}`);
      expect(fittedModelReferences(outfit, lookup)).toEqual(expected);
      expect(await resolveFittedModelReferences(outfit, lookup)).toEqual(expected);
    }
    for (const slot of ["ITEM_0", "ITEM_7", "wardrobe-arms-lower"]) {
      expect(fittedModelReferences(wear(slot), lookup)).toBeUndefined();
    }
    const duplicate = withSpriteEquipment(starter, [mask, { ...mask, slot: "ITEM_1" }]);
    expect(fittedModelReferences(duplicate, lookup)).toBeUndefined();
  },
);

it.each(["Male", "Female"])(
  "folds the %s cloak under the hood wrap in either accessory order",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    for (const profile of ["hood", "hood-horned"]) {
      for (const slot of ["CHEST", "ITEM_1"]) {
        for (const scarfSlot of ["WAIST", slot === "CHEST" ? "ITEM_1" : "ITEM_2"]) {
          const layers = [
            { slot: "HEAD", profile, color: "gray" },
            { slot, profile: "hooded-cloak", color: "black" },
            { slot: scarfSlot, profile: "scarf", color: "red" },
          ];
          for (const order of [layers, [...layers].reverse()]) {
            const refs = fittedModelReferences(
              withSpriteEquipment(starter, order),
              lookup,
            );
            expect(refs?.get("scarf")?.sha256).toBe(fitted.scarf.aroundHood.sha256);
            expect(refs?.get("hooded-cloak")?.sha256).toBe(
              fitted["hooded-cloak"].withLowRim.sha256,
            );
          }
        }
      }
    }
  },
);

it.each(["Male", "Female"])(
  "retains the %s hood wrap when a mask is equipped",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    for (const profile of ["hood", "hood-horned"]) {
      const layers = [
        { slot: "HEAD", profile, color: "gray" },
        { slot: "ITEM_1", profile: "scarf", color: "blue" },
        { slot: "KEYSTONE", profile: "mask", color: "black" },
      ];
      for (const order of [layers, [...layers].reverse()]) {
        const refs = fittedModelReferences(withSpriteEquipment(starter, order), lookup);
        expect(refs?.get("scarf")?.sha256).toBe(fitted.scarf.aroundHood.sha256);
      }
    }
  },
);

it.each([
  {
    name: "Suna no Seirei",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-yWmaHQTYMsvqZpChkoqKz-main-f20427d3ec7c.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-yWmaHQTYMsvqZpChkoqKz-thumbnail-a12930fa76db.png",
  },
  {
    name: "Shoal Wayfinder",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-v7T9_XdGMfP46em0dPuBc-main-84598d9f5e8a.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-8MCW9gZoRzC_oTI7nrWPK.png",
  },
  {
    name: "Faded Oathkeeper",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-0PZU_FvlbM3ErYGlD5r56-main-e3de85db0334.webp",
    avatarLight:
      "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
  },
  {
    name: "Foundry Warden",
    avatar: "https://ui0arpl8sm.ufs.sh/f/lzAi8J-6y6bxAPPyL3POX.webp",
    avatarLight:
      "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
  },
  {
    name: "Crown Lancer",
    avatar: "https://ui0arpl8sm.ufs.sh/f/Cw4oE45NzqUlaD620cJNL.webp",
    avatarLight:
      "https://uploadthing.b-cdn.net/f/630cf6e7-c152-4dea-a3ff-821de76d7f5a_default.webp",
  },
  {
    name: "Thorn Ambush Captain",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6BeNEyxNcPhqcQL3q1KUM-main-8f535110b122.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6BeNEyxNcPhqcQL3q1KUM-thumbnail-4c6052a890e8.png",
  },
  {
    name: "Unmarked Stray",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-bCTTWqMLn_clRjR21aB2N-main-026fa96d4dcf.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-bCTTWqMLn_clRjR21aB2N-thumbnail-9f0e325d50e3.png",
  },
  {
    name: "Subaku Demon Priest",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzWyyfGIFZQxhTPKCRS8zq7UrL0mGONAeDwiMv",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-aE4r5vDvxBbeLpA3xwjzH.png",
  },
  {
    name: "The Cellar Warden",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-h51B5byN5pAWS3BOososr-main-335608aa1d58.webp",
    avatarLight:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-h51B5byN5pAWS3BOososr-thumbnail-8d27b82e197a.png",
  },
  {
    name: "Divine Shishi",
    avatar: "https://ui0arpl8sm.ufs.sh/f/bn0WSLZhQDTiNPWveEtmy.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-1HyvJfydYtxpJALCz7DWC.png",
  },
  {
    name: "Shishi, God of Death",
    avatar: "https://ui0arpl8sm.ufs.sh/f/m-Dl27oHF1rtNlyAm-dv6.webp",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-3HSEIuoWRX10JnUkvXvkT.png",
  },
])(
  "fits $name only as a complete registered outfit",
  ({ name, avatar, avatarLight }) => {
    const look = resolveWorldActorAppearance({ isAi: true, avatar, avatarLight });
    if (!look) throw Error("Missing registered outfit");
    const refs = fittedModelReferences(look, lookup);
    if (name === "Unmarked Stray") {
      expect(refs?.get("ragged-wrap-tunic")?.sha256).toBe(
        fitted["ragged-wrap-tunic"].withWristWraps.sha256,
      );
    }
    if (name === "Divine Shishi") {
      expect(refs?.get("ragged-serpent-cloak")?.sha256).toBe(
        fitted["ragged-serpent-cloak"].withBlossomWheel.sha256,
      );
    }
    expect(refs?.size).toBe(new Set(look.layers.map((l) => l.profile)).size);
    for (const { profile } of look.layers) {
      expect(refs?.has(profile)).toBe(true);
      expect(
        fittedModelReferences(look, (id) => (id === profile ? undefined : lookup(id))),
      ).toBeUndefined();
    }
    expect(
      fittedModelReferences(
        { ...look, layers: look.layers.filter((layer) => layer.slot !== "CHEST") },
        lookup,
      ),
    ).toBeUndefined();
  },
);

it.each([
  {
    name: "Bell-Rope Watcher",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzSY3jFepB7yrNdheGvWMsw2EaIALx4VXF1g9i",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-nDIJxU-jt2-Lk-TQTYvpQ.png",
    size: 15,
    chest: "sleeved-segmented-cuirass",
    trim: "gold",
  },
  {
    name: "Storm Bell Enforcer",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIz5SCBhbNk4sAT0ftkQShaR5EpVFJWLueXM6co",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-n_jm5C7aBj8zPKL7mLOdH.png",
    size: 10,
    chest: "long-sleeved-field-coat",
    trim: "gold",
  },
  {
    name: "Stormbell Monk",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIz9qKCSKft6zkoaRDLdSZETu5XYg9icKxsqHCr",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-1ZwX3xU41RATMOwqYpdjj.png",
    size: 9,
    chest: "long-sleeved-field-coat",
    trim: "gold",
  },
  {
    name: "Chain Sentinel",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzkV6UXfgTEWCgRcq1QomvB3suLUXxZJ6AS4YV",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-NZxdfg3dQsjke1VcB_WeO.png",
    size: 14,
    chest: "lapped-guard-cuirass",
    trim: "gold",
  },
  {
    name: "Subaku Grunt",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzvJX2TOpNygIu7Th3qVZKAacOMpJ5F2wXEs9Y",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-qe5Vw6kOfRRGWNQL2Cz_K.png",
    size: 11,
    chest: "ceremonial-wrap",
    trim: "red",
  },
] as const)(
  "fits $name from either portrait and preserves the outfit trim",
  ({ avatar, avatarLight, size, chest, trim }) => {
    const look = resolveWorldActorAppearance({ isAi: true, avatar });
    if (!look) throw Error("Missing character outfit");
    expect(resolveWorldActorAppearance({ isAi: true, avatarLight })).toEqual(look);
    expect(look.layers.find((layer) => layer.slot === "CHEST")).toMatchObject({
      profile: chest,
      materialColors: { trim },
    });
    const refs = fittedModelReferences(look, lookup);
    expect(refs?.size).toBe(size);
    expect(
      fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
    ).toEqual(refs);
    expect(
      fittedModelReferences(look, (id) => (id === chest ? undefined : lookup(id))),
    ).toBeUndefined();
  },
);

it.each([
  {
    name: "Subaku Winged Captain",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzI4NzwoWapNFT9HeqgUu06JYilDnsxAOzKyMP",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-x1spkvyIiDRxzOWxCBoYP.png",
    winged: true,
  },
  {
    name: "Subaku Winged Guards",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzYgvrUH2GHZw2YIqSyaCdpTEFhxRcj56gLfio",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-SrvRcEVMH6svvTgIbjmym.png",
    winged: true,
  },
  {
    name: "Subaku Demon Lord",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzUFrFaF4tgG54rhZmyW79QeA2jMJuavVRloUz",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-gY-kUz6TYrD0FG-_djmz0.png",
    winged: false,
  },
  {
    name: "Abbot of the Broken Sky",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIztTu3cUzGhyvTwHIbs5xCj3PVfDMUm2z4pn6u",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-Z1xeJ3ni0MwFemZSgh2ls.png",
    winged: false,
  },
] as const)(
  "selects the fitted cloak for $name from either portrait",
  ({ avatar, avatarLight, winged }) => {
    const look = resolveWorldActorAppearance({ isAi: true, avatar });
    if (!look) throw Error("Missing guard outfit");
    expect(resolveWorldActorAppearance({ isAi: true, avatarLight })).toEqual(look);
    const profile = "ragged-serpent-cloak";
    if (!winged) {
      const cropped = {
        ...look,
        layers: look.layers.filter((layer) => layer.slot !== "hair"),
      };
      expect(fittedModelReferences(cropped, lookup)?.get(profile)?.sha256).not.toBe(
        fitted[profile].withFoldedWings.sha256,
      );
    }
    const cloak = fitted[profile];
    const expected = winged ? cloak.withFoldedWings : cloak.manifest;
    const refs = fittedModelReferences(look, lookup);
    expect(refs?.size).toBe(look.layers.length);
    expect(refs?.get(profile)).toEqual(
      characterManifestReferenceValidator.parse(expected),
    );
    expect(
      fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
    ).toEqual(refs);
    expect(
      fittedModelReferences(look, (id) => (id === profile ? undefined : lookup(id))),
    ).toBeUndefined();
  },
);

it.each([
  {
    name: "Gale Step Acolyte",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzEuOg3K7jK2JvnHgLOldXB4NmbqQcF6a89ZUi",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-vJjYe5m8ZkxtP0OQ9ymBR.png",
    metal: "brown",
  },
  {
    name: "Thunder Disciple",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzedn8ox9S8VReqhaitN7XMmEsl9YOz6rxW2kD",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-3ZHJFT9WSzbgKEm2CXmQV.png",
    metal: "gold",
  },
] as const)(
  "fits the wrapped sleeves and open skirt for $name",
  ({ avatar, avatarLight, metal }) => {
    const look = resolveWorldActorAppearance({ isAi: true, avatar });
    if (!look) throw Error("Missing acolyte outfit");
    expect(resolveWorldActorAppearance({ isAi: true, avatarLight })).toEqual(look);
    expect(look.layers.find((l) => l.profile === "beads")?.materialColors?.metal).toBe(
      metal,
    );
    const refs = fittedModelReferences(look, lookup);
    expect(refs?.size).toBe(look.layers.length);
    expect(refs?.get("open-travel-kimono")?.sha256).toBe(
      fitted["open-travel-kimono"].withWristWraps.sha256,
    );
    expect(refs?.get("loose-training-trousers")?.sha256).toBe(
      fitted["loose-training-trousers"].underTravelKimono.sha256,
    );
    expect(refs?.get("sash")?.sha256).toBe(fitted.sash.overArmor.sha256);
    expect(
      fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
    ).toEqual(refs);
    expect(
      fittedModelReferences(look, (id) =>
        id === "cloth-wrist-wraps" ? undefined : lookup(id),
      ),
    ).toBeUndefined();
  },
);

it.each([
  {
    name: "Subaku Prince",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzT6SrXREUitJKAXwp5ZWhojMyv4gO2kaPrdYn",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-xTNHMGxI5PzIP7vVWd_OO.png",
    scarf: false,
  },
  {
    name: "Subaku Princess",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzezoMaEw9S8VReqhaitN7XMmEsl9YOz6rxW2k",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-oInW9JfXFgmP3YVdxnS4x.png",
    scarf: false,
  },
  {
    name: "Subaku Guard",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzM4sGF31cLXcweuU7CfBRq2T3S1iWhVAz8Glb",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-YHxwGb2kk9iQNT3YabF9w.png",
    scarf: false,
  },
  {
    name: "Subaku General",
    avatar:
      "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzjXr8HCImc39ZTe6WMYKBx5v7QSbuFdLykit8",
    avatarLight: "https://ui0arpl8sm.ufs.sh/f/thumbnail-LIabS-_RELg6xbneXMrnj.png",
    scarf: true,
  },
] as const)(
  "fits the raised collar and long hair for $name",
  ({ avatar, avatarLight, scarf }) => {
    const look = resolveWorldActorAppearance({ isAi: true, avatar });
    if (!look) throw Error("Missing court outfit");
    expect(resolveWorldActorAppearance({ isAi: true, avatarLight })).toEqual(look);
    const refs = fittedModelReferences(look, lookup);
    expect(new Set(refs?.keys())).toEqual(
      new Set(look.layers.map(({ profile }) => profile)),
    );
    expect(refs?.get("ragged-serpent-cloak")?.sha256).toBe(
      fitted["ragged-serpent-cloak"].withRaisedCollar.sha256,
    );
    expect(refs?.get("pact-horns")?.sha256).toBe(
      fitted["pact-horns"].withLongHair.sha256,
    );
    expect(refs?.get("long-field-scarf")?.sha256).toBe(
      scarf ? fitted["long-field-scarf"].underCloak.sha256 : undefined,
    );
    expect(
      fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
    ).toEqual(refs);
    expect(
      fittedModelReferences(look, (id) =>
        id === "hair-long" ? undefined : lookup(id),
      ),
    ).toBeUndefined();
  },
);

it.each(["Male", "Female"])(
  "tucks the %s scarf inside a compatible collar when the face or head is covered",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const scarf = { slot: "ITEM_1", profile: "scarf", color: "red" };
    for (const [top, profile] of [
      ["plate", "mask"],
      ["rugged-flak-jacket", "mask"],
      ["rugged-flak-jacket", "wide-hat"],
      ["rugged-flak-jacket", "hood"],
      ["rugged-flak-jacket", "hood-horned"],
      ["rugged-flak-jacket", "piercing"],
      ["hooded-cloak", "piercing"],
      ["kitsune-armor", "hood"],
      ["plate", "hood-horned"],
    ] as const) {
      const collar = { slot: "CHEST", profile: top, color: "gray" };
      const accessory = {
        slot: profile === "piercing" ? "KEYSTONE" : "HEAD",
        profile,
        color: "black",
      };
      for (const order of [
        [collar, scarf, accessory],
        [accessory, scarf, collar],
      ]) {
        const outfit = withSpriteEquipment(starter, order);
        const refs = fittedModelReferences(outfit, lookup);
        expect(refs?.get("scarf")?.sha256).toBe(fitted.scarf.withHeadwear.sha256);
        expect(await resolveFittedModelReferences(outfit, lookup)).toEqual(refs);
        expect(
          fittedModelReferences(outfit, (id) =>
            id === top ? lookup("shirt") : lookup(id),
          ),
        ).toBeUndefined();
      }
    }
    for (const profile of ["hood", "hood-horned"]) {
      const outfit = withSpriteEquipment(starter, [
        scarf,
        { slot: "CHEST", profile: "robe", color: "gray" },
        { slot: "HEAD", profile, color: "black" },
      ]);
      const refs = fittedModelReferences(outfit, lookup);
      expect(refs?.get("scarf")?.sha256).toBe(fitted.scarf.aroundHood.sha256);
      expect(await resolveFittedModelReferences(outfit, lookup)).toEqual(refs);
    }
  },
);

it.each(["Male", "Female"])(
  "uses the published %s custom hair palette only while a fitted fringe replaces the locks",
  async (gender) => {
    const starter = resolveSpriteAppearance({
      gender,
      attributes: ["Blue Hair"],
    });
    const custom = {
      ...starter,
      layers: starter.layers.map((layer) =>
        layer.slot === "hair" ? { ...layer, profile: "custom-hair" } : layer,
      ),
    };
    const customHair = lookup("hair-short")!;
    const published = (id: string) => (id === "custom-hair" ? customHair : lookup(id));
    expect(fittedModelReferences(custom, published)).toBeUndefined();
    for (const profile of [
      "hood",
      "hood-horned",
      "wide-hat",
      "helmet-horned",
      "ce0mFLGVHWramfRoOzc-g",
      "H910LySdhM5FzVjAiMOo-",
    ]) {
      const covered = withSpriteEquipment(custom, [
        { slot: "HEAD", profile, color: "black" },
      ]);
      const refs = fittedModelReferences(covered, published);
      expect(refs?.get("custom-hair")).toEqual(customHair);
      expect(await resolveFittedModelReferences(covered, published)).toEqual(refs);
      expect(fittedModelReferences(covered, lookup)).toBeUndefined();
      expect(
        await resolveFittedModelReferences(covered, (id) =>
          id === "custom-hair" ? lookup("shirt") : lookup(id),
        ),
      ).toBeUndefined();
      expect(
        fittedModelReferences(covered, (id) =>
          id === profile ? lookup("shirt") : published(id),
        ),
      ).toBeUndefined();
    }
  },
);

it.each(["Male", "Female"])(
  "keeps %s tied hair clear of collars and selects the covered style under a hood",
  async (gender) => {
    for (const [trait, hair] of [
      ["Tied Hair", "hair-tied"],
      ["Topknot", "hair-topknot"],
      ["Low Ponytail", "hairstyle-17b4801af2"],
    ] as const) {
      const starter = resolveSpriteAppearance({
        gender,
        attributes: [trait, "Blue Hair"],
      });
      const saved = structuredClone(starter);
      const shirt = fittedModelReferences(starter, lookup);
      expect(shirt?.get(hair)?.sha256).toBe(fitted[hair].aboveCollar.sha256);
      const robe = { slot: "CHEST", profile: "robe", color: "gray" };
      const pendant = { slot: "ITEM_1", profile: "necklace", color: "gold" };
      const ring = { slot: "KEYSTONE", profile: "ring", color: "gold" };
      for (const layers of [
        [robe, pendant, ring],
        [ring, pendant, robe],
      ]) {
        const look = withSpriteEquipment(starter, layers);
        const refs = fittedModelReferences(look, lookup);
        expect(refs?.get(hair)?.sha256).toBe(fitted[hair].aboveCollar.sha256);
        expect(await resolveFittedModelReferences(look, lookup)).toEqual(refs);
        expect(
          fittedModelReferences(look, (id) =>
            id === hair ? lookup("shirt") : lookup(id),
          ),
        ).toBeUndefined();
      }
      const covered = withSpriteEquipment(starter, [
        { slot: "HEAD", profile: "hood", color: "gray" },
      ]);
      expect(fittedModelReferences(covered, lookup)?.get(hair)?.sha256).toBe(
        fitted[hair].manifest.sha256,
      );
      for (const [slot, profile] of [
        ["HEAD", "glasses"],
        ["HEAD", "mask"],
        ["KEYSTONE", "piercing"],
      ] as const) {
        const accessory = { slot, profile, color: "gray" };
        const worn = withSpriteEquipment(starter, [robe, accessory]);
        const refs = fittedModelReferences(worn, lookup);
        expect(refs?.get(hair)?.sha256).toBe(fitted[hair].aboveCollar.sha256);
        expect(refs?.get(profile)?.sha256).toBe(fitted[profile].manifest.sha256);
        expect(
          await resolveFittedModelReferences(
            withSpriteEquipment(starter, [accessory, robe]),
            lookup,
          ),
        ).toEqual(refs);
      }
      expect(starter).toEqual(saved);
    }
  },
);

it.each(["Male", "Female"])(
  "preserves %s hair shape with folded hoods and scarves and rejects competing layers",
  async (gender) => {
    const cloak = { slot: "CHEST", profile: "hooded-cloak", color: "black" };
    const glasses = { slot: "HEAD", profile: "glasses", color: "gray" };
    const scarf = { slot: "ITEM_1", profile: "scarf", color: "blue" };
    const plate = { slot: "ITEM_2", profile: "plate", color: "gray" };
    for (const trait of [
      "Tied Hair",
      "Long Braids",
      "Shaggy Hair",
      "Low Ponytail",
      "Flowing Hair",
      "Waist Length Hair",
      "Soft Curls",
    ]) {
      const starter = resolveSpriteAppearance({ gender, attributes: [trait] });
      const outfit = withSpriteEquipment(starter, [cloak, glasses]);
      const refs = fittedModelReferences(outfit, lookup);
      expect(refs?.get("hooded-cloak")?.sha256).toBe(
        fitted["hooded-cloak"].withLayeredHair.sha256,
      );
      expect(
        await resolveFittedModelReferences(
          withSpriteEquipment(starter, [glasses, cloak]),
          lookup,
        ),
      ).toEqual(refs);
      const wrapped = fittedModelReferences(
        withSpriteEquipment(starter, [scarf]),
        lookup,
      );
      expect(wrapped?.has("scarf")).toBe(true);
      const raised = fittedModelReferences(
        withSpriteEquipment(starter, [cloak, plate]),
        lookup,
      );
      expect(raised?.get("hooded-cloak")?.sha256).toBe(
        fitted["hooded-cloak"].aboveShoulders.sha256,
      );
      const crown = { ...glasses, profile: "crown" };
      const crowned = fittedModelReferences(
        withSpriteEquipment(starter, [cloak, plate, crown]),
        lookup,
      );
      expect(crowned?.has("crown")).toBe(true);
      expect(crowned?.get("hooded-cloak")?.sha256).toBe(
        fitted["hooded-cloak"].aboveShoulders.sha256,
      );
      for (const profile of ["mask", "piercing"]) {
        const layers = [
          cloak,
          { ...glasses, slot: profile === "piercing" ? "KEYSTONE" : "HEAD", profile },
          { ...scarf, profile: "necklace" },
        ];
        const look = withSpriteEquipment(starter, layers);
        const low = fittedModelReferences(look, lookup);
        expect(low?.get("hooded-cloak")?.sha256).toBe(
          fitted["hooded-cloak"].withLowRim.sha256,
        );
        expect(
          await resolveFittedModelReferences(
            withSpriteEquipment(starter, layers.reverse()),
            lookup,
          ),
        ).toEqual(low);
      }
      for (const profile of ["scarf", "necklace", "beads"]) {
        const accessory = { ...scarf, profile };
        const dressed = withSpriteEquipment(starter, [cloak, accessory]);
        const fittedLook = fittedModelReferences(dressed, lookup);
        if (!refs) {
          expect(fittedLook).toBeUndefined();
          continue;
        }
        expect(fittedLook?.get("hooded-cloak")).toEqual(refs.get("hooded-cloak"));
        const basic = withSpriteEquipment(resolveSpriteAppearance({ gender }), [
          cloak,
          accessory,
        ]);
        const drape = fittedModelReferences(basic, lookup)?.get(profile);
        expect(drape).toBeDefined();
        expect(fittedLook?.get(profile)).toEqual(drape);
        expect(
          await resolveFittedModelReferences(
            withSpriteEquipment(starter, [accessory, cloak]),
            lookup,
          ),
        ).toEqual(fittedLook);
      }
    }
  },
);

it.each(["Male", "Female"])(
  "keeps the selected %s hairstyle and beard under compatible crowns",
  async (gender) => {
    const crown = { slot: "HEAD", profile: "crown", color: "gold" };
    for (const [trait, hair] of Object.entries(hairStyleProfiles)) {
      const starter = resolveSpriteAppearance({
        gender,
        attributes: [trait, "Full Beard", "Blue Hair"],
      });
      const worn = withSpriteEquipment(starter, [crown]);
      const refs = fittedModelReferences(worn, lookup);
      expect(refs?.get("crown")?.sha256).toBe(fitted.crown.manifest.sha256);
      if (hair === "hair-ponytail") {
        expect(refs?.get(hair)?.sha256).toBe(fitted[hair].withFoldedCloak.sha256);
      } else {
        expect(refs?.get(hair)).toEqual(
          fittedModelReferences(starter, lookup)?.get(hair),
        );
      }
      expect(refs?.get("beard-full")?.sha256).toBe(
        fitted["beard-full"].withOpenCollar.sha256,
      );
      expect(await resolveFittedModelReferences(worn, lookup)).toEqual(refs);
    }
    const bald = resolveSpriteAppearance({ gender, attributes: ["Bald"] });
    const head = gender === "Male" ? "head-hard" : "head-soft";
    for (const profile of [
      "crown",
      "wide-hat",
      "hood",
      "hood-horned",
      "helmet-horned",
      "H910LySdhM5FzVjAiMOo-",
      "ce0mFLGVHWramfRoOzc-g",
    ]) {
      const look = withSpriteEquipment(bald, [{ ...crown, profile }]);
      const refs = fittedModelReferences(look, lookup);
      expect(refs?.get(head)?.sha256).toBe(fitted[head].withoutHair.sha256);
      expect(refs?.has(profile)).toBe(true);
      expect(await resolveFittedModelReferences(look, lookup)).toEqual(refs);
    }
  },
);

it.each(["Male", "Female"])(
  "keeps every selectable %s hairstyle on the fitted starter body",
  async (gender) => {
    for (const [trait, profile] of Object.entries(hairStyleProfiles)) {
      const look = resolveSpriteAppearance({
        gender,
        attributes: [trait, "Blue Hair"],
      });
      const hair = look.layers.find((layer) => layer.slot === "hair");
      expect(hair?.profile).toBe(profile);
      expect(hair?.color).toBe("blue");
      const refs = fittedModelReferences(look, lookup);
      expect(refs?.get(profile)?.category).toBe("hair");
      expect(refs?.get("body")?.sha256).toBe(fitted.body.manifest.sha256);
      expect(await resolveFittedModelReferences(look, lookup)).toEqual(refs);
      expect(
        fittedModelReferences(look, (id) =>
          id === profile ? lookup("shirt") : lookup(id),
        ),
      ).toBeUndefined();
    }
  },
);

it.each(["Male", "Female"])(
  "checks %s layered collars and face accessories on cropped, braided and curly hair",
  (gender) => {
    for (const trait of [
      "Pixie Hair",
      "Long Braids",
      "High Curls",
      "High Long Ponytail",
    ]) {
      const starter = resolveSpriteAppearance({ gender, attributes: [trait] });
      const top = { slot: "CHEST", profile: "plate", color: "black" };
      const pendant = { slot: "ITEM_1", profile: "necklace", color: "gold" };
      const robe = withSpriteEquipment(starter, [top, pendant]);
      const refs = fittedModelReferences(robe, lookup);
      expect(refs?.get("necklace")?.sha256).toBe(fitted.necklace.overPlate.sha256);
      expect(
        fittedModelReferences(withSpriteEquipment(starter, [pendant, top]), lookup),
      ).toEqual(refs);
      const mask = { slot: "HEAD", profile: "mask", color: "gray" };
      const masked = fittedModelReferences(
        withSpriteEquipment(starter, [top, mask]),
        lookup,
      );
      expect(masked?.get("mask")?.sha256).toBe(fitted.mask.manifest.sha256);
      const combined = fittedModelReferences(withSpriteEquipment(robe, [mask]), lookup);
      expect(combined?.get("mask")).toEqual(masked?.get("mask"));
      expect(combined?.get("necklace")).toEqual(refs?.get("necklace"));
    }
  },
);

it.each(["Male", "Female"])(
  "preserves the selected %s face with each hairstyle and the bare scalp",
  async (gender) => {
    for (const [face, profile] of Object.entries(faceShapeProfiles)) {
      for (const hair of ["Bald", ...Object.keys(hairStyleProfiles)]) {
        const look = resolveSpriteAppearance({ gender, attributes: [face, hair] });
        const expected =
          hair === "Bald" ? fitted[profile].withoutHair : fitted[profile].manifest;
        const refs = fittedModelReferences(look, lookup);
        expect(refs?.get(profile)).toEqual(
          characterManifestReferenceValidator.parse(expected),
        );
        expect(await resolveFittedModelReferences(look, lookup)).toEqual(refs);
        expect(
          fittedModelReferences(look, (id) =>
            id === profile ? undefined : lookup(id),
          ),
        ).toBeUndefined();
      }
    }
  },
);

it.each(["Male", "Female"])(
  "keeps %s facial hair fitted across jaw contours and hairstyles",
  async (gender) => {
    for (const [trait, profile] of Object.entries(facialHairStyleProfiles)) {
      for (const face of Object.keys(faceShapeProfiles)) {
        for (const hair of ["Bald", ...Object.keys(hairStyleProfiles)]) {
          const look = resolveSpriteAppearance({
            gender,
            attributes: [face, hair, trait, "Blue Hair"],
          });
          const refs = fittedModelReferences(look, lookup);
          expect(refs?.get(profile)?.category).toBe("beard");
          expect(refs?.get("body")?.sha256).toBe(fitted.body.manifest.sha256);
          if (hair === "Bald") {
            expect(await resolveFittedModelReferences(look, lookup)).toEqual(refs);
            expect(
              fittedModelReferences(look, (id) =>
                id === profile ? lookup("shirt") : lookup(id),
              ),
            ).toBeUndefined();
          }
        }
      }
    }
  },
);

it.each(["Male", "Female"])(
  "fits the saved %s wrap without changing clothing or removing trailing hair",
  async (gender) => {
    const spriteWardrobe = {
      ...defaultSpriteWardrobe,
      accessories: { ...defaultSpriteWardrobe.accessories, eyeWrap: true },
    };
    const top = { slot: "CHEST", profile: "rugged-flak-jacket", color: "blue" };
    const plate = { slot: "ITEM_1", profile: "plate", color: "black" };
    for (const hair of ["Short Hair", "Bob Hair", "Bald"]) {
      const user = { gender, attributes: [hair] };
      const base = withSpriteEquipment(resolveSpriteAppearance(user), [top, plate]);
      const wrapped = withSpriteEquipment(
        resolveSpriteAppearance({ ...user, spriteWardrobe }),
        [plate, top],
      );
      const refs = fittedModelReferences(wrapped, lookup);
      expect(refs?.get("bandana")?.sha256).toBe(fitted.bandana.manifest.sha256);
      expect(refs?.get("plate")).toEqual(
        fittedModelReferences(base, lookup)?.get("plate"),
      );
      expect(await resolveFittedModelReferences(wrapped, lookup)).toEqual(refs);
      expect(
        fittedModelReferences(wrapped, (id) => (id === "bandana" ? null : lookup(id))),
      ).toBeUndefined();
    }
    const tied = resolveSpriteAppearance({
      gender,
      attributes: ["Ponytail"],
      spriteWardrobe,
    });
    for (const [style, profile] of Object.entries(hairStyleProfiles)) {
      const wrapped = resolveSpriteAppearance({
        gender,
        attributes: [style],
        spriteWardrobe,
      });
      const refs = fittedModelReferences(wrapped, lookup);
      expect(refs?.has(profile)).toBe(true);
      expect(refs?.has("bandana")).toBe(true);
      expect(
        await resolveFittedModelReferences(
          { ...wrapped, layers: [...wrapped.layers].reverse() },
          lookup,
        ),
      ).toEqual(refs);
    }
    expect(fittedModelReferences(tied, lookup)?.get("bandana")?.sha256).toBe(
      fitted.bandana.tucked.sha256,
    );
    const covered = withSpriteEquipment(tied, [
      { slot: "HEAD", profile: "hood", color: "blue" },
    ]);
    expect(fittedModelReferences(covered, lookup)?.has("bandana")).toBe(true);
  },
);

it.each(["Male", "Female"])(
  "checks %s accessory clearance only while the saved layer is visible",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender, attributes: ["Short Hair"] });
    const wrap = { slot: "bandana", profile: "bandana", color: "black" };
    const wrapped = withSpriteEquipment(starter, [wrap]);
    expect(fittedModelReferences(wrapped, lookup)?.get("bandana")?.sha256).toBe(
      fitted.bandana.manifest.sha256,
    );
    for (const profile of [
      "hood",
      "hood-horned",
      "wide-hat",
      "helmet-horned",
      "crown",
    ]) {
      const hat = { slot: "HEAD", profile, color: "blue" };
      const covered = withSpriteEquipment(wrapped, [hat]);
      const refs = fittedModelReferences(covered, lookup);
      expect(refs?.get("bandana")?.sha256).toBe(fitted.bandana.manifest.sha256);
      expect(refs?.get(profile)).toEqual(
        fittedModelReferences(withSpriteEquipment(starter, [hat]), lookup)?.get(
          profile,
        ),
      );
      expect(await resolveFittedModelReferences(covered, lookup)).toEqual(refs);
      expect(
        fittedModelReferences(covered, (id) => (id === "bandana" ? null : lookup(id))),
      ).toBeUndefined();
      expect(
        fittedModelReferences(
          { ...covered, layers: [...covered.layers, wrap] },
          lookup,
        ),
      ).toBeUndefined();
    }
    const ears = { slot: "HEAD", profile: "ce0mFLGVHWramfRoOzc-g", color: "blue" };
    expect(
      fittedModelReferences(withSpriteEquipment(wrapped, [ears]), lookup),
    ).toBeUndefined();
    const mask = { slot: "KEYSTONE", profile: "mask", color: "gray" };
    const hood = { slot: "HEAD", profile: "hood", color: "blue" };
    for (const [trait, profile] of Object.entries(facialHairStyleProfiles)) {
      const saved = resolveSpriteAppearance({
        gender,
        attributes: ["Short Hair", trait],
      });
      const covered = withSpriteEquipment(saved, [wrap, hood, mask]);
      const refs = fittedModelReferences(covered, lookup);
      expect(refs?.get(profile)?.category).toBe("beard");
      expect(refs?.get("mask")?.sha256).toBe(fitted.mask.manifest.sha256);
      expect(
        fittedModelReferences(
          { ...covered, layers: [...covered.layers].reverse() },
          lookup,
        ),
      ).toEqual(refs);
      if (trait === "Stubble")
        expect(
          fittedModelReferences(withSpriteEquipment(saved, [hood, wrap]), lookup),
        ).toBeUndefined();
    }
  },
);

it.each(["Male", "Female"])(
  "checks %s facial hair against headwear, collars and pendants together",
  (gender) => {
    const robe = { slot: "CHEST", profile: "robe", color: "blue" };
    const armor = { ...robe, profile: "kitsune-armor" };
    const plate = { slot: "ITEM_1", profile: "plate", color: "black" };
    const necklace = { ...plate, profile: "necklace" };
    const beads = { ...plate, profile: "beads" };
    for (const [items, allowed, blocked] of [
      [[{ ...robe, slot: "HEAD", profile: "hood" }], "Handlebar Moustache", "Stubble"],
      [
        [{ ...robe, slot: "HEAD", profile: "hood-horned" }],
        "Thin Moustache",
        "Full Beard",
      ],
      [
        [{ ...robe, slot: "HEAD", profile: "wide-hat" }],
        "Short Goatee",
        "Jawline Beard",
      ],
      [[{ ...robe, slot: "HEAD", profile: "helmet-horned" }], "Full Beard", undefined],
      [
        [{ ...robe, slot: "HEAD", profile: "helmet-horned" }, beads],
        "Thin Moustache",
        "Full Beard",
      ],
      [
        [{ ...robe, slot: "HEAD", profile: "H910LySdhM5FzVjAiMOo-" }],
        "Wide Beard",
        "Full Beard",
      ],
      [
        [{ ...robe, slot: "HEAD", profile: "ce0mFLGVHWramfRoOzc-g" }],
        "Long Beard",
        "Wide Beard",
      ],
      [[robe], "Trimmed Beard", "Long Beard"],
      [[armor], "Short Chin Beard", "Trimmed Beard"],
      [[armor, plate], "Mutton Chops", "Stubble"],
      [[necklace], "Jawline Beard", "Short Chin Beard"],
      [[beads], "Handlebar Moustache", "Mutton Chops"],
      [
        [{ ...robe, profile: "rugged-flak-jacket" }],
        "Thin Moustache",
        "Handlebar Moustache",
      ],
      [[{ ...plate, profile: "gem" }], "Full Beard", undefined],
    ] as const) {
      const outfit = (trait?: string) =>
        withSpriteEquipment(
          resolveSpriteAppearance({ gender, attributes: trait ? [trait] : [] }),
          [...items],
        );
      const look = outfit(allowed);
      const refs = fittedModelReferences(look, lookup);
      expect(refs?.get(facialHairStyleProfiles[allowed])?.category).toBe("beard");
      for (const { profile } of items) {
        expect(refs?.has(profile)).toBe(true);
        expect(refs?.get(profile)).toEqual(
          fittedModelReferences(outfit(), lookup)?.get(profile),
        );
      }
      expect(
        fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
      ).toEqual(refs);
      if (blocked)
        expect(fittedModelReferences(outfit(blocked), lookup)).toBeUndefined();
    }
  },
);

it("fits the Banshee with the assigned headwear on both portrait paths", () => {
  const avatar =
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzrMpolgv4fPaX5ME0GW2FRtebgh1BJNVmQkKT";
  const avatarLight =
    "https://uploadthing.b-cdn.net/f/thumbnail-7IUWDRRDllQdKP8VoMW4Z.png";
  const look = resolveWorldActorAppearance({ isAi: true, avatar });
  if (!look) throw Error("Missing NPC outfit");
  expect(resolveWorldActorAppearance({ isAi: true, avatarLight })).toEqual(look);

  const refs = fittedModelReferences(look, lookup);
  expect(refs?.size).toBe(look.layers.length);
  expect(refs?.get("crown")?.sha256).toBe(fitted.crown.withWideHat.sha256);
  expect(
    fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
  ).toEqual(refs);
  expect(
    fittedModelReferences(look, (id) => (id === "crown" ? null : lookup(id))),
  ).toBeUndefined();
});

it("fits Frost Warden with the assigned headwear on both portrait paths", () => {
  const avatar =
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-gqOxWqXElRszsLksj83zx-main-1a4dff6e6bd2.webp";
  const avatarLight =
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-gqOxWqXElRszsLksj83zx-thumbnail-90c088b189f4.png";
  const look = resolveWorldActorAppearance({ isAi: true, avatar });
  if (!look) throw Error("Missing NPC outfit");
  expect(resolveWorldActorAppearance({ isAi: true, avatarLight })).toEqual(look);
  expect(look.layers.find((l) => l.slot === "legs")?.profile).toBe("pants");
  expect(look.layers.find((l) => l.slot === "LEGS")?.profile).toBe("legarmour");
  const refs = fittedModelReferences(look, lookup);
  expect(refs?.size).toBe(look.layers.length);
  expect(refs?.get("headwear-85d99e4047")?.sha256).toBe(
    fitted["headwear-85d99e4047"].withLowerVisor.sha256,
  );
  expect(
    fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
  ).toEqual(refs);
  expect(
    fittedModelReferences(look, (id) =>
      id === "headwear-85d99e4047" ? null : lookup(id),
    ),
  ).toBeUndefined();
});

it.each(["Male", "Female"])(
  "keeps layered %s clothing fitted when changing face shape",
  async (gender) => {
    const cloak = { slot: "CHEST", profile: "hooded-cloak", color: "black" } as const;
    const boots = { slot: "FEET", profile: "footarmour", color: "gray" } as const;
    for (const [trait, head] of Object.entries(faceShapeProfiles)) {
      const starter = resolveSpriteAppearance({
        gender,
        attributes: [trait, "Short Hair"],
      });
      for (const profile of ["mask", "hood", "wide-hat", "hood-horned", "scarf"]) {
        const accessory = {
          slot: profile === "scarf" ? "ITEM_1" : "HEAD",
          profile,
          color: "blue",
        } as const;
        const look = withSpriteEquipment(starter, [cloak, boots, accessory]);
        const refs = fittedModelReferences(look, lookup);
        expect(refs?.get(head)?.sha256).toBe(fitted[head].manifest.sha256);
        expect(refs?.has(profile)).toBe(true);
        expect(
          await resolveFittedModelReferences(
            withSpriteEquipment(starter, [accessory, boots, cloak]),
            lookup,
          ),
        ).toEqual(refs);
        expect(
          fittedModelReferences(look, (id) =>
            id === head ? lookup("shirt") : lookup(id),
          ),
        ).toBeUndefined();
      }
    }
  },
);

it("fits the Warden of the Severed Dawn with tucked hair and a scarf under the cloak", async () => {
  const avatar =
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-GYCvy2Otl6hWZ2uwDS7aX-main-36c6a00d78c8.webp";
  const avatarLight =
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-GYCvy2Otl6hWZ2uwDS7aX-thumbnail-b392ef5ca2c0.png";
  const look = resolveWorldActorAppearance({ isAi: true, avatar });
  if (!look) throw Error("Missing NPC outfit");
  expect(resolveWorldActorAppearance({ isAi: true, avatarLight })).toEqual(look);
  const refs = fittedModelReferences(look, lookup);
  expect(refs?.size).toBe(look.layers.length);
  expect(refs?.get("hair-long")?.sha256).toBe(
    fitted["hair-long"].withFoldedHood.sha256,
  );
  expect(refs?.get("ragged-serpent-cloak")?.sha256).toBe(
    fitted["ragged-serpent-cloak"].withRaisedCollar.sha256,
  );
  expect(refs?.get("long-field-scarf")?.sha256).toBe(
    fitted["long-field-scarf"].underCloak.sha256,
  );
  expect(refs?.get("crown")?.sha256).toBe(fitted.crown.manifest.sha256);
  expect(
    await resolveFittedModelReferences(
      { ...look, layers: [...look.layers].reverse() },
      lookup,
    ),
  ).toEqual(refs);
  expect(
    fittedModelReferences(look, (id) =>
      id === "smooth-face-mask" ? null : lookup(id),
    ),
  ).toBeUndefined();
  expect(
    fittedModelReferences(
      { ...look, layers: look.layers.filter((l) => l.profile !== "long-field-scarf") },
      lookup,
    ),
  ).toBeUndefined();
});

it("fits the Sovereign Echo of the Godstorm with a closed visor above the cloak", async () => {
  const avatar =
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-i8oFdDcneF7YE-8VpQsu3-main-662447fc7184.webp";
  const avatarLight =
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-i8oFdDcneF7YE-8VpQsu3-thumbnail-83770ba37444.png";
  const look = resolveWorldActorAppearance({ isAi: true, avatar });
  if (!look) throw Error("Missing NPC outfit");
  expect(resolveWorldActorAppearance({ isAi: true, avatarLight })).toEqual(look);
  const refs = fittedModelReferences(look, lookup);
  expect(refs?.size).toBe(look.layers.length);
  expect(refs?.get("headwear-bb1602bcf7")?.sha256).toBe(
    fitted["headwear-bb1602bcf7"].manifest.sha256,
  );
  expect(refs?.get("plate")?.sha256).toBe(fitted.plate.withAmethystPlates.sha256);
  expect(refs?.get("footarmour")?.sha256).toBe(
    fitted.footarmour.withAmethystPlates.sha256,
  );
  expect(refs?.get("ragged-serpent-cloak")?.sha256).toBe(
    fitted["ragged-serpent-cloak"].withBlossomWheel.sha256,
  );
  expect(
    await resolveFittedModelReferences(
      { ...look, layers: [...look.layers].reverse() },
      lookup,
    ),
  ).toEqual(refs);
  expect(
    fittedModelReferences(look, (id) =>
      id === "headwear-bb1602bcf7" ? null : lookup(id),
    ),
  ).toBeUndefined();
  expect(
    fittedModelReferences(
      { ...look, layers: look.layers.filter((l) => l.profile !== "mask") },
      lookup,
    ),
  ).toBeUndefined();
});

it("uses the compact workshop rig only for Tinker Topp’s complete outfit", async () => {
  const avatar = "https://ui0arpl8sm.ufs.sh/f/nhCBiKL9j_K2_a53BLpnL.png";
  const avatarLight = "https://ui0arpl8sm.ufs.sh/f/thumbnail-sFsXKkXBcfLmYY8Qfnl1z.png";
  const look = resolveWorldActorAppearance({ isAi: true, avatar });
  if (!look) throw new Error("Missing workshop outfit");
  expect(resolveWorldActorAppearance({ isAi: true, avatarLight })).toEqual(look);
  expect(resolveWorldActorAppearance({ isAi: false, avatar })).toBeUndefined();
  const refs = await resolveFittedModelReferences(look, lookup);
  expect(refs?.size).toBe(look.layers.length);
  expect(usesWorkshopProportions(refs?.get("court-coat"))).toBe(true);
  expect(refs?.get("glasses")?.sha256).toBe(fitted.glasses.withWorkshopCoat.sha256);
  expect(refs?.get("headwear-54ce832f68")?.sha256).toBe(
    fitted["headwear-54ce832f68"].manifest.sha256,
  );
  expect(
    fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
  ).toEqual(refs);
  expect(
    fittedModelReferences(
      { ...look, layers: look.layers.filter((l) => l.slot !== "HEAD") },
      lookup,
    ),
  ).toBeUndefined();
  expect(
    fittedModelReferences(look, (id) =>
      id === "headwear-54ce832f68" ? null : lookup(id),
    ),
  ).toBeUndefined();
});

it.each(["Male", "Female"])(
  "keeps every subset of the leather separates on the %s starter rig",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const pieces = [
      { slot: "WAIST", profile: "belt", color: "brown" },
      { slot: "CHEST", profile: "leather", color: "black" },
      { slot: "HEAD", profile: "headband", color: "red" },
      { slot: "FEET", profile: "boots", color: "gray" },
      { slot: "KEYSTONE", profile: "necklace", color: "gold" },
    ] as const;
    for (let mask = 1; mask < 2 ** pieces.length; mask++) {
      const worn = pieces.filter((_, index) => mask & (1 << index));
      const look = withSpriteEquipment(starter, worn);
      const selected = fittedModelReferences(look, lookup);
      const jacket = worn.some(({ profile }) => profile === "leather");
      for (const { profile } of worn) {
        const expected =
          jacket && profile === "necklace"
            ? fitted.necklace.pinnedToCloak
            : fitted[profile].manifest;
        expect(selected?.get(profile)?.sha256).toBe(expected.sha256);
      }
      expect(
        fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
      ).toEqual(selected);
    }
    const invalid = withSpriteEquipment(starter, [
      { slot: "HEAD", profile: "boots", color: "gray" },
    ]);
    expect(fittedModelReferences(invalid, lookup)).toBeUndefined();
    const look = withSpriteEquipment(starter, [...pieces]);
    expect(
      fittedModelReferences(look, (id) => (id === "boots" ? null : lookup(id))),
    ).toBeUndefined();
  },
);

it.each(["Male", "Female"])(
  "preserves fitted %s collar and jewelry shapes under a forehead band",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const band = { slot: "HEAD", profile: "headband", color: "black" as const };
    const tops = [
      "plate",
      "robe",
      "kitsune-armor",
      "rugged-flak-jacket",
      "hooded-cloak",
    ];
    const drapes = [
      { slot: "ITEM_1", profile: "beads", color: "red" as const },
      { slot: "KEYSTONE", profile: "necklace", color: "red" as const },
      { slot: "WAIST", profile: "scarf", color: "black" as const },
    ];
    for (const [index, drape] of drapes.entries()) {
      for (const layer of [
        ...tops.map((profile) => ({ slot: "CHEST", profile, color: "black" as const })),
        ...drapes.slice(0, index),
      ]) {
        const pair = fittedModelReferences(
          withSpriteEquipment(starter, [layer, drape]),
          lookup,
        );
        expect(pair).toBeDefined();
        for (const order of [
          [band, layer, drape],
          [drape, layer, band],
        ]) {
          const fit = fittedModelReferences(
            withSpriteEquipment(starter, order),
            lookup,
          );
          expect(fit?.get("headband")?.sha256).toBe(fitted.headband.manifest.sha256);
          expect(fit?.get(layer.profile)).toEqual(pair?.get(layer.profile));
          expect(fit?.get(drape.profile)).toEqual(pair?.get(drape.profile));
        }
      }
    }
  },
);

it.each(["Male", "Female"])(
  "keeps the fitted %s clothing pair intact under a forehead band",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const wear = (slot: string, profile: string) => ({
      slot,
      profile,
      color: "black" as const,
    });
    const band = wear("HEAD", "headband");
    for (const pair of [
      [wear("CHEST", "robe"), wear("ITEM_1", "plate")],
      [wear("CHEST", "kitsune-armor"), wear("ITEM_1", "hooded-cloak")],
      [wear("HAND_1", "armarmour"), wear("KEYSTONE", "bracelet")],
      [wear("CHEST", "plate"), wear("WAIST", "sash")],
      [wear("HAND_1", "gloves"), wear("KEYSTONE", "ring")],
      [wear("LEGS", "skirt"), wear("WAIST", "sash")],
    ]) {
      const expected = fittedModelReferences(
        withSpriteEquipment(starter, pair),
        lookup,
      );
      expect(expected).toBeDefined();
      expected?.set(
        "headband",
        characterManifestReferenceValidator.parse(fitted.headband.manifest),
      );
      for (const layers of [
        [band, ...pair],
        [...pair.reverse(), band],
      ]) {
        expect(
          fittedModelReferences(withSpriteEquipment(starter, layers), lookup),
        ).toEqual(expected);
      }
    }
  },
);

it.each(["Male", "Female"])(
  "retains paired %s accessory shapes with a belt or jacket",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const wear = (slot: string, profile: string) => ({
      slot,
      profile,
      color: "black" as const,
    });
    const belt = wear("WAIST", "belt");
    const jacket = wear("CHEST", "leather");
    const pendant = wear("KEYSTONE", "necklace");
    const cloak = wear("CHEST", "hooded-cloak");
    const gloves = wear("HAND_1", "gloves");
    const ring = wear("KEYSTONE", "ring");
    const guards = wear("LEGS", "legarmour");
    for (const [outer, left, right] of [
      [belt, cloak, pendant],
      [belt, cloak, wear("ITEM_1", "scarf")],
      [belt, pendant, wear("ITEM_1", "beads")],
      [belt, pendant, wear("ITEM_1", "scarf")],
      [belt, gloves, ring],
      [jacket, gloves, ring],
      [belt, guards, wear("FEET", "tabi")],
      [jacket, guards, wear("FEET", "footarmour")],
    ] as const) {
      const resolve = (pieces: (typeof belt)[]) =>
        fittedModelReferences(withSpriteEquipment(starter, pieces), lookup);
      const pair = resolve([left, right]);
      expect(pair).toBeDefined();
      const fit = resolve([outer, left, right]);
      expect(fit?.size).toBe((pair?.size ?? 0) + 1);
      expect(fit?.get(left.profile)).toEqual(pair?.get(left.profile));
      expect(fit?.get(right.profile)).toEqual(pair?.get(right.profile));
      expect(resolve([right, left, outer])).toEqual(fit);
    }
  },
);

it("fits the belt to the same outer waist in either dressing order", () => {
  const skirt = { slot: "LEGS", profile: "skirt", color: "black" as const };
  const robe = { slot: "CHEST", profile: "robe", color: "black" as const };
  const armor = { slot: "CHEST", profile: "kitsune-armor", color: "black" as const };
  const plate = { slot: "ITEM_1", profile: "plate", color: "black" as const };
  for (const order of [
    [skirt, armor],
    [armor, skirt],
  ]) {
    expect(beltCutFor(order)).toEqual({ layer: skirt, cut: "skirt" });
  }
  for (const order of [
    [robe, plate],
    [plate, robe],
  ]) {
    expect(beltCutFor(order)).toEqual({ layer: robe, cut: "robe" });
  }
});

it.each(["Male", "Female"])(
  "fits the %s jacket under both skirt slots with handwear and high boots",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const jacket = { slot: "CHEST", profile: "leather", color: "black" as const };
    const mask = { slot: "ITEM_1", profile: "mask", color: "black" as const };
    const gloves = { slot: "HAND_1", profile: "gloves", color: "black" as const };
    for (const slot of ["LEGS", "WAIST"]) {
      const skirt = { slot, profile: "skirt", color: "black" as const };
      const pair = withSpriteEquipment(starter, [jacket, skirt]);
      expect(fittedModelReferences(pair, lookup)?.has("skirt")).toBe(true);
      const look = withSpriteEquipment(starter, [skirt, mask, jacket]);
      const fit = fittedModelReferences(look, lookup);
      expect(fit?.has("mask")).toBe(true);
      expect(
        fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
      ).toEqual(fit);
      for (const accessory of [
        gloves,
        { slot: "FEET", profile: "boots", color: "brown" as const },
        { slot: "HAND_1", profile: "armarmour", color: "black" as const },
        { slot: "KEYSTONE", profile: "bracelet", color: "gold" as const },
      ]) {
        const dressed = withSpriteEquipment(starter, [jacket, skirt, accessory]);
        const references = fittedModelReferences(dressed, lookup);
        expect(references?.size).toBe(dressed.layers.length);
        expect(
          fittedModelReferences(
            { ...dressed, layers: [...dressed.layers].reverse() },
            lookup,
          ),
        ).toEqual(references);
      }
    }
  },
);

it.each(["Male", "Female"])(
  "selects fitted cuffs only over the %s leather jacket",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const jacket = { slot: "CHEST", profile: "leather", color: "black" as const };
    for (const [slot, profile, shape] of [
      ["HAND_1", "armarmour", fitted.armarmour.overSleeves],
      ["ITEM_1", "armarmour", fitted.armarmour.overSleeves],
      ["KEYSTONE", "bracelet", fitted.bracelet.overCuff],
    ] as const) {
      const accessory = { slot, profile, color: "black" as const };
      const look = withSpriteEquipment(starter, [jacket, accessory]);
      const fit = fittedModelReferences(look, lookup);
      expect(fit?.get(profile)?.sha256).toBe(shape.sha256);
      expect(leatherCuffFor(fit)).toBe(profile);
      expect(
        fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
      ).toEqual(fit);
      const gloves = {
        slot: slot === "HAND_1" ? "ITEM_1" : "HAND_1",
        profile: "gloves",
        color: "black" as const,
      };
      const gloved = withSpriteEquipment(starter, [jacket, accessory, gloves]);
      const withGloves = fittedModelReferences(gloved, lookup);
      expect(withGloves?.get(profile)?.sha256).toBe(shape.sha256);
      expect(leatherCuffFor(withGloves)).toBe(profile);
      expect(withGloves?.has("gloves")).toBe(true);
      const bare = withSpriteEquipment(starter, [accessory]);
      expect(leatherCuffFor(fittedModelReferences(bare, lookup))).toBeUndefined();
    }
  },
);

it.each(["Male", "Female"])(
  "checks the %s starter accessories against the other garments in either order",
  (gender) => {
    const starter = resolveSpriteAppearance({ gender });
    const wear = (slot: string, profile: string) => ({
      slot,
      profile,
      color: "black" as const,
    });
    const band = wear("HEAD", "headband");
    const jacket = wear("CHEST", "leather");
    const belt = wear("WAIST", "belt");
    const gloves = wear("HAND_1", "gloves");
    const mask = wear("ITEM_1", "mask");
    const legs = wear("LEGS", "legarmour");
    const feet = wear("FEET", "footarmour");
    for (const pieces of [
      [jacket, wear("ITEM_1", "plate"), wear("HAND_1", "armarmour")],
      [jacket, wear("ITEM_1", "hooded-cloak")],
      [jacket, wear("ITEM_1", "hooded-cloak"), wear("WAIST", "scarf")],
      [jacket, wear("ITEM_1", "hooded-cloak"), wear("KEYSTONE", "necklace")],
      [jacket, wear("ITEM_1", "plate")],
      [jacket, wear("ITEM_1", "plate"), wear("KEYSTONE", "bracelet")],
      [jacket, wear("ITEM_1", "plate"), wear("WAIST", "sash")],
      [jacket, wear("WAIST", "sash")],
      [jacket, wear("HAND_1", "armarmour"), wear("WAIST", "sash")],
      [jacket, wear("ITEM_1", "scarf"), wear("WAIST", "sash")],
      [jacket, wear("ITEM_1", "scarf")],
      [jacket, wear("WAIST", "scarf"), mask],
      [jacket, wear("ITEM_1", "scarf"), wear("KEYSTONE", "necklace")],
      [jacket, wear("ITEM_1", "scarf"), belt],
      [band, wear("KEYSTONE", "crown")],
      [band, wear("KEYSTONE", "crown"), jacket],
      [band, wear("KEYSTONE", "crown"), belt],
      [band, wear("KEYSTONE", "crown"), wear("CHEST", "robe")],
      [band, wear("CHEST", "plate"), mask],
      [band, wear("CHEST", "robe"), gloves],
      [band, wear("LEGS", "skirt"), gloves],
      [band, wear("CHEST", "hooded-cloak"), wear("FEET", "boots")],
      [band, wear("CHEST", "rugged-flak-jacket"), mask],
      [band, wear("CHEST", "kitsune-armor"), wear("WAIST", "sash")],
      [band, legs, feet],
      [band, wear("CHEST", "plate"), feet],
      [band, wear("CHEST", "rugged-flak-jacket"), wear("KEYSTONE", "piercing")],
      [band, wear("CHEST", "robe"), mask],
      [band, wear("CHEST", "kitsune-armor"), wear("WAIST", "skirt")],
      [band, wear("ITEM_1", "scarf"), gloves],
      [band, wear("CHEST", "hooded-cloak"), wear("WAIST", "sash")],
      [band, wear("LEGS", "skirt"), wear("ITEM_1", "beads")],
      [belt, wear("ITEM_1", "scarf"), wear("HEAD", "glasses")],
      [belt, wear("CHEST", "hooded-cloak"), band],
      [jacket, wear("ITEM_1", "necklace"), wear("KEYSTONE", "ring")],
      [belt, wear("HAND_1", "armarmour"), band],
      [belt, wear("ITEM_1", "armarmour"), feet],
      [belt, wear("KEYSTONE", "bracelet"), wear("ITEM_1", "scarf")],
      [belt, wear("CHEST", "hooded-cloak"), mask],
      [belt, wear("ITEM_1", "hooded-cloak"), feet],
      [belt, wear("KEYSTONE", "bracelet"), wear("CHEST", "hooded-cloak")],
      [belt, gloves],
      [band, gloves, wear("WAIST", "sash")],
      [belt, gloves, wear("ITEM_1", "scarf")],
      [band, gloves, mask],
      [jacket, wear("ITEM_1", "beads")],
      [jacket, wear("ITEM_1", "beads"), wear("KEYSTONE", "necklace")],
      [jacket, wear("ITEM_1", "plate"), wear("KEYSTONE", "necklace")],
      [jacket, wear("ITEM_1", "beads"), wear("WAIST", "scarf")],
      [jacket, wear("HAND_1", "armarmour"), wear("KEYSTONE", "bracelet")],
      [jacket, gloves, wear("KEYSTONE", "bracelet")],
      [jacket, wear("ITEM_1", "beads"), gloves],
      [belt, wear("CHEST", "rugged-flak-jacket")],
      [belt, wear("CHEST", "kitsune-armor")],
      [belt, wear("CHEST", "plate"), band],
      [belt, wear("ITEM_1", "plate"), wear("KEYSTONE", "necklace")],
      [belt, wear("CHEST", "robe")],
      [jacket, wear("LEGS", "skirt"), wear("WAIST", "sash")],
      [jacket, legs, wear("FEET", "boots")],
      [belt, jacket, wear("LEGS", "skirt")],
      [belt, legs, wear("FEET", "boots")],
      [band, legs, wear("FEET", "boots")],
      [belt, wear("LEGS", "skirt"), wear("FEET", "boots")],
      [band, wear("LEGS", "skirt"), wear("FEET", "boots")],
      [belt, wear("LEGS", "skirt"), wear("ITEM_1", "plate")],
      [belt, wear("LEGS", "skirt"), wear("CHEST", "plate")],
      [belt, wear("LEGS", "skirt"), wear("CHEST", "robe")],
      [belt, wear("LEGS", "skirt"), wear("CHEST", "rugged-flak-jacket")],
      [belt, wear("LEGS", "skirt")],
      [belt, wear("CHEST", "robe"), wear("HAND_1", "armarmour")],
      [belt, wear("LEGS", "skirt"), wear("KEYSTONE", "bracelet")],
      [belt, wear("CHEST", "rugged-flak-jacket"), wear("KEYSTONE", "bracelet")],
      [belt, wear("HAND_1", "armarmour"), jacket],
      [belt, wear("KEYSTONE", "bracelet"), wear("HAND_1", "armarmour")],
      [belt, wear("CHEST", "kitsune-armor"), wear("LEGS", "skirt")],
      [belt, wear("CHEST", "rugged-flak-jacket"), wear("ITEM_1", "plate")],
      [belt, wear("CHEST", "plate"), wear("ITEM_1", "hooded-cloak")],
      [wear("ITEM_1", "hooded-cloak"), wear("ITEM_2", "beads"), wear("CHEST", "plate")],
      [
        wear("CHEST", "rugged-flak-jacket"),
        wear("ITEM_1", "hooded-cloak"),
        wear("KEYSTONE", "bracelet"),
      ],
      [wear("CHEST", "robe"), wear("ITEM_1", "hooded-cloak"), wear("ITEM_2", "beads")],
      [belt, wear("CHEST", "plate"), wear("KEYSTONE", "bracelet")],
      [belt, jacket, wear("KEYSTONE", "bracelet")],
      [belt, wear("CHEST", "robe"), wear("KEYSTONE", "bracelet")],
      [belt, wear("LEGS", "skirt"), wear("HAND_1", "armarmour")],
      [jacket, gloves, mask],
      [jacket, wear("ITEM_1", "gloves"), band],
      [jacket, mask],
      [jacket, wear("KEYSTONE", "mask"), band],
      [jacket, wear("HEAD", "mask"), wear("ITEM_1", "necklace")],
      [jacket, belt, feet],
      [jacket, belt, wear("ITEM_1", "gem")],
      [band, gloves, wear("ITEM_6", "gem")],
      [belt, wear("HAND_1", "armarmour"), wear("ITEM_3", "gem")],
      [band, jacket, wear("KEYSTONE", "piercing")],
      [belt, mask, wear("HEAD", "glasses")],
      [band, legs, wear("ITEM_1", "ring")],
    ]) {
      const look = withSpriteEquipment(starter, pieces);
      const fit = fittedModelReferences(look, lookup);
      expect(fit?.size).toBe(look.layers.length);
      expect(
        fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
      ).toEqual(fit);
    }
    for (const pieces of [
      [band, wear("CHEST", "plate"), wear("ITEM_1", "gem")],
      [jacket, wear("HEAD", "gem")],
      [band, wear("CHEST", "plate"), feet, wear("KEYSTONE", "ring")],
      [band, wear("KEYSTONE", "crown"), jacket, belt],
      [jacket, gloves, wear("ITEM_1", "armarmour"), wear("KEYSTONE", "bracelet")],
    ]) {
      for (const order of [pieces, [...pieces].reverse()]) {
        expect(
          fittedModelReferences(withSpriteEquipment(starter, order), lookup),
        ).toBeUndefined();
      }
    }
  },
);

it.each(["Male", "Female"])(
  "keeps the %s starter separates fitted through every hair choice",
  (gender) => {
    const pieces = [
      { slot: "HEAD", profile: "headband", color: "red" },
      { slot: "CHEST", profile: "leather", color: "brown" },
      { slot: "FEET", profile: "boots", color: "black" },
      { slot: "WAIST", profile: "belt", color: "brown" },
      { slot: "KEYSTONE", profile: "necklace", color: "gold" },
    ];
    for (const style of ["Bald", ...Object.keys(hairStyleProfiles)]) {
      const starter = resolveSpriteAppearance({ gender, attributes: [style] });
      const look = withSpriteEquipment(starter, pieces);
      const fit = fittedModelReferences(look, lookup);
      expect(fit?.size).toBe(look.layers.length);
      expect(
        fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
      ).toEqual(fit);
      if (style === "Bald") {
        const head = gender === "Male" ? "head-hard" : "head-soft";
        expect(fit?.get(head)?.sha256).toBe(fitted[head].withoutHair.sha256);
      }
    }
  },
);

it("uses the same pendant drape for a keystone and an inventory accessory and keeps boot cuffs with fitted trousers", () => {
  const starter = resolveSpriteAppearance({
    gender: "Female",
    attributes: ["Flowing Hair"],
  });
  const look = (slot: string) =>
    withSpriteEquipment(starter, [
      { slot, profile: "necklace", color: "gold" },
      { slot: "CHEST", profile: "plate", color: "gray" },
      { slot: "FEET", profile: "boots", color: "black" },
    ]);
  const worn = look("KEYSTONE");
  const fit = fittedModelReferences(worn, lookup);
  expect(fit?.get("necklace")?.sha256).toBe(fitted.necklace.overPlate.sha256);
  expect(fit).toEqual(fittedModelReferences(look("ITEM_1"), lookup));
  expect(
    fittedModelReferences(
      withSpriteEquipment(starter, [
        { slot: "FEET", profile: "boots", color: "black" },
        { slot: "LEGS", profile: "loose-training-trousers", color: "blue" },
      ]),
      lookup,
    ),
  ).toBeUndefined();
});

it.each(["Male", "Female"])(
  "keeps the %s fitted wardrobe when rigid weapons use independent sockets",
  async (gender) => {
    const base = resolveSpriteAppearance({
      gender,
      attributes: ["Sharp features", "Long Hair"],
    });
    const clothed = withSpriteEquipment(base, [
      { slot: "FEET", profile: "boots", color: "black" },
    ]);
    const weapon = { slot: "THROWN", profile: "shuriken", color: "gray" };
    const left = { slot: "HAND_2", profile: "sword", color: "gray", mirror: true };
    const worn = withSpriteEquipment(clothed, [weapon, left]);
    const expected = fittedModelReferences(clothed, lookup);
    expect(expected).toBeDefined();
    for (const layers of [worn.layers, [...worn.layers].reverse()]) {
      const fittedLook = await resolveFittedModelReferences(
        { ...worn, layers },
        lookup,
      );
      expect(fittedLook?.get("shuriken")).toEqual(lookup("shuriken"));
      expect(fittedLook?.get("sword")).toEqual(
        characterManifestReferenceValidator.parse(fitted.sword.manifest),
      );
      for (const [id, manifest] of expected ?? [])
        expect(fittedLook?.get(id)).toEqual(manifest);
    }
    for (const invalid of [
      { ...weapon, mirror: true },
      { ...left, mirror: false },
      { ...weapon, slot: "WAIST" },
      { ...weapon, slot: "THROWN", profile: "sword" },
    ]) {
      expect(
        fittedModelReferences(withSpriteEquipment(clothed, [invalid]), lookup),
      ).toBeUndefined();
    }
    expect(
      fittedModelReferences({ ...worn, layers: [...worn.layers, weapon] }, lookup),
    ).toBeUndefined();
    expect(
      fittedModelReferences(worn, (id) =>
        id === "sword" ? lookup("shirt") : lookup(id),
      ),
    ).toBeUndefined();
  },
);

it.each(["Male", "Female"])(
  "selects %s sleeve and bead cuts independently of belt, greaves and weapons",
  async (gender) => {
    const base = resolveSpriteAppearance({
      gender,
      attributes: ["Sharp features", "Short Hair", "Stubble"],
    });
    for (const chest of ["kitsune-armor", "plate"]) {
      const equipment = [
        { slot: "HEAD", profile: "mask", color: "red" },
        { slot: "CHEST", profile: chest, color: "blue" },
        { slot: "WAIST", profile: "belt", color: "brown" },
        { slot: "LEGS", profile: "legarmour", color: "blue" },
        { slot: "FEET", profile: "footarmour", color: "blue" },
        { slot: "HAND_1", profile: "armarmour", color: "blue" },
        { slot: "ITEM_6", profile: "beads", color: "white" },
        { slot: "THROWN", profile: "shuriken", color: "gray" },
      ];
      const worn = withSpriteEquipment(base, equipment);
      const fit = await resolveFittedModelReferences(worn, lookup);
      expect(fit?.get("beads")?.sha256).toBe(
        (chest === "plate" ? fitted.beads.overPlate : fitted.beads.overKitsuneArmor)
          .sha256,
      );
      expect(fit?.get("armarmour")?.sha256).toBe(
        (chest === "plate" ? fitted.armarmour.overSleeves : fitted.armarmour.manifest)
          .sha256,
      );
      expect(fit?.get("shuriken")?.sha256).toBe(fitted.shuriken.manifest.sha256);
      expect(
        await resolveFittedModelReferences(
          { ...worn, layers: [...worn.layers].reverse() },
          lookup,
        ),
      ).toEqual(fit);
      for (const profile of ["necklace", "bracelet"]) {
        const extra = fittedModelReferences(
          withSpriteEquipment(base, [
            ...equipment,
            { slot: "ITEM_2", profile, color: "gray" },
          ]),
          lookup,
        );
        if (chest === "plate" && profile === "necklace") {
          expect(extra?.get("necklace")?.sha256).toBe(
            fitted.necklace.onPlateBeads.sha256,
          );
        } else {
          expect(extra).toBeUndefined();
        }
      }
    }
  },
);

it.each(["Male", "Female"])(
  "fits the %s helmet and skirt without moving the pendant off the chest",
  (gender) => {
    const base = resolveSpriteAppearance({
      gender,
      attributes: ["Sharp features", "Long Hair"],
    });
    for (const chest of ["plate", "leather"]) {
      const look = withSpriteEquipment(base, [
        { slot: "HEAD", profile: "helmet-horned", color: "gold" },
        { slot: "CHEST", profile: chest, color: "gold" },
        { slot: "WAIST", profile: "skirt", color: "brown" },
        { slot: "LEGS", profile: "pants", color: "brown" },
        { slot: "FEET", profile: "boots", color: "brown" },
        { slot: "ITEM_1", profile: "necklace", color: "gold" },
        { slot: "KEYSTONE", profile: "piercing", color: "gold" },
        { slot: "ITEM_2", profile: "mask", color: "black" },
      ]);
      const fit = fittedModelReferences(look, lookup);
      expect(fit?.get("helmet-horned")?.sha256).toBe(
        (chest === "plate"
          ? fitted["helmet-horned"].aboveCollar
          : fitted["helmet-horned"].manifest
        ).sha256,
      );
      expect(fit?.get("piercing")?.sha256).toBe(fitted.piercing.withHelmet.sha256);
      expect(fit?.get("necklace")?.sha256).toBe(
        (chest === "plate" ? fitted.necklace.overPlate : fitted.necklace.pinnedToCloak)
          .sha256,
      );
      expect(
        fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
      ).toEqual(fit);
    }
  },
);

it.each(["Male", "Female"])(
  "renders one %s wearable per shared surface while retaining both weapons",
  async (gender) => {
    const base = resolveSpriteAppearance({ gender });
    const right = { slot: "HAND_1", profile: "katana", color: "blue" };
    const left = { ...right, slot: "HAND_2", mirror: true, color: "red" };
    for (const [profile, first, last] of [
      ["mask", "HEAD", "ITEM_6"],
      ["piercing", "piercing", "KEYSTONE"],
      ["necklace", "CHEST", "LEGS"],
      ["crown", "HEAD", "KEYSTONE"],
    ] as const) {
      const lower = { slot: first, profile, color: "blue" };
      const upper = { slot: last, profile, color: "red" };
      const worn = withSpriteEquipment(base, [lower, upper, right, left]);
      const saved = structuredClone(worn);
      for (const layers of [worn.layers, [...worn.layers].reverse()]) {
        const fit = await resolveFittedOutfit({ ...worn, layers }, lookup);
        expect(fit?.appearance.layers.filter((l) => l.profile === profile)).toEqual([
          upper,
        ]);
        expect(fit?.appearance.layers).toContainEqual(right);
        expect(fit?.appearance.layers).toContainEqual(left);
        expect(fit?.references.has(profile)).toBe(true);
      }
      expect(worn).toEqual(saved);
      const removed = withSpriteEquipment(base, [lower, right, left]);
      expect((await resolveFittedOutfit(removed, lookup))?.appearance).toBe(removed);
    }
  },
);

it("rejects malformed or conflicting copies when resolving shared surfaces", async () => {
  const base = resolveSpriteAppearance({ gender: "Male" });
  const mask = { slot: "HEAD", profile: "mask", color: "red" };
  const worn = withSpriteEquipment(base, [mask]);
  for (const other of [
    mask,
    { ...mask, slot: "ITEM_7" },
    { ...mask, slot: "ITEM_1", mirror: true },
    { ...mask, slot: "THROWN" },
  ]) {
    expect(
      await resolveFittedOutfit({ ...worn, layers: [...worn.layers, other] }, lookup),
    ).toBeUndefined();
  }
  const arms = withSpriteEquipment(base, [
    { ...mask, slot: "HAND_1", profile: "armarmour" },
    { ...mask, slot: "HAND_2", profile: "armarmour", mirror: true },
  ]);
  expect(
    (await resolveFittedOutfit(arms, lookup))?.appearance.layers
      .filter((l) => l.profile === "armarmour")
      .map((l) => l.slot),
  ).toEqual(["HAND_2"]);
  expect(
    await resolveFittedOutfit(
      withSpriteEquipment(arms, [{ ...mask, slot: "ITEM_3", profile: "bracelet" }]),
      lookup,
    ),
  ).toBeUndefined();
});

it.each(["Male", "Female"])(
  "fits the %s jacket with hood, skirt and arm guards in both waist layouts",
  async (gender) => {
    const base = resolveSpriteAppearance({ gender, attributes: ["Long Hair"] });
    const wear = (slot: string, profile: string) => ({ slot, profile, color: "brown" });
    const jacket = wear("CHEST", "leather");
    const guard = wear("HAND_1", "armarmour");
    const belt = wear("WAIST", "belt");
    const chain = wear("KEYSTONE", "necklace");
    const boots = wear("FEET", "boots");
    for (const lower of [
      [wear("LEGS", "pants"), wear("WAIST", "skirt")],
      [wear("LEGS", "skirt"), belt],
    ]) {
      const look = withSpriteEquipment(base, [
        jacket,
        guard,
        boots,
        chain,
        wear("HEAD", "hood-horned"),
        wear("ITEM_1", "mask"),
        ...lower,
      ]);
      const fit = await resolveFittedOutfit(look, lookup);
      expect(fit?.references.get("armarmour")?.sha256).toBe(
        fitted.armarmour.overSleeves.sha256,
      );
      expect(fit?.references.get("necklace")?.sha256).toBe(
        fitted.necklace.pinnedToCloak.sha256,
      );
      expect(fit?.references.has("skirt")).toBe(true);
      expect(
        (
          await resolveFittedOutfit(
            { ...look, layers: [...look.layers].reverse() },
            lookup,
          )
        )?.references,
      ).toEqual(fit?.references);
    }
    const greaves = withSpriteEquipment(base, [
      jacket,
      belt,
      boots,
      chain,
      guard,
      wear("LEGS", "legarmour"),
    ]);
    expect(fittedModelReferences(greaves, lookup)?.get("armarmour")?.sha256).toBe(
      fitted.armarmour.overSleeves.sha256,
    );
  },
);

it.each(["Stubble", "Full Beard", "Long Beard"])(
  "fits %s over a chest plate and strand in either order",
  (trait) => {
    const base = resolveSpriteAppearance({ gender: "Male", attributes: [trait] });
    const worn = withSpriteEquipment(base, [
      { slot: "CHEST", profile: "plate", color: "blue" },
      { slot: "ITEM_1", profile: "beads", color: "gold" },
    ]);
    const fit = fittedModelReferences(worn, lookup);
    expect(fit?.get("beads")?.sha256).toBe(fitted.beads.overPlate.sha256);
    expect(
      fittedModelReferences({ ...worn, layers: [...worn.layers].reverse() }, lookup),
    ).toEqual(fit);
  },
);

it.each(["Male", "Female"])(
  "selects the %s plate cuts for keystone jewelry with headband and greaves",
  (gender) => {
    const base = resolveSpriteAppearance({ gender, attributes: ["Long Hair"] });
    const wear = (slot: string, profile: string) => ({ slot, profile, color: "blue" });
    const armor = [
      wear("HEAD", "headband"),
      wear("CHEST", "plate"),
      wear("LEGS", "legarmour"),
      wear("FEET", "footarmour"),
      wear("HAND_1", "armarmour"),
    ];
    const belt = wear("WAIST", "belt");
    for (const extra of [
      [],
      [belt, wear("KEYSTONE", "bracelet")],
      [belt, wear("KEYSTONE", "necklace"), wear("ITEM_6", "beads")],
      [belt, wear("ITEM_2", "scarf")],
    ]) {
      const look = withSpriteEquipment(base, [...armor, ...extra]);
      const fit = fittedModelReferences(look, lookup);
      expect(fit?.get("armarmour")?.sha256).toBe(fitted.armarmour.overSleeves.sha256);
      expect(
        fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
      ).toEqual(fit);
      if (extra.some((l) => l.profile === "bracelet"))
        expect(fit?.get("bracelet")?.sha256).toBe(fitted.bracelet.overPlate.sha256);
      if (extra.some((l) => l.profile === "necklace"))
        expect(fit?.get("necklace")?.sha256).toBe(fitted.necklace.onPlateBeads.sha256);
      if (extra.some((l) => l.profile === "scarf"))
        expect(fit?.get("scarf")?.sha256).toBe(fitted.scarf.overHighCollar.sha256);
    }
  },
);

it.each(["Male", "Female"])(
  "keeps the %s glasses, mask and saber under horned headwear",
  async (gender) => {
    const starter = resolveSpriteAppearance({ gender, attributes: ["Long Hair"] });
    const glasses = { slot: "glasses", profile: "glasses", color: "black" };
    const mask = { slot: "ITEM_2", profile: "mask", color: "blue" };
    for (const profile of ["helmet-horned", "hood-horned"]) {
      for (const hand of ["HAND_1", "HAND_2"]) {
        const saber = {
          slot: hand,
          profile: "saber",
          color: "gray",
          mirror: hand === "HAND_2",
        };
        const look = withSpriteEquipment(starter, [
          glasses,
          { slot: "HEAD", profile, color: "gold" },
          mask,
          saber,
        ]);
        const fit = await resolveFittedOutfit(look, lookup);
        expect(fit?.references.get("saber")?.sha256).toBe(fitted.saber.source);
        expect(fit?.references.get("glasses")?.sha256).toBe(
          fitted.glasses.manifest.sha256,
        );
        expect(fit?.references.has("mask")).toBe(true);
        expect(
          (
            await resolveFittedOutfit(
              { ...look, layers: [...look.layers].reverse() },
              lookup,
            )
          )?.references,
        ).toEqual(fit?.references);
        await expectChangedArtworkRejected(look, "saber");
      }
    }
  },
);

it.each(["Male", "Female"])(
  "keeps %s headwear and wrist cuts stable across layered armor changes",
  (gender) => {
    const base = resolveSpriteAppearance({
      gender,
      attributes: ["Sharp features", "Long Hair"],
    });
    const wear = (slot: string, profile: string) => ({ slot, profile, color: "blue" });
    const plate = wear("CHEST", "plate");
    const helmet = wear("HEAD", "helmet-horned");
    const kitsune = wear("CHEST", "kitsune-armor");
    const guards = wear("LEGS", "legarmour");
    for (const pieces of [
      [helmet, kitsune, guards, wear("WAIST", "belt"), wear("ITEM_1", "beads")],
      [helmet, wear("CHEST", "leather"), wear("KEYSTONE", "necklace")],
      [
        wear("HEAD", "hood-horned"),
        plate,
        wear("LEGS", "skirt"),
        wear("WAIST", "belt"),
        wear("KEYSTONE", "piercing"),
        wear("ITEM_2", "mask"),
      ],
      [kitsune, guards, wear("HAND_1", "armarmour"), wear("KEYSTONE", "bracelet")],
      [plate, guards, wear("WAIST", "sash"), wear("FEET", "footarmour")],
    ]) {
      const look = withSpriteEquipment(base, pieces);
      const fit = fittedModelReferences(look, lookup);
      expect(fit?.size).toBe(look.layers.length);
      expect(
        fittedModelReferences({ ...look, layers: [...look.layers].reverse() }, lookup),
      ).toEqual(fit);
      if (fit?.has("piercing"))
        expect(fit.get("piercing")?.sha256).toBe(fitted.piercing.onHood.sha256);
      if (fit?.has("bracelet"))
        expect(fit.get("bracelet")?.sha256).toBe(fitted.bracelet.overCuff.sha256);
    }
  },
);

it.each(["Male", "Female"])(
  "keeps %s cloak, brim and cuff fits independent of waist and hand accessories",
  (gender) => {
    const base = resolveSpriteAppearance({ gender, attributes: ["Long Hair"] });
    const wear = (slot: string, profile: string) => ({ slot, profile, color: "red" });
    const belt = wear("WAIST", "belt");
    const pants = wear("LEGS", "pants");
    const mask = wear("ITEM_1", "mask");
    const necklace = wear("KEYSTONE", "necklace");
    for (const [pieces, id, expected] of [
      [
        [
          wear("HEAD", "headband"),
          wear("CHEST", "hooded-cloak"),
          pants,
          belt,
          wear("FEET", "boots"),
          necklace,
        ],
        "necklace",
        fitted.necklace.overCloak,
      ],
      [
        [
          wear("HEAD", "wide-hat"),
          wear("CHEST", "leather"),
          pants,
          belt,
          wear("KEYSTONE", "piercing"),
          mask,
        ],
        "piercing",
        fitted.piercing.withWideHat,
      ],
      [
        [
          wear("HEAD", "mask"),
          wear("CHEST", "kitsune-armor"),
          wear("LEGS", "legarmour"),
          belt,
          wear("HAND_1", "armarmour"),
          wear("KEYSTONE", "bracelet"),
          wear("ITEM_1", "ring"),
        ],
        "bracelet",
        fitted.bracelet.overCuff,
      ],
    ] as const) {
      for (const order of [[...pieces], [...pieces].reverse()]) {
        const look = withSpriteEquipment(base, order);
        const fit = fittedModelReferences(look, lookup);
        expect(fit?.size).toBe(new Set(look.layers.map((l) => l.profile)).size);
        expect(fit?.get(id)?.sha256).toBe(expected.sha256);
      }
    }
  },
);
it("fits stubble and a full beard inside a horned jacket hood", () => {
  for (const trait of ["Stubble", "Full Beard", "Long Beard"]) {
    const base = resolveSpriteAppearance({ gender: "Male", attributes: [trait] });
    const worn = withSpriteEquipment(base, [
      { slot: "HEAD", profile: "hood-horned", color: "blue" },
      { slot: "CHEST", profile: "leather", color: "blue" },
      { slot: "LEGS", profile: "legarmour", color: "gray" },
      { slot: "WAIST", profile: "skirt", color: "gray" },
    ]);
    const refs = fittedModelReferences(worn, lookup);
    if (trait !== "Long Beard") expect(refs?.size).toBe(worn.layers.length);
    else expect(refs).toBeUndefined();
  }
});

it("fits a wide hat strap around a full beard above plate in either order", () => {
  const base = resolveSpriteAppearance({ gender: "Male", attributes: ["Full Beard"] });
  const hat = { slot: "HEAD", profile: "wide-hat", color: "black" };
  const plate = { slot: "CHEST", profile: "plate", color: "gray" };
  const beads = { slot: "ITEM_2", profile: "beads", color: "white" };
  for (const gear of [
    [hat, plate],
    [plate, hat],
  ]) {
    const worn = withSpriteEquipment(base, gear);
    expect(fittedModelReferences(worn, lookup)?.get("beard-full")?.sha256).toBe(
      fitted["beard-full"].withOpenCollar.sha256,
    );
    expect(beardFitFor("beard-full", worn.layers)?.contour).toBe("strap");
    expect(beardFitFor("beard-full", [...gear, beads])).toBeUndefined();
  }
});

it("keeps a scarf clear of stubble without lowering the armor beneath it", () => {
  const scarf = { slot: "ITEM_6", profile: "scarf", color: "black" };
  const chain = { slot: "KEYSTONE", profile: "necklace", color: "gold" };
  const plate = { slot: "CHEST", profile: "plate", color: "blue" };
  const stubble = resolveSpriteAppearance({ gender: "Male", attributes: ["Stubble"] });
  const armored = withSpriteEquipment(stubble, [plate, scarf]);
  expect(fittedModelReferences(armored, lookup)?.has("scarf")).toBe(true);
  expect(beardFitFor(facialHairStyleProfiles.Stubble, armored.layers)?.lowered).toEqual(
    new Set(["scarf"]),
  );
  for (const gear of [
    [scarf, chain],
    [chain, scarf],
  ]) {
    const refs = fittedModelReferences(withSpriteEquipment(stubble, gear), lookup);
    expect(refs?.get("necklace")?.sha256).toBe(fitted.necklace.onLowerBeads.sha256);
    expect(beardFitFor(facialHairStyleProfiles["Full Beard"], gear)).toBeUndefined();
  }
});

it("fits a pendant and a strand together under facial hair in either order", () => {
  const cloak = { slot: "CHEST", profile: "hooded-cloak", color: "black" };
  const necklace = { slot: "KEYSTONE", profile: "necklace", color: "gold" };
  const beads = { slot: "ITEM_2", profile: "beads", color: "white" };
  for (const pair of [
    [necklace, beads],
    [beads, necklace],
  ]) {
    const shirt = resolveSpriteAppearance({
      gender: "Male",
      attributes: ["Full Beard"],
    });
    const refs = fittedModelReferences(withSpriteEquipment(shirt, pair), lookup);
    expect(refs?.get("necklace")?.sha256).toBe(fitted.necklace.onLowerBeads.sha256);
    const stubble = resolveSpriteAppearance({
      gender: "Male",
      attributes: ["Stubble"],
    });
    const worn = withSpriteEquipment(stubble, [
      cloak,
      { slot: "LEGS", profile: "pants", color: "gray" },
      ...pair,
    ]);
    const layered = fittedModelReferences(worn, lookup);
    expect(layered?.get("necklace")?.sha256).toBe(fitted.necklace.onPlateBeads.sha256);
    expect(layered?.get("beads")?.sha256).toBe(fitted.beads.overCloak.sha256);
    expect(
      beardFitFor(facialHairStyleProfiles["Full Beard"], worn.layers),
    ).toBeUndefined();
  }
});

it.each(["Male", "Female"])(
  "keeps the %s belted fox skirt on the fitted rig with boots",
  (gender) => {
    const base = resolveSpriteAppearance({ gender, attributes: ["Long Hair"] });
    const skirt = { slot: "LEGS", profile: "VdFaEliF0d6rz-1orjL6S", color: "black" };
    const belt = { slot: "WAIST", profile: "belt", color: "black" };
    const boots = { slot: "FEET", profile: "boots", color: "black" };
    const coat = { slot: "CHEST", profile: "leather", color: "brown" };
    const ears = { slot: "HEAD", profile: "ce0mFLGVHWramfRoOzc-g", color: "black" };
    for (const outfit of [
      [skirt, coat, ears],
      [skirt, ears, { slot: "bandana", profile: "bandana", color: "blue" }],
      [
        { ...skirt, slot: "CHEST" },
        { slot: "LEGS", profile: "pants", color: "blue" },
      ],
    ]) {
      const layers = [...outfit, boots, belt];
      const worn = withSpriteEquipment(base, layers);
      const refs = fittedModelReferences(worn, lookup);
      expect(refs?.get(skirt.profile)?.sha256).toBe(
        fitted["VdFaEliF0d6rz-1orjL6S"].manifest.sha256,
      );
      expect(refs?.has("boots")).toBe(true);
      expect(refs?.has("belt")).toBe(true);
      expect(
        fittedModelReferences(withSpriteEquipment(base, [...layers].reverse()), lookup),
      ).toEqual(refs);
      expect(
        fittedModelReferences(worn, (id) =>
          id === skirt.profile ? lookup("skirt") : lookup(id),
        ),
      ).toBeUndefined();
    }
    expect(
      fittedModelReferences(
        withSpriteEquipment(base, [
          { ...skirt, slot: "CHEST" },
          { slot: "LEGS", profile: "legarmour", color: "gray" },
          belt,
          boots,
        ]),
        lookup,
      ),
    ).toBeUndefined();
  },
);

it.each(["Male", "Female"])(
  "keeps the %s scarf clasp on the tucked fold and the jacket pendant on its panel",
  (gender) => {
    const base = resolveSpriteAppearance({ gender });
    const wear = (slot: string, profile: string) => ({ slot, profile, color: "black" });
    const scarf = wear("ITEM_5", "scarf");
    const necklace = wear("KEYSTONE", "necklace");
    const belt = wear("WAIST", "belt");
    const greaves = [wear("LEGS", "legarmour"), wear("FEET", "footarmour"), belt];
    const headband = wear("HEAD", "headband");
    const hood = wear("HEAD", "hood-horned");
    for (const [jewel, layers] of [
      [
        "necklace",
        [
          headband,
          wear("CHEST", "kitsune-armor"),
          ...greaves,
          wear("ITEM_4", "mask"),
          scarf,
          necklace,
        ],
      ],
      [
        "beads",
        [
          headband,
          wear("CHEST", "plate"),
          ...greaves,
          wear("piercing", "piercing"),
          scarf,
          wear("ITEM_4", "beads"),
        ],
      ],
    ] as const) {
      const refs = fittedModelReferences(
        withSpriteEquipment(base, [...layers]),
        lookup,
      );
      expect(tuckedClaspFor(refs)).toBe(jewel);
      expect(refs?.get("scarf")?.sha256).toBe(fitted.scarf.withHeadwear.sha256);
      expect(refs?.get(jewel)?.sha256).toBe(fitted[jewel].withHighScarf.sha256);
      expect(
        fittedModelReferences(withSpriteEquipment(base, [...layers].reverse()), lookup),
      ).toEqual(refs);
    }
    const jacket = [
      hood,
      wear("CHEST", "leather"),
      wear("LEGS", "skirt"),
      wear("FEET", "boots"),
      belt,
      necklace,
    ];
    const wrapped = fittedModelReferences(
      withSpriteEquipment(base, [...jacket, scarf]),
      lookup,
    );
    expect(wrapped?.get("scarf")?.sha256).toBe(fitted.scarf.aroundHood.sha256);
    expect(wrapped?.get("necklace")?.sha256).toBe(fitted.necklace.pinnedToCloak.sha256);
    expect(tuckedClaspFor(wrapped)).toBeUndefined();
    const stacked = fittedModelReferences(
      withSpriteEquipment(base, [...jacket, wear("ITEM_1", "beads")]),
      lookup,
    );
    expect(stacked?.get("necklace")).toEqual(wrapped?.get("necklace"));
    expect(stacked?.get("beads")?.sha256).toBe(fitted.beads.withLowScarf.sha256);
    expect(
      fittedModelReferences(
        withSpriteEquipment(base, [...jacket, scarf, wear("ITEM_1", "beads")]),
        lookup,
      ),
    ).toBeUndefined();
  },
);

it("keeps the wrap and beads with long ears on kitsune armor", () => {
  const base = resolveSpriteAppearance({ gender: "Female", attributes: ["Long Hair"] });
  const worn = withSpriteEquipment(base, [
    { slot: "bandana", profile: "bandana", color: "black" },
    { slot: "HEAD", profile: "ce0mFLGVHWramfRoOzc-g", color: "black" },
    { slot: "CHEST", profile: "kitsune-armor", color: "black" },
    { slot: "LEGS", profile: "legarmour", color: "gray" },
    { slot: "FEET", profile: "footarmour", color: "gray" },
    { slot: "HAND_2", profile: "armarmour", color: "gray", mirror: true },
    { slot: "WAIST", profile: "belt", color: "black" },
    { slot: "ITEM_1", profile: "beads", color: "white" },
  ]);
  const refs = fittedModelReferences(worn, lookup);
  expect(refs?.has("bandana")).toBe(true);
  expect(refs?.has("ce0mFLGVHWramfRoOzc-g")).toBe(true);
  expect(refs?.get("beads")?.sha256).toBe(fitted.beads.overKitsuneArmor.sha256);
});

it.each(["Male", "Female"] as const)(
  "keeps the %s head guard with fox tails and the waist belt with fitted headwear",
  async (gender) => {
    const base = resolveSpriteAppearance({ gender });
    const pairs = [
      ...foxTails.map((profile) => [
        { slot: "HEAD", profile: "headband", color: "black" },
        { slot: "LEGS", profile, color: "blue" },
      ]),
      ...[...foxEars, "hood", "hood-horned", "helmet-horned"].map((profile) => [
        { slot: "HEAD", profile, color: "black" },
        { slot: "WAIST", profile: "belt", color: "brown" },
      ]),
    ];
    for (const pair of pairs) {
      const worn = withSpriteEquipment(base, pair);
      if (gender === "Female" && pair.some((item) => item.profile === longFoxEars))
        expect(starterPairFit(worn)).toBe("longBelt");
      const resolved = await resolveWornOutfit(worn, lookup);
      expect(resolved?.appearance).toEqual(worn);
      expect(
        fittedModelReferences(withSpriteEquipment(base, [...pair].reverse()), lookup),
      ).toEqual(resolved?.references);
    }
  },
);

it.each(["Male", "Female"] as const)(
  "preserves %s starter pairs, dyes and shapes in either equip order",
  async (gender) => {
    const base = resolveSpriteAppearance({ gender });
    const leather = {
      slot: "CHEST",
      profile: "leather",
      color: "brown",
      materialColors: { trim: "gold" },
    };
    const belt = { slot: "WAIST", profile: "belt", color: "brown" };
    const pairs = [
      ...[foxTailShorts, foxTailSkirt].flatMap((profile) =>
        [leather, belt].map((anchor) => [
          anchor,
          { slot: "LEGS", profile, color: "blue" },
        ]),
      ),
      [leather, { slot: "LEGS", profile: foxTailPants, color: "blue" }],
      ...[...foxEars, "wide-hat", "hood", "hood-horned"].map((profile) => [
        leather,
        { slot: "HEAD", profile, color: "black" },
      ]),
      ...[...foxTails, "skirt"].map((profile) => [
        { slot: "FEET", profile: "boots", color: "black" },
        { slot: "LEGS", profile, color: "blue" },
      ]),
    ];
    for (const pair of pairs) {
      const worn = withSpriteEquipment(base, pair);
      const resolved = await resolveWornOutfit(worn, lookup);
      expect(resolved?.appearance).toEqual(worn);
      for (const { profile } of pair)
        expect(resolved?.references.has(profile)).toBe(true);
      for (const hood of ["hood", "hood-horned"] as const)
        if (pair.some((item) => item.profile === hood))
          expect(resolved?.references.get(hood)?.sha256).toBe(
            fitted[hood].aboveCollar.sha256,
          );
      const reverse = withSpriteEquipment(base, [...pair].reverse());
      expect(fittedModelReferences(reverse, lookup)).toEqual(resolved?.references);
      expect(starterPairFit(worn)).toBeDefined();
      expect(starterPairFit(reverse)).toBe(starterPairFit(worn));
      expect(
        starterPairFit(
          withSpriteEquipment(base, [
            ...pair,
            { slot: "KEYSTONE", profile: "necklace", color: "gold" },
          ]),
        ),
      ).toBeUndefined();
    }
  },
);

it("fits chest-slot fox shorts over trousers only with the matching boots and belt", () => {
  const base = resolveSpriteAppearance({ gender: "Female", attributes: ["Long Hair"] });
  const shorts = { slot: "CHEST", profile: "AOIDPvY_Ko3lPbdUxofKL", color: "green" };
  const layers = [
    { slot: "LEGS", profile: "pants", color: "black" },
    { slot: "WAIST", profile: "belt", color: "black" },
    { slot: "FEET", profile: "boots", color: "black" },
  ];
  const fit = (pieces: typeof layers) =>
    fittedModelReferences(withSpriteEquipment(base, [shorts, ...pieces]), lookup);
  expect(fit(layers)?.has(shorts.profile)).toBe(true);
  for (const piece of layers)
    expect(fit(layers.filter((l) => l !== piece))).toBeUndefined();
});

it("keeps the boxed goatee inside a horned helmet over plate", () => {
  const base = resolveSpriteAppearance({
    gender: "Male",
    attributes: ["Sharp features", "Long Hair", "Boxed Goatee"],
  });
  const worn = withSpriteEquipment(base, [
    { slot: "HEAD", profile: "helmet-horned", color: "gold" },
    { slot: "CHEST", profile: "plate", color: "gold" },
    { slot: "LEGS", profile: "pants", color: "black" },
    { slot: "FEET", profile: "footarmour", color: "gold" },
    { slot: "WAIST", profile: "skirt", color: "brown" },
  ]);
  expect(
    fittedModelReferences(worn, lookup)?.has(facialHairStyleProfiles["Boxed Goatee"]),
  ).toBe(true);
});

it.each(["Male", "Female"])(
  "keeps the %s arming sword variant on its selected hand",
  async (gender) => {
    const base = resolveSpriteAppearance({ gender });
    for (const slot of ["HAND_1", "HAND_2"] as const) {
      const blade = {
        slot,
        profile: "sword-arming",
        mirror: slot === "HAND_2",
        color: "original",
      };
      const look = withSpriteEquipment(base, [blade]);
      const worn = await resolveWornOutfit(look, lookup);
      expect(worn?.references.get(blade.profile)).toEqual(
        characterManifestReferenceValidator.parse(fitted["sword-arming"].manifest),
      );
      expect(worn?.appearance.layers).toEqual(look.layers);
    }
  },
);

it.each(["Male", "Female"])(
  "keeps the %s body and equipped weapon when a new accessory cannot fit",
  async (gender) => {
    const base = resolveSpriteAppearance({ gender });
    const weapon = { slot: "HAND_1", profile: "katana", color: "original" };
    const extra = { slot: "ITEM_1", profile: "unknown-accessory", color: "original" };
    const appearance = withSpriteEquipment(base, [extra, weapon]);
    const original = structuredClone(appearance);
    const expected = await resolveFittedOutfit(
      withSpriteEquipment(base, [weapon]),
      lookup,
    );
    expect(expected?.references.has("katana")).toBe(true);
    expect(await resolveFittedOutfit(appearance, lookup)).toBeUndefined();
    expect(await resolveWornOutfit(appearance, lookup)).toEqual(expected);
    expect(appearance).toEqual(original);
    const preview = withSpriteEquipment(base, [{ ...extra, slot: "preview" }]);
    expect(await resolveWornOutfit(preview, lookup)).toBeUndefined();
  },
);
