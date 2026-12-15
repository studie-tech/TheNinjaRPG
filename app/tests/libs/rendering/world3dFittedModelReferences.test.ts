import { expect, it } from "bun:test";
import fitted from "@/drizzle/data/characterModels/fitted.json";
import {
  resolveSpriteAppearance,
  withSpriteEquipment,
} from "@/libs/characterSprites/appearance";
import { fittedModelReferences } from "@/libs/rendering/world3d/fittedModelReferences";
import { characterManifestReferenceValidator } from "@/validators/characterManifest";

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
    expect(
      fittedModelReferences(
        { ...starter, layers: starter.layers.filter((l) => l !== layer) },
        lookup,
      ),
    ).toBeUndefined();
  }
  for (const extra of [
    { slot: "CHEST", profile: "leather" },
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
