import { describe, expect, it } from "bun:test";
import { BufferAttribute, BufferGeometry } from "three";
import motionReferences from "@/drizzle/data/characterModels/animations.json";
import offhandReferences from "@/drizzle/data/characterModels/offhandAnimations.json";
import {
  characterModelAppearancePlan,
  characterModelLayoutsMatch,
  characterModelMotionPlan,
} from "@/libs/rendering/world3d/characterAppearance";
import { colorCharacterGeometry } from "@/libs/rendering/world3d/characterColors";
import {
  fitBeardContour,
  fitCharacterBandana,
  fitCharacterJawContour,
  fitHoodFrames,
  fitMaskUnderHood,
  fitPlateJewelry,
  foldCharacterHood,
  liftBeadsOverPendant,
  liftHoodEdge,
  lowerCharacterCollar,
  tuckCharacterHair,
} from "@/libs/rendering/world3d/characterJawContour";
import {
  fitCharacterSeparates,
  maskCharacterRegions,
  pinTrouserPouch,
} from "@/libs/rendering/world3d/modelRegions";
import { characterBodyParts } from "@/validators/characterAsset";
import type { CharacterModelProfile } from "@/validators/characterModel";
import type { SpriteAppearance } from "@/validators/characterSprites";
import {
  nativeCharacterAnimations,
  nativeCharacterEquipment,
  nativeCharacterModel,
} from "../../setup/nativeCharacterModel";

const profile = (
  id: string,
  metadata: Partial<CharacterModelProfile["metadata"]> = {},
): CharacterModelProfile => {
  const handheld = ["sword", "bow", "patrol-leaf-spear"].includes(id);
  const variant = (body: string, hand: string) => ({
    media: {
      url: `https://uploadthing.b-cdn.net/f/${id}-${body}-${hand}`,
      sha256: "a".repeat(64),
      bytes: 100,
      decodedBytes: 100,
    },
    parts: [{ node: `${body}-${hand}`, skinned: !handheld }],
    attachments: handheld
      ? [{ node: hand, bone: hand === "right" ? "hand_r" : "hand_l" }]
      : [],
  });
  return {
    version: 1,
    format: "model",
    profile: id,
    metadata: {
      category: "equipment",
      replacementSlots: [],
      defaultColor: "gray",
      defaultEyes: "blue",
      ...metadata,
    },
    identity: {
      skin: { olive: [0.2, 0.3, 0.4] },
      hair: { yellow: [0.5, 0.6, 0.7] },
      eyes: { green: [0.1, 0.2, 0.3] },
    },
    variants: {
      male: { main: [variant("male", "right")], offhand: [variant("male", "left")] },
      female: {
        main: [variant("female", "right")],
        offhand: [variant("female", "left")],
      },
    },
  };
};

describe("3D appearance selection", () => {
  it("keeps the gem clear of a main grip through stowing and hand changes", () => {
    const base = profile("body", { category: "body" });
    const gem = profile("gem");
    const weapon = profile("sword");
    const definitions = new Map([base, gem, weapon].map((p) => [p.profile, p]));
    for (const body of ["male", "female"] as const) {
      const variants = weapon.variants[body];
      variants.stowed = {
        animations: ["walk"],
        main: [{ ...variants.main[0]!, attachments: [] }],
      };
      const mounted = (mirror: boolean, animation: "idle" | "walk") =>
        characterModelAppearancePlan(
          {
            version: 1,
            body,
            layers: [
              { profile: "body", slot: "body", color: "light" },
              { profile: "gem", slot: "ITEM_1", color: "blue" },
              {
                profile: "sword",
                slot: mirror ? "HAND_2" : "HAND_1",
                mirror,
                color: "gray",
              },
            ],
          },
          definitions,
          animation,
          true,
        ).some((piece) => piece.accessoryFit === "handGem");
      expect(mounted(false, "idle")).toBe(true);
      expect(mounted(false, "walk")).toBe(true);
      expect(mounted(true, "idle")).toBe(false);
    }
  });

  it("fits the stone around each rig's own hand centre", () => {
    for (const x of [-0.2705, -0.252]) {
      const geometry = new BufferGeometry();
      geometry.setAttribute(
        "position",
        new BufferAttribute(
          new Float32Array([x - 0.04, 0.74, 0.02, x + 0.04, 0.84, 0.1]),
          3,
        ),
      );
      fitCharacterSeparates(geometry, { accessoryFit: "handGem" });
      const points = geometry.getAttribute("position");
      expect(points.getX(1) - points.getX(0)).toBeCloseTo(0.0288, 5);
      expect((points.getX(0) + points.getX(1)) / 2).toBeCloseTo(x - 0.019, 5);
      expect((points.getY(0) + points.getY(1)) / 2).toBeCloseTo(0.829, 5);
      expect((points.getZ(0) + points.getZ(1)) / 2).toBeCloseTo(0.02, 5);
    }
  });

  it("selects the physical hand for equipment authored on fitted joints", () => {
    const base = nativeCharacterModel("body");
    base.metadata.category = "body";
    const item = nativeCharacterEquipment(base);
    const variants = item.variants.male;
    variants.main[0]!.attachments[0]!.bone = "hand1";
    variants.offhand![0]!.attachments[0]!.bone = "hand-1";
    const definitions = new Map([base, item].map((p) => [p.profile, p]));
    for (const mirror of [false, true]) {
      const plan = characterModelAppearancePlan(
        {
          version: 1,
          body: "male",
          layers: [
            { profile: "body", slot: "body", color: "light" },
            {
              profile: item.profile,
              slot: mirror ? "HAND_2" : "HAND_1",
              color: "gray",
              mirror,
            },
          ],
        },
        definitions,
        "walk",
        true,
      );
      const held = plan.find((piece) => piece.motionPriority !== undefined);
      expect(held?.variant.attachments[0]?.bone).toBe(mirror ? "hand1" : "hand-1");
    }
  });

  it("uses fitted finger animation for both pieces of a paired layer", () => {
    const base = nativeCharacterModel("body");
    base.metadata.category = "body";
    const pair = nativeCharacterEquipment(base);
    const variants = pair.variants.male;
    variants.main.push(...variants.offhand!);
    for (const [i, piece] of variants.main.entries()) {
      piece.attachments[0]!.grip = [
        { bone: i === 0 ? "thumb_01_r" : "thumb_01_l", rotation: [0, 0, 0, 1] },
      ];
    }
    const definitions = new Map([base, pair].map((p) => [p.profile, p]));
    const appearance: SpriteAppearance = {
      version: 1,
      body: "male",
      layers: [
        { profile: "body", slot: "body", color: "light" },
        { profile: pair.profile, slot: "HAND_1", color: "gray" },
      ],
    };
    const plan = (fitted: boolean) =>
      characterModelAppearancePlan(appearance, definitions, "walk", fitted);
    const fitted = plan(true);
    expect(fitted.filter((piece) => piece.motionPriority !== undefined)).toHaveLength(
      1,
    );
    expect(characterModelMotionPlan(fitted, base, "male").grips).toHaveLength(0);
    expect(characterModelMotionPlan(plan(false), base, "male").grips).toHaveLength(2);
  });

  it.each(["male", "female"] as const)(
    "stows either physical %s weapon without reserving a hand or retaining its finger grip",
    (body) => {
      const base = nativeCharacterModel("body"),
        weapon = nativeCharacterEquipment(base),
        bow = profile("bow", { twoHandedAnimations: ["shoot"] });
      base.metadata.category = "body";
      base.metadata.replacesBodyParts = ["hands"];
      weapon.metadata.replacesBodyParts = ["hands"];
      const variants = weapon.variants[body];
      for (const [pieces, hand] of [
        [variants.main, "r"],
        [variants.offhand!, "l"],
      ] as const)
        pieces[0]!.attachments[0]!.grip = [
          {
            bone: `thumb_01_${hand}`,
            rotation: [0, 0, 0, 1],
          },
        ];
      const worn = (piece: (typeof variants.main)[number]) => ({
        ...piece,
        attachments: piece.attachments.map(({ node }) => ({
          node,
          bone: "pelvis",
          dropOnDefeat: false,
        })),
      });
      variants.stowed = {
        animations: ["shoot", "punch"],
        main: variants.main.map(worn),
        offhand: variants.offhand!.map(worn),
      };
      const definitions = new Map([base, weapon, bow].map((p) => [p.profile, p]));
      for (const mirror of [false, true]) {
        const appearance: SpriteAppearance = {
          version: 1,
          body,
          layers: [
            { profile: "body", slot: "body", color: "light" },
            { profile: weapon.profile, slot: "HAND_1", color: "gray", mirror },
            { profile: "bow", slot: "HAND_2", color: "gray", mirror: !mirror },
          ],
        };
        const held = characterModelAppearancePlan(appearance, definitions, "walk"),
          shooting = characterModelAppearancePlan(appearance, definitions, "shoot");
        expect(characterModelMotionPlan(held, base, body).grips).toHaveLength(1);
        const fittedPlan = characterModelAppearancePlan(
          appearance,
          definitions,
          "walk",
          true,
        );
        expect(characterModelMotionPlan(fittedPlan, base, body).grips).toHaveLength(0);
        expect(fittedPlan.map((piece) => piece.variant)).toEqual(
          held.map((piece) => piece.variant),
        );
        expect(characterModelMotionPlan(held, base, body).grips).toHaveLength(1);
        expect(held[0]?.hiddenRegions?.size).toBe(1);
        expect(shooting[0]?.hiddenRegions?.size).toBe(0);
        const stowed = shooting.find(
          (part) =>
            part.variant ===
            (mirror ? variants.stowed!.offhand : variants.stowed!.main)![0],
        );
        expect(stowed).toBeDefined();
        expect(stowed?.motionPriority).toBeUndefined();
        expect(shooting).toHaveLength(3);
        expect(characterModelMotionPlan(shooting, base, body).grips).toHaveLength(0);
        expect(characterModelLayoutsMatch(held, shooting)).toBe(false);
        expect(
          characterModelLayoutsMatch(
            held,
            characterModelAppearancePlan(appearance, definitions, "slash"),
          ),
        ).toBe(true);
        appearance.layers.pop();
        const punching = characterModelAppearancePlan(appearance, definitions, "punch");
        expect(punching.at(-1)?.variant).toBe(stowed?.variant);
        expect(characterModelMotionPlan(punching, base, body).motions).toBeUndefined();
      }
    },
  );
  it.each(["male", "female"] as const)(
    "uses the held hand for ordinary %s weapon actions while retaining relaxed travel poses",
    (body) => {
      const base = nativeCharacterModel("body");
      base.metadata.category = "body";
      base.variants[body].main[0]!.media.sha256 = offhandReferences[body].rigSha256;
      const weapon = nativeCharacterEquipment(base);
      delete weapon.variants[body].motionSets;
      const definitions = new Map([base, weapon].map((p) => [p.profile, p]));
      const look: SpriteAppearance = {
        version: 1,
        body,
        layers: [
          { profile: "body", slot: "body", color: "light" },
          { profile: "weapon", slot: "HAND_1", color: "gray", mirror: true },
        ],
      };
      const motions = () =>
        characterModelMotionPlan(
          characterModelAppearancePlan(look, definitions, "slash"),
          base,
          body,
        ).motions;
      expect(motions()?.slash).toEqual(offhandReferences[body].animations.slash);
      expect(motions()?.block).toEqual(offhandReferences[body].animations.block);
      expect(motions()?.walk).toBe(motionReferences[body].walk);
      expect(motions()?.idle).toBe(motionReferences[body].idle);
      expect(motions()?.die).toBe(motionReferences[body].die);
      look.layers.push({ profile: "weapon", slot: "HAND_2", color: "gray" });
      expect(motions()?.slash).toEqual(offhandReferences[body].animations.slash);
      look.layers[1]!.mirror = false;
      look.layers[2]!.mirror = true;
      look.layers.reverse();
      expect(motions()).toBeUndefined();
      look.layers = [
        { profile: "body", slot: "body", color: "light" },
        { profile: "weapon", slot: "HAND_1", color: "gray", mirror: true },
      ];
      base.variants[body].animations = nativeCharacterAnimations();
      expect(motions()).toBe(base.variants[body].animations);
      delete base.variants[body].animations;
      weapon.metadata.twoHandedAnimations = ["shoot"];
      weapon.variants[body].main = weapon.variants[body].offhand!;
      const shooting = characterModelAppearancePlan(look, definitions, "shoot");
      expect(characterModelMotionPlan(shooting, base, body).motions).toBeUndefined();
      expect(
        characterModelLayoutsMatch(
          shooting,
          characterModelAppearancePlan(look, definitions, "slash"),
        ),
      ).toBe(false);
      delete weapon.metadata.twoHandedAnimations;
      weapon.variants[body].offhand![0]!.attachments.push({
        node: "two-hand-support",
        bone: "hand_r",
      });
      expect(motions()).toBeUndefined();
      weapon.variants[body].offhand![0]!.attachments.pop();
      base.variants[body].main[0]!.media.sha256 = "f".repeat(64);
      expect(motions()).toBeUndefined();
    },
  );
  it("reloads motion selection when a thrown item takes priority without changing physical pieces", () => {
    const body = nativeCharacterModel("body"),
      primary = nativeCharacterEquipment(body, "sword"),
      thrown = nativeCharacterEquipment(body, "knife");
    body.metadata.category = "body";
    const definitions = new Map([body, primary, thrown].map((p) => [p.profile, p]));
    const appearance: SpriteAppearance = {
      version: 1,
      body: "male",
      layers: [
        { profile: "body", slot: "body", color: "light" },
        { profile: primary.profile, slot: "HAND_1", color: "gray" },
        { profile: thrown.profile, slot: "THROWN", color: "gray", mirror: true },
      ],
    };
    const walking = characterModelAppearancePlan(appearance, definitions, "walk"),
      throwing = characterModelAppearancePlan(appearance, definitions, "throw");
    expect(walking.map((p) => p.variant)).toEqual(throwing.map((p) => p.variant));
    expect(characterModelLayoutsMatch(walking, throwing)).toBe(false);
  });
  it.each(["beard-full", "mask", "wide-hat"])(
    "only adjusts the fitted %s on a non-neutral jaw",
    (id) => {
      const beard = id === "beard-full";
      const accessory = profile(id, { category: beard ? "beard" : "equipment" });
      const plan = (face: string, fitted: boolean) =>
        characterModelAppearancePlan(
          {
            version: 1,
            body: "male",
            layers: [
              { slot: "head", profile: face, color: "light" },
              { slot: beard ? "beard" : "HEAD", profile: id, color: "black" },
            ],
          },
          new Map([
            [face, profile(face, { category: "head" })],
            [id, accessory],
          ]),
          "idle",
          fitted,
        ).map((piece) => piece.jawContour);
      expect(plan("head-round", true)).toEqual([undefined, "head-round"]);
      expect(plan("head-hard", true)).toEqual([undefined, undefined]);
      expect(plan("head-round", false)).toEqual([undefined, undefined]);
    },
  );

  it.each(["plate", "kitsune-armor"])(
    "only lowers the fitted %s collar for the long male chin",
    (id) => {
      const lowered = (body: SpriteAppearance["body"], face: string, fitted: boolean) =>
        characterModelAppearancePlan(
          {
            version: 1,
            body,
            layers: [
              { slot: "head", profile: face, color: "light" },
              { slot: "CHEST", profile: id, color: "gray" },
            ],
          },
          new Map([
            [face, profile(face, { category: "head" })],
            [id, profile(id, { category: "equipment" })],
          ]),
          "idle",
          fitted,
        ).map((piece) => piece.collarDrop);
      expect(lowered("male", "head-elderly", true)).toEqual([0, 0.008]);
      expect(lowered("female", "head-elderly", true)).toEqual([0, 0]);
      expect(lowered("male", "head-round", true)).toEqual([0, 0]);
      expect(lowered("male", "head-elderly", false)).toEqual([0, 0]);
    },
  );
  it.each(["male", "female"] as const)(
    "lowers the fitted %s leather collar only under a mask",
    (body) => {
      const drops = (fitted: boolean, masked: boolean) =>
        characterModelAppearancePlan(
          {
            version: 1,
            body,
            layers: [
              { slot: "CHEST", profile: "leather", color: "brown" },
              ...(masked
                ? [{ slot: "ITEM_1", profile: "mask", color: "red" as const }]
                : []),
            ],
          },
          new Map(
            ["leather", "mask"].map((id) => [
              id,
              profile(id, { category: "equipment" }),
            ]),
          ),
          "idle",
          fitted,
        ).map((piece) => piece.collarDrop);
      expect(drops(true, true)).toEqual([0.018, 0]);
      expect(drops(false, true)).toEqual([0, 0]);
      expect(drops(true, false)).toEqual([0]);
    },
  );
  it("tucks the mask into a raised hood without shifting its bridge or rear straps", () => {
    const fit = (top: string, hood: string, fitted = true) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "male",
          layers: [
            { slot: "CHEST", profile: top, color: "black" },
            { slot: "HEAD", profile: hood, color: "black" },
            { slot: "ITEM_1", profile: "mask", color: "red" },
          ],
        },
        new Map([top, hood, "mask"].map((id) => [id, profile(id)])),
        "walk",
        fitted,
      );
    const jacket = fit("rugged-flak-jacket", "hood-horned");
    expect(jacket.map((p) => p.tuckMask)).toEqual([false, false, true]);
    expect(jacket.map((p) => p.collarDrop)).toEqual([0.012, 0, 0]);
    expect(fit("plate", "hood")[2]?.tuckMask).toBe(true);
    expect(fit("robe", "hood")[2]?.tuckMask).toBe(false);
    expect(fit("plate", "hood", false)[2]?.tuckMask).toBe(false);
    const geometry = new BufferGeometry();
    const vertices = new BufferAttribute(
      new Float32Array([0, 1.58, 0.11, -0.08, 1.5, 0.075, 0.08, 1.57, -0.01]),
      3,
    );
    geometry.setAttribute("position", vertices);
    fitMaskUnderHood(geometry);
    expect(vertices.getY(0)).toBeCloseTo(1.58, 5);
    expect(vertices.getX(1)).toBeCloseTo(-0.072, 5);
    expect(vertices.getY(1)).toBeCloseTo(1.516, 5);
    expect(vertices.getX(2)).toBeCloseTo(0.08, 5);
  });
  it("keeps the folded cloak below the flared helmet without lowering the cape", () => {
    const plan = characterModelAppearancePlan(
      {
        version: 1,
        body: "female",
        layers: [
          { slot: "CHEST", profile: "hooded-cloak", color: "black" },
          { slot: "HEAD", profile: "helmet-horned", color: "gold" },
        ],
      },
      new Map([
        ["hooded-cloak", profile("hooded-cloak")],
        ["helmet-horned", profile("helmet-horned", { category: "headgear" })],
      ]),
      "die",
      true,
      "shoulders",
    );
    expect(plan[0]?.hoodFold).toBe("helmet");
    expect(plan[1]?.hoodFold).toBeUndefined();
    const geometry = new BufferGeometry();
    const vertices = new BufferAttribute(
      new Float32Array([0, 1.46, -0.1, 0, 1.37, -0.1, 0, 1.25, -0.1]),
      3,
    );
    geometry.setAttribute("position", vertices);
    foldCharacterHood(geometry, "helmet");
    expect(vertices.getY(0)).toBeCloseTo(1.436, 5);
    expect(vertices.getY(1)).toBeCloseTo(1.358, 5);
    expect(vertices.getY(2)).toBe(1.25);
    expect(geometry.boundingBox?.max.y).toBeCloseTo(1.436, 5);
  });
  it("lowers both sides of the cloak rim beneath a scarf without pulling the cape", () => {
    const geometry = new BufferGeometry();
    const vertices = new BufferAttribute(
      new Float32Array([0, 1.46, -0.16, 0, 1.37, 0.1, 0.15, 1.25, -0.16]),
      3,
    );
    geometry.setAttribute("position", vertices);
    foldCharacterHood(geometry, "scarf");
    expect(vertices.getY(0)).toBeCloseTo(1.41, 5);
    expect(vertices.getY(1)).toBeCloseTo(1.345, 5);
    expect(vertices.getY(2)).toBe(1.25);
    expect(geometry.boundingBox?.max.y).toBeCloseTo(1.41, 5);
  });
  it.each(["shoulders", "tail"] as const)(
    "folds only the upper hood behind the clasp for %s",
    (fit) => {
      const geometry = new BufferGeometry();
      const vertices = new BufferAttribute(
        new Float32Array([0, 1.56, -0.16, 0, 1.56, 0.12, 0, 1.25, -0.16]),
        3,
      );
      geometry.setAttribute("position", vertices);
      foldCharacterHood(geometry, fit);
      expect(vertices.getY(0)).toBeCloseTo(fit === "tail" ? 1.455 : 1.5, 5);
      expect(vertices.getZ(0)).toBeCloseTo(fit === "tail" ? -0.172 : -0.19, 5);
      expect(vertices.getY(1)).toBeCloseTo(1.56, 5);
      expect(vertices.getY(2)).toBe(1.25);
      expect(geometry.boundingBox?.min.z).toBeCloseTo(
        fit === "tail" ? -0.172 : -0.19,
        5,
      );
      expect(geometry.getAttribute("normal").array.every(Number.isFinite)).toBe(true);
    },
  );

  it.each(["male", "female"] as const)(
    "keeps %s beard roots on the jaw and lowers the necklace with its collar",
    (body) => {
      const choose = (id: string, fitted: boolean) =>
        characterModelAppearancePlan(
          {
            version: 1,
            body,
            layers: [
              { slot: "beard", profile: id, color: "brown" },
              { slot: "CHEST", profile: "plate", color: "blue" },
              { slot: "ITEM_1", profile: "beads", color: "gold" },
            ],
          },
          new Map([
            [id, profile(id, { category: "beard" })],
            ["plate", profile("plate", { category: "equipment" })],
            ["beads", profile("beads", { category: "equipment" })],
          ]),
          "spellcast",
          fitted,
        );
      const parts = choose("beard-long", true);
      expect(parts.map((p) => p.collarDrop)).toEqual([0, 0.037, 0.037]);
      expect(parts.map((p) => p.beardContour)).toEqual([
        "raised",
        undefined,
        undefined,
      ]);
      expect(choose("beard-full", true)[0]?.beardContour).toBe("swept");
      expect(
        choose("beard-stubble", true).every((p) => !p.collarDrop && !p.beardContour),
      ).toBe(true);
      expect(
        choose("beard-long", false).every((p) => !p.collarDrop && !p.beardContour),
      ).toBe(true);
      const geometry = new BufferGeometry();
      const vertices = new BufferAttribute(
        new Float32Array([0, 1.42, 0.1, -0.05, 1.55, 0.03, 0.05, 1.55, 0.03]),
        3,
      );
      geometry.setAttribute("position", vertices);
      fitBeardContour(geometry, "raised");
      expect(vertices.getY(0)).toBeGreaterThan(1.42);
      expect(vertices.getZ(0)).toBeGreaterThan(0.1);
      expect(vertices.getY(1)).toBeCloseTo(1.55, 5);
      expect(vertices.getZ(2)).toBeCloseTo(0.03, 5);
      expect(geometry.boundingBox?.min.y).toBeCloseTo(vertices.getY(0), 5);
      expect(geometry.getAttribute("normal").array.every(Number.isFinite)).toBe(true);
    },
  );

  it("only opens the fitted horned hood around glasses and leaves the ear hooks fixed", () => {
    const choose = (headwear: string, fitted = true) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "female",
          layers: [
            { slot: "glasses", profile: "glasses", color: "black" },
            { slot: "HEAD", profile: headwear, color: "brown" },
          ],
        },
        new Map([headwear, "glasses"].map((id) => [id, profile(id)])),
        "idle",
        fitted,
      ).map((p) => p.frameFit);
    expect(choose("hood-horned")).toEqual(["glasses", "hood-horned"]);
    expect(choose("helmet-horned")).toEqual([undefined, undefined]);
    expect(choose("hood-horned", false)).toEqual([undefined, undefined]);
    for (const part of ["glasses", "hood-horned"] as const) {
      const geometry = new BufferGeometry();
      const position = new BufferAttribute(
        new Float32Array([-0.08, 1.61, 0.09, 0.08, 1.61, 0.09, 0.1, 1.6, 0]),
        3,
      );
      geometry.setAttribute("position", position);
      fitHoodFrames(geometry, part);
      expect(position.getX(2)).toBeCloseTo(0.1, 6);
      expect(position.getX(0)).toBeCloseTo(-position.getX(1), 6);
      if (part === "glasses") expect(position.getX(1)).toBeLessThan(0.08);
      else expect(position.getX(1)).toBeGreaterThan(0.08);
      expect(geometry.boundingBox?.min.x).toBeCloseTo(position.getX(0), 6);
      expect(geometry.getAttribute("normal").array.every(Number.isFinite)).toBe(true);
    }
  });

  it("keeps the shoulders and torso fixed when lowering the neckline", () => {
    const geometry = new BufferGeometry();
    const vertices = new BufferAttribute(
      new Float32Array([0, 1.49, 0.07, 0.18, 1.49, 0, 0, 1.25, 0]),
      3,
    );
    geometry.setAttribute("position", vertices);
    lowerCharacterCollar(geometry, 0.008);
    expect(vertices.getY(0)).toBeCloseTo(1.482, 5);
    expect(vertices.getY(1)).toBeCloseTo(1.49, 5);
    expect(vertices.getY(2)).toBe(1.25);
    expect(geometry.boundingBox?.max.y).toBeCloseTo(1.49, 5);
    expect(geometry.getAttribute("normal").array.every(Number.isFinite)).toBe(true);
  });

  it.each(["glasses", "mask", "piercing"])(
    "clears the temple only for visible fitted hair with %s",
    (id) => {
      const choose = (hair: string, fitted: boolean) =>
        characterModelAppearancePlan(
          {
            version: 1,
            body: "female",
            layers: [
              { slot: "hair", profile: hair, color: "black" },
              { slot: "HEAD", profile: id, color: "gray" },
            ],
          },
          new Map([
            [hair, profile(hair, { category: "hair" })],
            [id, profile(id)],
          ]),
          "idle",
          fitted,
        ).map((piece) => piece.templeFit);
      expect(choose("hair-tied", true)).toEqual([
        id === "glasses" ? "glasses" : "ear",
        undefined,
      ]);
      expect(choose("hair-short", true)).toEqual([undefined, undefined]);
      expect(choose("hair-tied", false)).toEqual([undefined, undefined]);
      expect(choose("hairstyle-0f0698794a", true)).toEqual([
        id === "glasses" ? "wrap" : "ear",
        undefined,
      ]);
    },
  );

  it.each(["scarf", "hooded-cloak"])(
    "keeps loose hair above the collar with %s",
    (id) => {
      const choose = (hair: string, fitted: boolean) =>
        characterModelAppearancePlan(
          {
            version: 1,
            body: "female",
            layers: [
              { slot: "hair", profile: hair, color: "black" },
              { slot: "ITEM_1", profile: id, color: "gray" },
            ],
          },
          new Map([
            [hair, profile(hair, { category: "hair" })],
            [id, profile(id)],
          ]),
          "idle",
          fitted,
        ).map((piece) => piece.collarTuck);
      expect(choose("hair-long", true)).toEqual([true, false]);
      expect(choose("hair-short", true)).toEqual([false, false]);
      expect(choose("hair-long", false)).toEqual([false, false]);
    },
  );

  it.each(["AOIDPvY_Ko3lPbdUxofKL", "VdFaEliF0d6rz-1orjL6S", "yT1hFiwBqw7ZTu3eQOW9P"])(
    "sweeps only fitted flowing hair clear of tail %s",
    (id) => {
      const choose = (hair: string, fitted: boolean) =>
        characterModelAppearancePlan(
          {
            version: 1,
            body: "female",
            layers: [
              { slot: "hair", profile: hair, color: "black" },
              { slot: "LEGS", profile: id, color: "gray" },
            ],
          },
          new Map([
            [hair, profile(hair, { category: "hair" })],
            [id, profile(id)],
          ]),
          "idle",
          fitted,
        ).map((piece) => piece.sweepHair);
      expect(choose("hair-flowing", true)).toEqual([true, false]);
      expect(choose("hair-short", true)).toEqual([false, false]);
      expect(choose("hair-flowing", false)).toEqual([false, false]);
    },
  );

  it.each(["male", "female"] as const)(
    "leaves room for outer layers under fallen long hair on the %s rig",
    (body) => {
      const hair = "hair-long";
      const choose = (outer?: string, fitted = true) => {
        const equipment = outer ? [profile(outer)] : [];
        const definitions = [
          profile(hair, { category: "hair" }),
          profile("shirt"),
          ...equipment,
        ];
        return characterModelAppearancePlan(
          {
            version: 1,
            body,
            layers: [
              { slot: "hair", profile: hair, color: "black" },
              { slot: "shirt", profile: "shirt", color: "blue" },
              ...equipment.map((item) => ({
                slot: "CHEST" as const,
                profile: item.profile,
                color: "gray",
              })),
            ],
          },
          new Map(definitions.map((p) => [p.profile, p])),
          "die",
          fitted,
        )[0]?.hairDrop;
      };
      const plain = choose();
      const armoured = choose("plate");
      const hood = choose("hooded-cloak");
      expect(plain?.shortTips).toBe(true);
      expect(armoured?.sweptEnds).toBe(body === "male");
      expect(choose("leather")?.distance).toBe(armoured?.distance);
      expect(plain?.tipDrop).toBeGreaterThan(0);
      expect(plain?.distance).toBeGreaterThan(armoured?.distance ?? Infinity);
      expect(armoured?.distance).toBeGreaterThan(hood?.distance ?? Infinity);
      expect(hood?.distance).toBeGreaterThan(0);
      expect(choose("plate", false)).toBeUndefined();
    },
  );

  it("drapes flowing hair behind the jacket while leaving the fringe and roots fixed", () => {
    const jacket = "rugged-flak-jacket";
    const hair = "hair-flowing";
    const choose = (fitted: boolean) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "female",
          layers: [
            { slot: "hair", profile: hair, color: "black" },
            { slot: "CHEST", profile: jacket, color: "brown" },
          ],
        },
        new Map([
          [hair, profile(hair, { category: "hair" })],
          [jacket, profile(jacket)],
        ]),
        "walk",
        fitted,
      );
    const pieces = choose(true);
    expect(pieces.map((piece) => piece.shoulderFit)).toEqual(["jacket", undefined]);
    expect(pieces.map((piece) => piece.hairDrop)).toEqual([
      { distance: 0.27, braided: false, looseTips: true },
      undefined,
    ]);
    expect(choose(false)[0]?.hairDrop).toBeUndefined();
    expect(pieces[0]?.collarTuck).toBe(true);
    expect(choose(false)[0]?.shoulderFit).toBeUndefined();
    const geometry = new BufferGeometry();
    const positions = new BufferAttribute(
      new Float32Array([-0.2, 1.48, -0.1, 0.1, 1.7, -0.1, 0.09, 1.51, 0.08]),
      3,
    );
    geometry.setAttribute("position", positions);
    const original = positions.array.slice();
    tuckCharacterHair(geometry, undefined, undefined, true, false, "jacket");
    expect(positions.getZ(0)).toBeLessThan(-0.15);
    expect(positions.array.slice(3)).toEqual(original.slice(3));
  });

  it("gathers flowing ends away from the tail while keeping the roots and fringe fixed", () => {
    const geometry = new BufferGeometry();
    const vertices = new BufferAttribute(
      new Float32Array([
        -0.12, 0.6, -0.45, 0.12, 0.6, -0.45, 0, 1.66, -0.12, 0.04, 1.48, 0.12, 0, 1.39,
        -0.32,
      ]),
      3,
    );
    geometry.setAttribute("position", vertices);
    const original = vertices.array.slice();
    tuckCharacterHair(geometry, undefined, undefined, false, true);
    expect(vertices.getX(0)).toBeLessThan(vertices.getX(1));
    expect(vertices.getX(1)).toBeLessThan(-0.2);
    expect(vertices.getY(0)).toBeGreaterThan(0.6);
    expect(vertices.getZ(0)).toBeGreaterThan(-0.39);
    expect(vertices.getZ(0)).toBeLessThan(-0.3);
    expect(vertices.getZ(4)).toBeLessThan(-0.32);
    expect(vertices.array.slice(6, 12)).toEqual(original.slice(6, 12));
    expect(geometry.boundingBox?.min.x).toBe(vertices.getX(0));
  });

  it("hides only the fitted hands below closed glove cuffs", () => {
    const choose = (glove: string, fitted = true) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "male",
          layers: [
            { slot: "body", profile: "body", color: "light" },
            { slot: "HAND", profile: glove, color: "black" },
          ],
        },
        new Map(["body", glove].map((id) => [id, profile(id)])),
        "walk",
        fitted,
      );
    const closed = choose("gloves-9c4435c2dd");
    expect(closed.map((p) => p.hideHands)).toEqual([true, false]);
    expect(choose("fingerless-gloves").some((p) => p.hideHands)).toBe(false);
    expect(choose("gloves-9c4435c2dd", false).some((p) => p.hideHands)).toBe(false);
    const geometry = new BufferGeometry();
    const bones = [
      "hand1",
      "thumb-1",
      "digit13",
      "tip-12",
      "elbow1",
      "leg-1",
      "hand-1",
    ].map((name) => ({ name }));
    const vertices = new BufferAttribute(new Float32Array(bones.length * 9), 3);
    const indices = new BufferAttribute(new Uint8Array(bones.length * 12), 4);
    const weights = new BufferAttribute(new Float32Array(bones.length * 12), 4);
    for (let i = 0; i < vertices.count; i++) {
      vertices.setY(i, i >= 18 ? 0.91 : 0.8);
      indices.setY(i, Math.floor(i / 3));
      weights.setY(i, 1);
    }
    geometry.setAttribute("position", vertices);
    geometry.setAttribute("skinIndex", indices);
    geometry.setAttribute("skinWeight", weights);
    geometry.setAttribute(
      "_body_region",
      new BufferAttribute(new Uint8Array(vertices.count), 1),
    );
    maskCharacterRegions(geometry, closed[0]!, bones);
    expect([...geometry.index!.array]).toEqual([12, 13, 14, 15, 16, 17, 18, 19, 20]);
  });

  it("keeps the trouser pouch when the robe supplies the clasp", () => {
    const choose = (top: string, fitted = true) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "female",
          layers: [
            { slot: "CHEST", profile: top, color: "gray" },
            { slot: "legs", profile: "pants", color: "black" },
          ],
        },
        new Map([top, "pants"].map((id) => [id, profile(id)])),
        "walk",
        fitted,
      );
    const robe = choose("robe");
    expect(robe.map((p) => p.hideBuckle)).toEqual([false, true]);
    expect(choose("robe", false).some((p) => p.hideBuckle)).toBe(false);
    expect(choose("shirt").some((p) => p.hideBuckle)).toBe(false);
    const geometry = new BufferGeometry();
    const vertices = new BufferAttribute(new Float32Array(27), 3);
    for (const [i, x] of [0.02, -0.09, 0.02].entries()) {
      const z = i === 2 ? 0.105 : 0.13;
      vertices.setXYZ(i * 3, x, 0.93, z);
      vertices.setXYZ(i * 3 + 1, x + 0.01, 0.93, z);
      vertices.setXYZ(i * 3 + 2, x, 0.96, z);
    }
    geometry.setAttribute("position", vertices);
    geometry.setAttribute("_body_region", new BufferAttribute(new Uint8Array(9), 1));
    maskCharacterRegions(geometry, robe[1]!);
    expect([...geometry.index!.array]).toEqual([3, 4, 5, 6, 7, 8]);
  });

  it("keeps the plate strand ends fixed and moves each centre bead as one piece", () => {
    for (const stride of [6, 12]) {
      const geometry = new BufferGeometry();
      const position = new BufferAttribute(new Float32Array(27 * stride * 3), 3);
      for (let i = 0; i < position.count; i++)
        position.setXYZ(i, 0, 1.2, 0.15 + (i % stride) * 0.001);
      geometry.setAttribute("position", position);
      fitPlateJewelry(geometry, "strand");
      for (const i of [0, 26 * stride]) {
        expect(position.getY(i)).toBeCloseTo(1.2, 5);
        expect(position.getZ(i)).toBeCloseTo(0.15, 5);
      }
      const centre = 13 * stride;
      expect(position.getY(centre)).toBeGreaterThan(1.23);
      expect(position.getZ(centre)).toBeGreaterThan(0.17);
      expect(position.getZ(centre + stride - 1) - position.getZ(centre)).toBeCloseTo(
        (stride - 1) * 0.001,
        5,
      );
      expect(geometry.boundingBox?.max.y).toBeCloseTo(position.getY(centre), 5);
    }
  });

  it("lifts only the front beads when a scarf supports both strands", () => {
    const choose = (top: string, fitted = true) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "female",
          layers: [
            { slot: "CHEST", profile: top, color: "gray" },
            { slot: "ITEM_1", profile: "beads", color: "red" },
            { slot: "ITEM_2", profile: "necklace", color: "gold" },
          ],
        },
        new Map([top, "beads", "necklace"].map((id) => [id, profile(id)])),
        "walk",
        fitted,
      ).map((p) => p.beadsOverPendant);
    expect(choose("scarf")).toEqual([false, true, false]);
    expect(choose("robe")).not.toContain(true);
    expect(choose("scarf", false)).not.toContain(true);
    for (const stride of [6, 12]) {
      const geometry = new BufferGeometry();
      const vertices = new BufferAttribute(new Float32Array(30 * stride * 3), 3);
      for (let i = 0; i < stride; i++) {
        vertices.setXYZ(i, i % 2 ? 0.01 : -0.01, 1.24, 0.12 + i * 0.001);
        vertices.setXYZ(i + stride, 0.056, 1.27, 0.13);
        vertices.setXYZ(i + stride * 2, 0.09, 1.31, 0.12);
        vertices.setXYZ(i + stride * 3, 0, 1.4, -0.06);
      }
      const original = vertices.array.slice();
      geometry.setAttribute("position", vertices);
      liftBeadsOverPendant(geometry);
      for (let i = 0; i < stride; i++) {
        expect(vertices.getY(i)).toBeCloseTo(1.28, 5);
        expect(vertices.getZ(i)).toBeCloseTo(0.158 + i * 0.001, 5);
        expect(vertices.getX(i + stride)).toBeCloseTo(0.052, 5);
      }
      expect(vertices.array.slice(6 * stride)).toEqual(original.slice(6 * stride));
      expect(geometry.boundingBox?.max.z).toBe(vertices.getZ(stride - 1));
    }
  });

  it("rolls only the front hood edge when jewelry rests on a raised collar", () => {
    const choose = (top: string, jewel: string, fitted = true) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "male",
          layers: [
            { slot: "HEAD", profile: "hood", color: "black" },
            { slot: "CHEST", profile: top, color: "gray" },
            { slot: "ITEM_1", profile: jewel, color: "red" },
          ],
        },
        new Map(["hood", top, jewel].map((id) => [id, profile(id)])),
        "walk",
        fitted,
      ).map((p) => p.hoodOverJewelry);
    expect(choose("plate", "necklace")).toEqual([true, false, false]);
    expect(choose("hooded-cloak", "beads")).toEqual([true, false, false]);
    expect(choose("robe", "necklace")).not.toContain(true);
    expect(choose("plate", "ring")).not.toContain(true);
    expect(choose("plate", "necklace", false)).not.toContain(true);
    const geometry = new BufferGeometry();
    const vertices = new BufferAttribute(
      new Float32Array([0.06, 1.42, 0.07, 0.09, 1.51, 0.08, 0.03, 1.42, -0.15]),
      3,
    );
    const original = vertices.array.slice();
    geometry.setAttribute("position", vertices);
    liftHoodEdge(geometry);
    expect(vertices.getY(0)).toBeGreaterThan(1.45);
    expect(vertices.getY(0)).toBeLessThan(1.49);
    expect(vertices.getZ(0)).toBeGreaterThan(0.08);
    expect(vertices.array.slice(3)).toEqual(original.slice(3));
  });

  it("rolls only the fitted cloak rim when the collar competes with a face accessory", () => {
    const plan = (outer: string, accessory: string, fitted = true) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "female",
          layers: [
            { slot: "BACK", profile: "hooded-cloak", color: "black" },
            { slot: "CHEST", profile: outer, color: "gray" },
            { slot: "ITEM_1", profile: accessory, color: "red" },
          ],
        },
        new Map(["hooded-cloak", outer, accessory].map((id) => [id, profile(id)])),
        "walk",
        fitted,
        "shoulders",
      ).map((piece) => piece.rolledRim);
    expect(plan("plate", "mask")).toEqual([true, false, false]);
    expect(plan("rugged-flak-jacket", "piercing")).toEqual([true, false, false]);
    expect(plan("plate", "crown")).not.toContain(true);
    expect(plan("plate", "mask", false)).not.toContain(true);
  });

  it("pulls the fitted cape behind layered sleeves only for supported outfits", () => {
    const plan = (accessory: string, fitted = true) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "male",
          layers: [
            { slot: "CHEST", profile: "plate", color: "gray" },
            { slot: "ITEM_1", profile: "hooded-cloak", color: "black" },
            { slot: "ITEM_2", profile: accessory, color: "red" },
          ],
        },
        new Map(["hooded-cloak", "plate", accessory].map((id) => [id, profile(id)])),
        "walk",
        fitted,
        "shoulders",
      ).map((piece) => piece.pinToLeather);
    expect(plan("armarmour")).toEqual([undefined, "mantle", undefined]);
    expect(plan("beads")).toEqual([undefined, "mantle", undefined]);
    expect(plan("wide-hat")).toEqual([undefined, "mantle", undefined]);
    expect(plan("crown")).not.toContain("mantle");
    expect(plan("armarmour", false)).not.toContain("mantle");
  });

  it("stacks guards above the bracelet on fitted sleeves independently of dressing order", () => {
    const ids = ["plate", "armarmour", "bracelet"] as const;
    const layers = ids.map((profile, i) => ({
      profile,
      slot: i === 0 ? "CHEST" : `ITEM_${i}`,
      color: "red",
    }));
    const definitions = new Map(ids.map((id) => [id, profile(id)]));
    for (const order of [layers, [...layers].reverse()]) {
      const plan = characterModelAppearancePlan(
        { version: 1, body: "female", layers: order },
        definitions,
        "walk",
        true,
      );
      expect(plan.flatMap((p) => (p.jacketCuff ? [p.jacketCuff] : []))).toEqual(
        order
          .map((l) => l.profile)
          .filter((id) => id !== "plate")
          .map((id) => ({ profile: id, body: "female", stacked: "layered" })),
      );
    }
  });

  it("draws only the sleeve beneath the fitted bracelet into the band", () => {
    const plan = (ids: string[], fitted = true) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "female",
          layers: ids.map((profile, i) => ({
            profile,
            slot: `ITEM_${i + 1}`,
            color: "black" as const,
          })),
        },
        new Map(ids.map((id) => [id, profile(id)])),
        "walk",
        fitted,
      ).map((p) => p.braceletSleeve);
    expect(plan(["robe", "bracelet"])).toEqual(["female", undefined]);
    expect(plan(["bracelet", "plate", "armarmour"])).toEqual([
      undefined,
      "female",
      undefined,
    ]);
    expect(plan(["armarmour", "belt", "bracelet"])).toEqual([
      "female",
      undefined,
      undefined,
    ]);
    expect(plan(["plate", "belt"])).toEqual([undefined, undefined]);
    expect(plan(["robe", "bracelet"], false)).toEqual([undefined, undefined]);
  });

  it("folds a raised cloak under hair supplied by fox ears", () => {
    for (const [id, nape] of [
      ["ce0mFLGVHWramfRoOzc-g", "high"],
      ["H910LySdhM5FzVjAiMOo-", "standard"],
    ] as const) {
      const look = characterModelAppearancePlan(
        {
          version: 1,
          body: "male",
          layers: [
            { slot: "HEAD", profile: id, color: "black" },
            { slot: "CHEST", profile: "hooded-cloak", color: "red" },
          ],
        },
        new Map([id, "hooded-cloak"].map((k) => [k, profile(k)])),
        "walk",
        true,
        "shoulders",
      );
      expect(look[0]?.raisedNape).toBe(nape);
      expect(look[1]?.hoodFold).toBe("shoulders");
    }
  });

  it("lifts the nape and drapes long strands only over a raised hood", () => {
    const choose = (fold?: "shoulders" | "tail" | "low", hair = "hair-braid") =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "male",
          layers: [
            { slot: "hair", profile: hair, color: "black" },
            { slot: "CHEST", profile: "hooded-cloak", color: "gray" },
            { slot: "HEAD", profile: "crown", color: "gold" },
          ],
        },
        new Map([
          [hair, profile(hair, { category: "hair" })],
          ["hooded-cloak", profile("hooded-cloak")],
          ["crown", profile("crown")],
        ]),
        "walk",
        true,
        fold,
      );
    const raised = choose("shoulders");
    expect(raised.map((p) => p.raisedNape)).toEqual(["braided", undefined, undefined]);
    expect(raised[0]?.crownFit).toBe("open");
    expect(raised[2]?.openCrown).toBe(true);
    const ponytail = choose("shoulders", "hairstyle-17b4801af2");
    expect(ponytail[0]?.raisedNape).toBe("gathered");
    expect(ponytail[2]?.openCrown).toBe(true);
    for (const id of ["hair-flowing", "hairstyle-0f0698794a", "hairstyle-17b4801af2"]) {
      const low = choose("low", id);
      expect(low[0]?.raisedNape).toBe("standard");
      expect(low[1]?.hoodFold).toBeUndefined();
    }
    for (const plan of [choose("tail"), choose(), choose("low")]) {
      expect(plan.some((p) => p.raisedNape || p.openCrown)).toBe(false);
      expect(plan[0]?.crownFit).toBe("band");
    }
    const geometry = new BufferGeometry();
    const vertices = new BufferAttribute(
      new Float32Array([0.09, 1.54, -0.1, 0, 1.3, -0.25, 0, 1.7, -0.11, 0, 1.53, 0.12]),
      3,
    );
    const original = vertices.array.slice();
    geometry.setAttribute("position", vertices);
    tuckCharacterHair(
      geometry,
      undefined,
      undefined,
      false,
      false,
      undefined,
      undefined,
      "braided",
    );
    expect(vertices.getY(0)).toBeGreaterThan(1.6);
    expect(vertices.getZ(1)).toBeLessThan(-0.3);
    expect(vertices.array.slice(6)).toEqual(original.slice(6));
  });

  it("keeps the single braid seated in its tie without a raised hood", () => {
    const hair = "hair-braid";
    const [piece] = characterModelAppearancePlan(
      {
        version: 1,
        body: "female",
        layers: [{ slot: "hair", profile: hair, color: "black" }],
      },
      new Map([[hair, profile(hair, { category: "hair" })]]),
      "walk",
      true,
    );
    expect(piece?.shoulderFit).toBe("singleBraid");
    const geometry = new BufferGeometry();
    const vertices = new BufferAttribute(
      new Float32Array([0, 1.56, -0.23, 0, 1.3, -0.25, 0, 1.6, -0.1]),
      3,
    );
    const original = vertices.array.slice();
    geometry.setAttribute("position", vertices);
    tuckCharacterHair(geometry, undefined, undefined, false, false, piece?.shoulderFit);
    expect(vertices.getZ(0)).toBeCloseTo(-0.188, 3);
    expect(vertices.getY(0)).toBeCloseTo(1.569, 3);
    expect(vertices.array.slice(3)).toEqual(original.slice(3));
    geometry.dispose();
  });

  it.each(["ragged-serpent-cloak", "long-field-scarf"])(
    "curves long hair over %s and lets the ends settle on landing",
    (collar) => {
      const hair = "hair-long";
      const [piece, garment] = characterModelAppearancePlan(
        {
          version: 1,
          body: "male",
          layers: [
            { slot: "hair", profile: hair, color: "black" },
            { slot: "ITEM_1", profile: collar, color: "gray" },
          ],
        },
        new Map([
          [hair, profile(hair, { category: "hair" })],
          [collar, profile(collar)],
        ]),
        "die",
        true,
      );
      expect(piece?.scarfHair).toBe("field");
      expect(piece?.hairDrop?.distance).toBeGreaterThan(0);
      expect(garment?.scarfHair).toBeUndefined();
      expect(garment?.cloakDrop).toBe(
        collar === "long-field-scarf" ? "scarfUnderHair" : "longCloak",
      );
      const geometry = new BufferGeometry();
      const vertices = new BufferAttribute(
        new Float32Array([0, 1.35, -0.18, 0.15, 1.35, -0.18, 0, 1.75, -0.12]),
        3,
      );
      geometry.setAttribute("position", vertices);
      tuckCharacterHair(
        geometry,
        piece?.templeFit,
        undefined,
        false,
        false,
        undefined,
        piece?.scarfHair,
      );
      expect(vertices.getZ(0)).toBeLessThan(-0.22);
      expect(vertices.getZ(1)).toBeLessThan(vertices.getZ(0));
      expect(vertices.getZ(2)).toBeCloseTo(-0.12);
      expect(vertices.getY(2)).toBeCloseTo(1.75);
      geometry.dispose();
    },
  );

  it("lowers the free ends of flowing hair on the costume rig", () => {
    const hair = { slot: "hair", profile: "hair-flowing", color: "black" };
    const shirt = { slot: "shirt", profile: "shirt", color: "black" };
    const models = new Map([
      [hair.profile, profile(hair.profile, { category: "hair" })],
      ["shirt", profile("shirt")],
    ]);
    const drop = (layers: (typeof hair)[]) =>
      characterModelAppearancePlan(
        { version: 1, body: "male", layers },
        models,
        "die",
        true,
      )[0]?.hairDrop;
    expect(drop([hair])?.looseTips).toBe(true);
    expect(drop([hair, shirt])?.looseTips).toBeUndefined();
  });

  it.each(["hairstyle-17b4801af2", "hairstyle-fc1d81d2e1"])(
    "settles %s on its fitted anchor",
    (hair) => {
      const layer = { slot: "hair", profile: hair, color: "black" };
      const shirt = { slot: "shirt", profile: "shirt", color: "black" };
      const models = new Map([
        [hair, profile(hair, { category: "hair" })],
        ["shirt", profile("shirt")],
      ]);
      const plan = (player: boolean) =>
        characterModelAppearancePlan(
          { version: 1, body: "male", layers: player ? [layer, shirt] : [layer] },
          models,
          "die",
          true,
        )[0];
      expect(plan(false)?.cloakDrop).toBe("ponytail");
      expect(plan(false)?.hairDrop).toBeUndefined();
      expect(plan(true)?.hairDrop?.distance).toBeGreaterThan(0);
      expect(plan(true)?.cloakDrop).toBeUndefined();
    },
  );

  it.each([
    ["hairstyle-17b4801af2", "low"],
    ["hair-flowing", "short"],
    ["hair-windswept", "short"],
    ["hairstyle-0f0698794a", "long"],
  ] as const)("fits %s at the scarf without moving the roots", (hair, fit) => {
    const choose = (fitted: boolean, high: boolean) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "female",
          layers: [
            { slot: "hair", profile: hair, color: "black" },
            { slot: "ITEM_1", profile: "scarf", color: "gray" },
          ],
        },
        new Map([
          [hair, profile(hair, { category: "hair" })],
          ["scarf", profile("scarf")],
        ]),
        "walk",
        fitted,
        undefined,
        high,
      ).map((piece) => piece.scarfHair);
    expect(choose(true, true)).toEqual([fit, undefined]);
    expect(choose(true, false)).toEqual([fit === "low" ? fit : undefined, undefined]);
    expect(choose(false, true)).toEqual([undefined, undefined]);
    const geometry = new BufferGeometry();
    const vertices = new BufferAttribute(
      new Float32Array([0.09, 1.54, -0.1, 0, 1.7, -0.11, 0, 1.28, -0.29]),
      3,
    );
    const original = vertices.array.slice();
    geometry.setAttribute("position", vertices);
    tuckCharacterHair(geometry, "ear", undefined, false, false, undefined, fit);
    expect(vertices.getY(0)).toBeGreaterThan(1.58);
    expect(vertices.array.slice(3)).toEqual(original.slice(3));
  });

  it.each([
    ["hairstyle-f445bebee2", "shaggy"],
    ["hairstyle-500b97d6dc", "braids"],
  ] as const)("fits %s to the visible folded hood only", (hair, fit) => {
    const choose = (layer: string, fitted: boolean) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "female",
          layers: [
            { slot: "hair", profile: hair, color: "black" },
            { slot: "CHEST", profile: layer, color: "gray" },
          ],
        },
        new Map([
          [hair, profile(hair, { category: "hair" })],
          [layer, profile(layer)],
        ]),
        "walk",
        fitted,
      ).map((piece) => piece.shoulderFit);
    expect(choose("hooded-cloak", true)).toEqual([fit, undefined]);
    expect(choose("hooded-cloak", false)).toEqual([undefined, undefined]);
    expect(choose("robe", true)).toEqual([undefined, undefined]);
    const geometry = new BufferGeometry();
    const vertices = new BufferAttribute(
      new Float32Array([
        0.13, 1.54, -0.13, -0.11, 1.05, -0.26, 0, 1.7, -0.11, 0.04, 1.54, 0.08,
      ]),
      3,
    );
    const original = vertices.array.slice();
    geometry.setAttribute("position", vertices);
    tuckCharacterHair(geometry, undefined, undefined, false, false, fit);
    if (fit === "shaggy") {
      expect(vertices.getY(0)).toBeGreaterThan(1.56);
      expect(vertices.array.slice(3)).toEqual(original.slice(3));
    } else {
      expect(vertices.getZ(1)).toBeLessThan(-0.27);
      expect(vertices.array.slice(0, 3)).toEqual(original.slice(0, 3));
      expect(vertices.array.slice(6)).toEqual(original.slice(6));
    }
  });

  it("eases the hanging hair behind a collar without moving roots or fringe", () => {
    const geometry = new BufferGeometry();
    const vertices = new BufferAttribute(
      new Float32Array([0, 1.32, -0.2, 0, 1.61, -0.14, 0, 1.52, 0.12]),
      3,
    );
    geometry.setAttribute("position", vertices);
    const original = vertices.array.slice();
    tuckCharacterHair(geometry, "ear", undefined, true);
    expect(vertices.getZ(0)).toBeCloseTo(-0.27);
    expect(vertices.array.slice(3)).toEqual(original.slice(3));
    expect(geometry.boundingBox?.min.z).toBe(vertices.getZ(0));
  });

  it("lifts both temple locks without moving the nape, centre fringe or long ends", () => {
    const geometry = new BufferGeometry();
    const vertices = new BufferAttribute(
      new Float32Array([
        -0.09, 1.58, 0.03, 0.09, 1.58, 0.03, 0, 1.58, 0.1, 0.09, 1.58, -0.12, 0.09,
        1.25, 0, 0.09, 1.76, 0.06,
      ]),
      3,
    );
    geometry.setAttribute("position", vertices);
    const original = vertices.array.slice();
    tuckCharacterHair(geometry, "glasses");
    expect(vertices.getY(0)).toBeGreaterThan(1.63);
    expect(vertices.getY(0)).toBe(vertices.getY(1));
    expect(vertices.array.slice(6)).toEqual(original.slice(6));
    expect(geometry.getAttribute("normal").array.every(Number.isFinite)).toBe(true);
  });

  it("fits the band only on exposed hair that needs compression", () => {
    const plan = (id: string, fitted: boolean) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "male",
          layers: [
            { slot: "hair", profile: id, color: "black" },
            { slot: "HEAD", profile: "crown", color: "gold" },
          ],
        },
        new Map([
          [id, profile(id, { category: "hair" })],
          ["crown", profile("crown")],
        ]),
        "idle",
        fitted,
      ).map((piece) => piece.crownFit);
    expect(plan("hair-windswept", true)).toEqual(["band", undefined]);
    expect(plan("hairstyle-fc1d81d2e1", true)).toEqual(["open", undefined]);
    expect(plan("hair-topknot", true)).toEqual(["band", undefined]);
    expect(plan("hair-bob", true)).toEqual(["band", undefined]);
    expect(plan("hair-short", true)).toEqual([undefined, undefined]);
    expect(plan("hair-topknot", false)).toEqual([undefined, undefined]);
    expect(plan("hair-ponytail", true)).toEqual(["ponytail", undefined]);
  });
  it("opens only the rear crown band on fitted tied styles", () => {
    const plan = (id: string, fitted: boolean) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "female",
          layers: [
            { slot: "hair", profile: id, color: "black" },
            { slot: "HEAD", profile: "crown", color: "gold" },
          ],
        },
        new Map([
          [id, profile(id, { category: "hair" })],
          ["crown", profile("crown")],
        ]),
        "walk",
        fitted,
      ).map((piece) => piece.openCrown);
    for (const id of ["hair-tied", "hairstyle-fc1d81d2e1"]) {
      expect(plan(id, true)).toEqual([false, true]);
      expect(plan(id, false)).toEqual([false, false]);
    }
    expect(plan("hair-windswept", true)).toEqual([false, false]);
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new BufferAttribute(
        new Float32Array([
          0, 1.71, 0.14, 0.13, 1.71, -0.01, 0.12, 1.72, -0.04, 0.08, 1.72, -0.13,
        ]),
        3,
      ),
    );
    geometry.setAttribute("_body_region", new BufferAttribute(new Uint8Array(4), 1));
    geometry.setIndex([0, 1, 2, 1, 2, 3]);
    maskCharacterRegions(geometry, { openCrown: true });
    expect(Array.from(geometry.index?.array ?? [])).toEqual([0, 1, 2]);
  });

  it("keeps the high ponytail free behind the band while fitting the fringe", () => {
    const geometry = new BufferGeometry();
    const vertices = new BufferAttribute(
      new Float32Array([0.06, 1.7, -0.26, 0.16, 1.7, 0, -0.16, 1.7, 0]),
      3,
    );
    geometry.setAttribute("position", vertices);
    const original = vertices.array.slice();
    tuckCharacterHair(geometry, undefined, "open");
    expect(vertices.array.slice(0, 3)).toEqual(original.slice(0, 3));
    expect(vertices.getX(1)).toBeLessThan(0.131);
    expect(vertices.getX(1)).toBe(-vertices.getX(2));
  });

  it("lifts the ponytail tie above the crown without narrowing the ends", () => {
    const geometry = new BufferGeometry();
    const vertices = new BufferAttribute(
      new Float32Array([
        0, 1.695, -0.16, -0.07, 1.61, -0.28, 0.07, 1.61, -0.28, -0.16, 1.71, 0, 0.16,
        1.71, 0, 0, 1.73, 0.07,
      ]),
      3,
    );
    geometry.setAttribute("position", vertices);
    const original = vertices.array.slice();
    tuckCharacterHair(geometry, undefined, "ponytail");
    expect(vertices.getY(0)).toBeGreaterThan(1.78);
    expect(vertices.array.slice(2, 9)).toEqual(original.slice(2, 9));
    expect(vertices.getX(4)).toBeLessThan(0.131);
    expect(vertices.getX(3)).toBe(-vertices.getX(4));
    expect(geometry.getAttribute("normal").array.every(Number.isFinite)).toBe(true);
  });

  it("preserves strand depth, side symmetry and the ends beyond the crown", () => {
    const geometry = new BufferGeometry();
    const vertices = new BufferAttribute(
      new Float32Array([
        -0.16, 1.71, -0.01, 0.16, 1.71, -0.01, 0.14, 1.71, -0.01, 0, 1.71, 0.05, 0.15,
        1.35, -0.18, 0.15, 1.9, -0.15,
      ]),
      3,
    );
    geometry.setAttribute("position", vertices);
    const original = vertices.array.slice();
    tuckCharacterHair(geometry, undefined, "band");
    expect(vertices.getX(1)).toBeLessThan(0.131);
    expect(vertices.getX(1)).toBeGreaterThan(vertices.getX(2));
    expect(vertices.getX(0)).toBe(-vertices.getX(1));
    expect(vertices.array.slice(9)).toEqual(original.slice(9));
    expect(geometry.getAttribute("normal").array.every(Number.isFinite)).toBe(true);
  });

  it("widens both sides of a round jaw without moving the back of the head", () => {
    const geometry = new BufferGeometry();
    const vertices = new BufferAttribute(
      new Float32Array([-0.055, 1.53, 0.07, 0.055, 1.53, 0.07, 0, 1.53, -0.02]),
      3,
    );
    geometry.setAttribute("position", vertices);
    const rear = vertices.getY(2);
    fitCharacterJawContour(geometry, "head-round");
    expect(vertices.getX(1)).toBeGreaterThan(0.055);
    expect(vertices.getX(0)).toBe(-vertices.getX(1));
    expect(vertices.getY(0)).toBeGreaterThan(rear);
    expect(vertices.getY(2)).toBe(rear);
    expect(geometry.boundingBox?.max.x).toBe(vertices.getX(1));
    expect(geometry.getAttribute("normal").getZ(0)).toBeFinite();
    geometry.dispose();
  });

  it("uses the beard palette when a bald character has no hair layer", () => {
    const beard = profile("beard-full", { category: "beard" });
    beard.identity.hair = { copper: [0.8, 0.2, 0.04] };
    const plan = characterModelAppearancePlan(
      {
        version: 1,
        body: "male",
        layers: [{ slot: "beard", profile: "beard-full", color: "copper" }],
      },
      new Map([[beard.profile, beard]]),
      "idle",
    );
    expect(plan[0]?.colors.hair).toEqual([0.8, 0.2, 0.04]);
  });

  it("fits the band and hair together only while the wrap is visible", () => {
    const hair = profile("hair-short", { category: "hair" });
    const band = profile("bandana");
    const hat = profile("hood", { replacementSlots: ["hair", "bandana"] });
    const definitions = new Map([hair, band, hat].map((p) => [p.profile, p]));
    const locks = { slot: "hair", profile: "hair-short", color: "black" };
    const plan = (extra: SpriteAppearance["layers"], fitted = true) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "male",
          layers: [{ slot: "bandana", profile: "bandana", color: "black" }, ...extra],
        },
        definitions,
        "idle",
        fitted,
      );
    const wrapped = plan([locks]);
    expect(wrapped[0]?.wrapFit).toBe("hair");
    expect(wrapped[1]?.crownFit).toBe("wrap");
    for (const [style, fit] of [
      ["hair-ponytail", "ponytailWrap"],
      ["hair-flowing", "tuckedWrap"],
    ] as const) {
      definitions.set(style, profile(style, { category: "hair" }));
      const look = plan([{ ...locks, profile: style }]);
      expect(look[0]?.wrapFit).toBe(fit === "tuckedWrap" ? "close" : "hair");
      expect(look[1]?.crownFit).toBe(fit);
    }
    for (const style of ["hair-topknot", "hairstyle-fc1d81d2e1"]) {
      definitions.set(style, profile(style, { category: "hair" }));
      expect(plan([{ ...locks, profile: style }])[0]?.wrapFit).toBe("hair");
    }
    expect(plan([])[0]?.wrapFit).toBe("bare");
    expect(plan([locks], false)[0]?.wrapFit).toBeUndefined();
    expect(
      plan([locks, { slot: "HEAD", profile: "hood", color: "blue" }]).some(
        (p) => p.wrapFit || p.crownFit,
      ),
    ).toBe(false);
  });

  it("fits the rear and temples of the wrap without shifting the forehead", () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new BufferAttribute(
        new Float32Array([0, 1.7, -0.16, 0.1, 1.68, 0, 0, 1.7, 0.12]),
        3,
      ),
    );
    const snug = geometry.clone();
    fitCharacterBandana(geometry, "hair");
    fitCharacterBandana(snug, "close");
    const a = geometry.getAttribute("position");
    const b = snug.getAttribute("position");
    expect(b.getZ(0) - a.getZ(0)).toBeCloseTo(0.018, 6);
    expect(b.getX(1)).toBeLessThan(a.getX(1));
    expect(b.array.slice(4)).toEqual(a.array.slice(4));
    expect(snug.boundingBox?.min.z).toBeCloseTo(b.getZ(0));
  });

  it("keeps the wrap knot at head height while lifting the ribbon ends", () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new BufferAttribute(
        new Float32Array([0.12, 1.67, 0, 0.12, 1.44, -0.2, 0, 1.68, 0.12]),
        3,
      ),
    );
    const bare = geometry.clone();
    fitCharacterBandana(bare, "bare");
    fitCharacterBandana(geometry, "hair");
    const position = geometry.getAttribute("position");
    expect(position.getY(0)).toBeCloseTo(1.67);
    expect(position.getY(1)).toBeGreaterThan(1.51);
    expect(position.getX(1)).toBeGreaterThan(position.getX(0));
    expect(bare.getAttribute("position").getX(0)).toBeLessThan(position.getX(0));
    expect(geometry.boundingBox?.min.y).toBeCloseTo(position.getY(1));
  });

  it("lifts the wide hat’s hair only over a fitted scarf", () => {
    const hair = profile("hair-short", { category: "hair" });
    const hat = profile("wide-hat", { replacementSlots: ["hair"] });
    const scarf = profile("scarf");
    const definitions = new Map([hair, hat, scarf].map((p) => [p.profile, p]));
    const locks = { slot: "hair", profile: "hair-short", color: "black" };
    const wrap = { slot: "ITEM_1", profile: "scarf", color: "blue" };
    const plan = (extra: SpriteAppearance["layers"], fitted = true) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "male",
          layers: [{ slot: "HEAD", profile: "wide-hat", color: "black" }, ...extra],
        },
        definitions,
        "idle",
        fitted,
      ).map((piece) => piece.scarfHair);
    expect(plan([locks, wrap])).toEqual(["short", undefined]);
    expect(plan([locks])).toEqual([undefined]);
    expect(plan([wrap])).not.toContain("short");
    expect(plan([locks, wrap], false)).not.toContain("short");
  });

  it("dyes a hood fringe from the replaced hairstyle without drawing the covered hair", () => {
    const hair = profile("hair-short", { category: "hair" });
    hair.identity.hair = { copper: [0.8, 0.2, 0.04] };
    const hood = profile("hood", { replacementSlots: ["hair"] });
    const definitions = new Map([hair, hood].map((p) => [p.profile, p]));
    const plan = characterModelAppearancePlan(
      {
        version: 1,
        body: "male",
        layers: [
          { slot: "hair", profile: "hair-short", color: "copper" },
          { slot: "HEAD", profile: "hood", color: "black" },
        ],
      },
      definitions,
      "idle",
    );
    expect(plan).toHaveLength(1);
    expect(plan[0]?.colors.hair).toEqual([0.8, 0.2, 0.04]);
  });

  it("keeps a bare crown close to the scalp and omits only replacement hair", () => {
    const hood = profile("hood", { replacementSlots: ["hair"] });
    const main = hood.variants.male.main;
    const variant = main[0];
    if (!variant) throw new Error("Missing hood");
    main.push({ ...variant, parts: [{ node: "part_hair", skinned: true }] });
    const definitions = new Map(
      [
        hood,
        profile("hair-short", { category: "hair" }),
        profile("crown"),
        profile("shirt"),
        profile("headband"),
        profile("beard-full", { category: "beard" }),
      ].map((p) => [p.profile, p]),
    );
    const crown = { slot: "ITEM_1", profile: "crown", color: "gold" };
    const hat = { slot: "HEAD", profile: "hood", color: "black" };
    const beard = { slot: "beard", profile: "beard-full", color: "yellow" };
    const hair = { slot: "hair", profile: "hair-short", color: "yellow" };
    const plan = (layers: SpriteAppearance["layers"], fitted = true) =>
      characterModelAppearancePlan(
        { body: "male", version: 1, layers },
        definitions,
        "idle",
        fitted,
      );
    const band = { slot: "HEAD", profile: "headband", color: "black" };
    const shirt = { slot: "shirt", profile: "shirt", color: "black" };
    for (const style of [hair, beard]) {
      const parts = plan([shirt, style, band, crown]);
      expect(parts.filter((p) => p.crownOverBand)).toHaveLength(1);
      expect(parts.find((p) => p.crownOverBand)?.crownOnScalp).toBe(style === beard);
      expect(plan([shirt, style, crown]).some((p) => p.crownOverBand)).toBe(false);
    }
    expect(plan([crown, beard]).find((p) => p.crownOnScalp)?.variant).toBe(
      definitions.get("crown")?.variants.male.main[0],
    );
    expect(plan([hat, crown]).some((p) => p.crownOnScalp)).toBe(false);
    expect(plan([hat]).map((p) => p.hideFringe)).toEqual([true]);
    expect(plan([hair, hat]).map((p) => p.hideFringe)).toEqual([false, false]);
    expect(plan([hat], false).map((p) => p.hideFringe)).toEqual([false, false]);
  });

  it("removes the embedded fringe without removing fixed trim or garment dye surfaces", () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(27), 3));
    geometry.setAttribute("_body_region", new BufferAttribute(new Uint8Array(9), 1));
    geometry.setAttribute(
      "_surface",
      new BufferAttribute(new Uint8Array([2, 2, 2, 4, 4, 4, 8, 8, 8]), 1),
    );
    maskCharacterRegions(geometry, { hideFringe: true });
    expect(Array.from(geometry.index?.array ?? [])).toEqual([3, 4, 5, 6, 7, 8]);
    geometry.dispose();
  });

  it("inherits custom identity colours absent from a garment's populated palettes", () => {
    const body = profile("body", { category: "body" }),
      head = profile("head", { category: "head" }),
      hair = profile("hair", { category: "hair" }),
      shirt = profile("shirt");
    body.identity.skin = { ember: [0.5, 0.1, 0.05] };
    hair.identity.hair = { copper: [0.8, 0.2, 0.04] };
    head.identity.eyes = { amber: [1, 0.7, 0.2] };
    const definitions = new Map([body, head, hair, shirt].map((p) => [p.profile, p]));
    const appearance: SpriteAppearance = {
      version: 1,
      body: "female",
      layers: [
        { slot: "body", profile: "body", color: "ember" },
        { slot: "head", profile: "head", color: "ember", eyes: "amber" },
        { slot: "hair", profile: "hair", color: "copper" },
        { slot: "shirt", profile: "shirt", color: "gray" },
      ],
    };
    const colours = () =>
      characterModelAppearancePlan(appearance, definitions, "walk").at(-1)?.colors;
    expect(colours()).toMatchObject({
      skin: [0.5, 0.1, 0.05],
      hair: [0.8, 0.2, 0.04],
      eyes: [1, 0.7, 0.2],
    });
    shirt.identity.skin!.ember = [0.4, 0.05, 0.01];
    expect(colours()?.skin).toEqual([0.4, 0.05, 0.01]);
    expect(shirt.identity.hair?.yellow).toEqual([0.5, 0.6, 0.7]);
  });

  it("keeps the fitted trouser pouch painted until a secondary dye is selected", () => {
    const pants = profile("pants", {
      materialPalette: { black: [0, 0, 0], red: [1, 0, 0] },
    });
    const definitions = new Map([["pants", pants]]);
    const render = (fitted: boolean, secondary?: string) => {
      const appearance: SpriteAppearance = {
        version: 1,
        body: "male",
        layers: [
          {
            profile: "pants",
            slot: "legs",
            color: "black",
            materialColors: secondary ? { secondary } : undefined,
          },
        ],
      };
      const [part] = characterModelAppearancePlan(
        appearance,
        definitions,
        "idle",
        fitted,
      );
      const geometry = new BufferGeometry();
      geometry.setAttribute(
        "color",
        new BufferAttribute(new Float32Array([1, 1, 1, 0.5, 0.25, 0.125]), 3),
      );
      for (const [name, values] of [
        ["_surface", [4, 4]],
        ["_dye_region", [5, 0]],
        ["_dye_channel", [1, 5]],
        ["_dye_shade", [1, 0.5]],
      ] as const)
        geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), 1));
      colorCharacterGeometry(geometry, part!.colors);
      const rgb = Array.from(geometry.getAttribute("color").array);
      geometry.dispose();
      return rgb;
    };
    expect(render(true)).toEqual([0, 0, 0, 0.5, 0.25, 0.125]);
    expect(render(true, "red")).toEqual([0, 0, 0, 0.5, 0, 0]);
    expect(render(true, "black")).toEqual([0, 0, 0, 0, 0, 0]);
    expect(render(false)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("lets fitted clothing own covered legs while preserving its exposed natural skin", () => {
    const body = profile("body", { category: "body" }),
      shorts = profile("shorts", { replacesBodyParts: ["hips", "legs"] });
    const definitions = new Map([body, shorts].map((p) => [p.profile, p]));
    const appearance: SpriteAppearance = {
      version: 1,
      body: "female",
      layers: [
        { profile: "body", slot: "body", color: "olive" },
        { profile: "shorts", slot: "legs", color: "gray" },
      ],
    };
    const plan = characterModelAppearancePlan(appearance, definitions, "slash");
    expect(plan).toHaveLength(2);
    expect(plan[0]?.hiddenRegions?.has(5)).toBe(true);
    expect(plan[0]?.hiddenRegions?.has(6)).toBe(true);
    expect(plan[0]?.hiddenRegions?.has(7)).toBe(false);
    expect(plan[1]?.hiddenRegions?.size ?? 0).toBe(0);
    expect(plan[1]?.colors.skin).toEqual([0.2, 0.3, 0.4]);
    expect(shorts.metadata.replacesBodyParts).toEqual(["hips", "legs"]);
  });

  it("preserves body coverage, gender, identity and independent material/cloth-zone dyes", () => {
    const body = profile("body", {
      category: "body",
      replacesBodyParts: ["torso", "hands", "legs"],
    });
    const shirt = profile("shirt", {
      replacesBodyParts: ["torso"],
      materialPalette: { gray: [0.2, 0.2, 0.2], blue: [0, 0, 1], gold: [1, 1, 0] },
    });
    const armor = profile("armor", {
      replacementSlots: ["shirt"],
      replacesBodyParts: ["torso"],
    });
    shirt.identity = {};
    const profiles = new Map(
      [
        body,
        shirt,
        armor,
        profile("hair", { category: "hair" }),
        profile("head", { category: "head" }),
      ].map((p) => [p.profile, p]),
    );
    const appearance: SpriteAppearance = {
      version: 1,
      body: "female",
      layers: [
        { profile: "body", slot: "body", color: "olive" },
        { profile: "head", slot: "head", color: "olive", eyes: "green" },
        { profile: "hair", slot: "hair", color: "blonde" },
        {
          profile: "shirt",
          slot: "shirt",
          color: "gray",
          materialColors: { metal: "gold", top: "blue" },
        },
      ],
    };
    const plan = characterModelAppearancePlan(appearance, profiles, "walk");
    expect(plan[0]?.hiddenRegions?.has(1)).toBe(true);
    expect(plan[0]?.hiddenRegions?.has(4)).toBe(false);
    expect(plan.every((part) => part.variant.parts[0]?.node === "female-right")).toBe(
      true,
    );
    expect(plan[3]?.colors).toMatchObject({
      skin: [0.2, 0.3, 0.4],
      hair: [0.5, 0.6, 0.7],
      eyes: [0.1, 0.2, 0.3],
      materials: { metal: [1, 1, 0] },
      regions: { 1: [0, 0, 1], 2: [0, 0, 1] },
    });
    appearance.layers.push({ profile: "armor", slot: "armor", color: "gray" });
    const armored = characterModelAppearancePlan(appearance, profiles, "walk");
    expect(armored).toHaveLength(4);
    expect(armored.some((part) => part.colors.materials?.metal)).toBe(false);
  });

  it("settles only the fitted kimono with the long rear panel", () => {
    const id = "open-travel-kimono";
    const fit = (body: "male" | "female", fitted: boolean) =>
      characterModelAppearancePlan(
        { version: 1, body, layers: [{ slot: "CHEST", profile: id, color: "gray" }] },
        new Map([[id, profile(id)]]),
        "die",
        fitted,
      )[0]?.cloakDrop;
    expect(fit("male", true)).toBe("kimono");
    expect(fit("male", false)).toBeUndefined();
    expect(fit("female", true)).toBeUndefined();
  });

  it("lowers torn cloak ends only where the legs leave room", () => {
    const fit = (chest: string, legs: string, cloak = "ragged-serpent-cloak") =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "male",
          layers: [
            { slot: "BACK", profile: cloak, color: "black" },
            { slot: "CHEST", profile: chest, color: "gray" },
            { slot: "LEGS", profile: legs, color: "black" },
          ],
        },
        new Map([cloak, chest, legs].map((id) => [id, profile(id)])),
        "die",
        true,
      )[0]?.cloakDrop;
    expect(fit("plate", "pants")).toBe("freeHem");
    expect(fit("sleeved-segmented-cuirass", "pants")).toBe("freeHem");
    expect(fit("plate", "skirt")).toBe("longCloak");
    expect(fit("sleeved-segmented-cuirass", "bound-shin-guards")).toBe("longCloak");
    expect(fit("open-travel-kimono", "pants")).toBe("longCloak");
    expect(fit("plate", "pants", "plain-travel-cloak")).toBe("travelCloak");
    expect(fit("plate", "pants", "frayed-shoulder-mantle")).toBe("mantle");
    expect(fit("long-sleeved-field-wrap", "pants", "frayed-shoulder-mantle")).toBe(
      "raisedMantle",
    );
  });

  it.each(["hooded-cloak", "plain-travel-cloak", "ragged-serpent-cloak"])(
    "keeps the physical blade and shield hands clear of %s",
    (cloak) => {
      const profiles = new Map(
        [
          profile("sword"),
          { ...profile("sword"), profile: "shield" },
          profile(cloak),
        ].map((p) => [p.profile, p]),
      );
      for (const mirror of [false, true]) {
        const appearance: SpriteAppearance = {
          version: 1,
          body: "female",
          layers: [
            { profile: "sword", slot: "HAND_1", color: "gray", mirror },
            { profile: "shield", slot: "HAND_2", color: "gray", mirror: !mirror },
          ],
        };
        const fit = (fitted: boolean) =>
          characterModelAppearancePlan(appearance, profiles, "walk", fitted)
            .map((piece) => piece.leftCarry ?? piece.rightCarry)
            .filter(Boolean);
        expect(fit(true)).toEqual(["blade", "shield"]);
        appearance.layers.push({ profile: cloak, slot: "BACK", color: "black" });
        expect(fit(true)).toEqual([
          "cloakedBlade",
          mirror ? "shield" : "cloakedShield",
        ]);
        expect(fit(false)).toEqual(mirror ? [] : ["shield"]);
      }
    },
  );

  it.each([
    ["notched-field-blade", "blade", undefined],
    ["shuriken", "shuriken", undefined],
    ["whip", "whip", "whip"],
    ["club", undefined, "club"],
    ["sword-arming", "polearm", "katana"],
    ["katana", "blade", "katana"],
    ["elemental-staff", "longStaff", undefined],
    ["jewel-staff", "longStaff", undefined],
    ["leaf-spear", "spear", undefined],
    ["streamered-leaf-spear", "spear", undefined],
    ["seal-card-fan", undefined, "paperFan"],
    ["sickle", "sickle", "sickle"],
    ["axe", "axe", "axe"],
    ["frost-crescent-cleaver", "axe", "cleaver"],
    ["trident", "polearm", "polearm"],
    ["weapon-c3921731e5", "polearm", undefined],
    ["cinder-sabre", "heavy", undefined],
    ["studded-war-club", "heavy", undefined],
    ["serpent-broadsword", "broadsword", undefined],
    ["spear", "polearm", "spear"],
    ["weapon-a40f5c2bc7", undefined, "spear"],
    ["flail", "short", "flail"],
    ["saber", undefined, "saber"],
    ["foundry-crucible", undefined, "crucible"],
    ["inspection-canister", "short", undefined],
    ["caged-crystal-staff", "staff", undefined],
  ] as const)("fits %s only in the carrying hand", (id, right, left) => {
    const weapon = {
      ...profile("sword", { twoHandedAnimations: ["thrust"] }),
      profile: id,
    };
    const profiles = new Map([[id, weapon]]);
    for (const mirror of [false, true]) {
      const appearance: SpriteAppearance = {
        version: 1,
        body: "male",
        layers: [
          { profile: id, slot: mirror ? "HAND_2" : "HAND_1", color: "gray", mirror },
        ],
      };
      const fit = (fitted: boolean, action: "idle" | "thrust") => {
        const [piece] = characterModelAppearancePlan(
          appearance,
          profiles,
          action,
          fitted,
        );
        expect(piece?.broadswordGrip).toBe(fitted && id === "serpent-broadsword");
        return [piece?.rightCarry, piece?.leftCarry];
      };
      expect(fit(true, "idle")).toEqual(
        mirror ? [undefined, left] : [right, undefined],
      );
      expect(fit(false, "idle")).toEqual([undefined, undefined]);
      expect(fit(true, "thrust")).toEqual([undefined, undefined]);
    }
  });

  it.each(["ceremonial-wrap", "tide-robe"])(
    "gathers fitted %s sleeves only with hand equipment",
    (id) => {
      const wrap = profile(id);
      const sword = profile("sword");
      const profiles = new Map([wrap, sword].map((p) => [p.profile, p]));
      const appearance: SpriteAppearance = {
        version: 1,
        body: "female",
        layers: [{ slot: "CHEST", profile: wrap.profile, color: "gray" }],
      };
      const sleeves = (fitted: boolean) =>
        characterModelAppearancePlan(appearance, profiles, "idle", fitted).find(
          (piece) => piece.variant === wrap.variants.female.main[0],
        )?.ceremonialSleeves;
      expect(sleeves(true)).toBeUndefined();
      appearance.layers.push({ slot: "HAND_1", profile: sword.profile, color: "gray" });
      expect(sleeves(true)).toBe("female");
      expect(sleeves(false)).toBeUndefined();
    },
  );

  it("keeps the patrol spear clear with or without a cloak", () => {
    const spear = "patrol-leaf-spear";
    const cloak = "ragged-serpent-cloak";
    const profiles = new Map(
      [profile(spear), profile(cloak)].map((p) => [p.profile, p]),
    );
    const appearance: SpriteAppearance = {
      version: 1,
      body: "male",
      layers: [{ profile: spear, slot: "HAND_1", color: "gray" }],
    };
    const carry = (fitted: boolean) =>
      characterModelAppearancePlan(appearance, profiles, "walk", fitted).find(
        (piece) => piece.rightCarry,
      )?.rightCarry;
    expect(carry(true)).toBe("spear");
    appearance.layers.push({ profile: cloak, slot: "BACK", color: "black" });
    expect(carry(false)).toBeUndefined();
    expect(carry(true)).toBe("spear");
  });

  it("selects physical off-hand meshes and reserves both hands for a ranged pose", () => {
    const profiles = new Map(
      [profile("sword"), profile("bow", { twoHandedAnimations: ["shoot"] })].map(
        (p) => [p.profile, p],
      ),
    );
    const appearance: SpriteAppearance = {
      version: 1,
      body: "male",
      layers: [
        { profile: "sword", slot: "HAND_1", color: "gray" },
        { profile: "bow", slot: "HAND_2", color: "gray", mirror: true },
      ],
    };
    const walking = characterModelAppearancePlan(appearance, profiles, "walk");
    expect(walking.map((part) => part.variant.parts[0]?.node)).toEqual([
      "male-right",
      "male-left",
    ]);
    const fitted = characterModelAppearancePlan(appearance, profiles, "walk", true);
    expect(fitted.map((piece) => [piece.rightCarry, piece.leftCarry])).toEqual([
      ["blade", undefined],
      [undefined, "bow"],
    ]);
    const draw = characterModelAppearancePlan(appearance, profiles, "shoot", true);
    expect(draw[0]?.leftCarry).toBeUndefined();
    expect(draw[0]?.rightCarry).toBeUndefined();
    expect(characterModelLayoutsMatch(fitted, draw)).toBe(false);
    const shooting = characterModelAppearancePlan(appearance, profiles, "shoot");
    expect(shooting).toHaveLength(1);
    expect(shooting[0]?.variant.parts[0]?.node).toBe("male-right");
    expect(characterModelLayoutsMatch(walking, shooting)).toBe(false);
    expect(
      characterModelLayoutsMatch(
        walking,
        characterModelAppearancePlan(appearance, profiles, "slash"),
      ),
    ).toBe(true);
    const covered = walking.map((part) => ({ ...part, hiddenRegions: new Set([1]) }));
    expect(characterModelLayoutsMatch(walking, covered)).toBe(false);
    expect(
      characterModelLayoutsMatch(
        covered,
        covered.map((part) => ({ ...part, hiddenRegions: new Set([1]) })),
      ),
    ).toBe(true);
  });

  it.each([
    ["shuriken", "throw", "throw"],
    ["paired-daggers", "punch", "paired"],
    ["paired-katana", "punch", "paired"],
    ["oathkeeper-lantern-kit", "punch", "paired"],
    ["wayfinder-compass-spike-kit", "punch", "paired"],
    ["bow", "shoot", undefined],
  ] as const)(
    "preserves both hand reservations while fitting %s",
    (id, clip, clearance) => {
      const weapon = {
        ...profile("bow", { twoHandedAnimations: [clip] }),
        profile: id,
      };
      const definitions = new Map(
        [weapon, profile("sword")].map((item) => [item.profile, item]),
      );
      const appearance: SpriteAppearance = {
        version: 1,
        body: "female",
        layers: [
          { slot: "HAND_1", profile: id, color: "gray" },
          { slot: "HAND_2", profile: "sword", color: "gray", mirror: true },
        ],
      };
      const plan = characterModelAppearancePlan(appearance, definitions, clip, true);
      expect(plan).toHaveLength(1);
      expect(plan[0]?.isTwoHanded).toBe(true);
      expect(plan[0]?.armClearance).toBe(clearance);
      const carry = clearance === "paired" ? "paired" : undefined;
      expect(plan[0]?.leftCarry).toBe(carry);
      expect(plan[0]?.rightCarry).toBe(carry);
      const unfitted = characterModelAppearancePlan(
        appearance,
        definitions,
        clip,
        false,
      );
      expect(unfitted[0]?.armClearance).toBeUndefined();
    },
  );

  it.each([
    ["shield", "shield"],
    ["weapon-f08fab6aa1", "shield"],
    ["sickle", "wide"],
    ["fan", "wide"],
    ["caged-crystal-staff", "staff"],
  ] as const)("fits the raised %s only in the drawing hand", (id, grip) => {
    const definitions = new Map([[id, { ...profile("sword"), profile: id }]]);
    for (const mirror of [false, true]) {
      const appearance: SpriteAppearance = {
        version: 1,
        body: "female",
        layers: [{ slot: "HAND_1", profile: id, color: "gray", mirror }],
      };
      const fit = (fitted: boolean) =>
        characterModelAppearancePlan(appearance, definitions, "shoot", fitted);
      expect(fit(true)[0]?.raisedGrip).toBe(mirror ? undefined : grip);
      if (id === "fan") {
        expect(fit(true)[0]?.leftCarry).toBe(mirror ? "fan" : undefined);
        expect(fit(true)[0]?.rightCarry).toBe(mirror ? undefined : "fan");
        expect(fit(false)[0]?.rightCarry).toBeUndefined();
        expect(fit(false)[0]?.leftCarry).toBeUndefined();
      }
      expect(fit(false)[0]?.raisedGrip).toBeUndefined();
    }
  });

  it.each([
    "sword",
    "katana",
    "dagger",
    "axe",
    "bow",
    "shield",
    "weapon-f08fab6aa1",
    "riveted-roundshield",
    "gem-rim-roundshield",
    "paired-daggers",
    "paired-katana",
  ])("selects the off-hand release for %s", (id) => {
    const definitions = new Map([[id, { ...profile("sword"), profile: id }]]);
    for (const mirror of [false, true]) {
      const appearance: SpriteAppearance = {
        version: 1,
        body: "male",
        layers: [
          { slot: mirror ? "HAND_2" : "HAND_1", profile: id, color: "gray", mirror },
        ],
      };
      const fit = (fitted: boolean) =>
        characterModelAppearancePlan(appearance, definitions, "die", fitted);
      const shield = id.endsWith("shield") || id === "weapon-f08fab6aa1";
      if (shield) {
        const carry = id.endsWith("roundshield") ? "roundshield" : "shield";
        expect(fit(true)[0]?.leftCarry).toBe(mirror ? carry : undefined);
        expect(fit(false)[0]?.leftCarry).toBe(mirror ? "shield" : undefined);
      }
      expect(fit(true)[0]?.releaseLeft).toBe(
        id.startsWith("paired-") || (mirror && id !== "bow" && !shield),
      );
      expect(fit(false)[0]?.releaseLeft).toBe(false);
    }
  });

  it("aligns the fitted uniform bow for carry and draw", () => {
    const bow = profile("bow", { twoHandedAnimations: ["shoot"] });
    const definitions = new Map([bow, profile("leather")].map((p) => [p.profile, p]));
    const plan = (slot: string, motion: "walk" | "shoot", fitted = true) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: "female",
          layers: [
            { profile: "leather", slot: "CHEST", color: "brown" },
            { profile: "bow", slot, color: "brown" },
          ],
        },
        definitions,
        motion,
        fitted,
      ).find((piece) => piece.variant.attachments.length);
    expect(plan("HAND", "walk")?.bowGrip).toBe(true);
    expect(plan("HAND", "shoot")?.bowGrip).toBe(true);
    expect(plan("HAND", "walk", false)?.bowGrip).toBe(false);
    expect(plan("HAND_1", "walk")?.bowGrip).toBe(false);
  });

  it.each([
    ["saber", "cloakedBlade"],
    ["crossbow", "heavy"],
  ] as const)("reserves the %s patrol carry for fitted uniforms", (id, carry) => {
    const weapon = { ...profile("sword"), profile: id };
    const plan = (slot: string, fitted = true) =>
      characterModelAppearancePlan(
        {
          version: 1,
          body: id === "saber" ? "male" : "female",
          layers: [{ profile: id, slot, color: "gray" }],
        },
        new Map([[id, weapon]]),
        "walk",
        fitted,
      )[0];
    expect(plan("HAND")?.rightCarry).toBe(carry);
    expect(plan("HAND")?.crossbowGrip).toBe(id === "crossbow");
    expect(plan("HAND_1")?.rightCarry).toBeUndefined();
    expect(plan("HAND_1")?.crossbowGrip).toBe(false);
    expect(plan("HAND", false)?.rightCarry).toBeUndefined();
    expect(plan("HAND", false)?.crossbowGrip).toBe(false);
  });

  it("holds the Mei blades with the fitted sword grip", () => {
    for (const id of ["rapier", "scimitar"]) {
      const definitions = new Map([[id, { ...profile("sword"), profile: id }]]);
      const plan = (slot: string, fitted = true) =>
        characterModelAppearancePlan(
          {
            version: 1,
            body: id === "rapier" ? "female" : "male",
            layers: [{ profile: id, slot, color: "silver" }],
          },
          definitions,
          "walk",
          fitted,
        )[0];
      expect(plan("HAND")?.canonicalHands).toBe(true);
      expect(plan("HAND")?.rightCarry).toBe("blade");
      expect(plan("HAND", false)?.rightCarry).toBeUndefined();
      expect(plan("HAND_1")?.rightCarry).toBeUndefined();
    }
  });

  it("selects carry clearance for the case and keeps the canister in its own grip", () => {
    const ids = ["inspection-canister", "ampoule-toolcase"];
    const profiles = new Map(
      ids.map((id) => [id, { ...profile("sword"), profile: id }]),
    );
    const appearance: SpriteAppearance = {
      version: 1,
      body: "male",
      layers: [
        { slot: "HAND_1", profile: "inspection-canister", color: "gray" },
        { slot: "HAND_2", profile: "ampoule-toolcase", color: "gray", mirror: true },
      ],
    };
    const plan = characterModelAppearancePlan(appearance, profiles, "idle", true);
    expect(plan.filter((piece) => piece.carriedLoad)).toHaveLength(1);
    expect(plan.filter((piece) => piece.canisterGrip)).toHaveLength(1);
    expect(plan.some((piece) => piece.canisterGrip && piece.carriedLoad)).toBe(false);
    const plain = characterModelAppearancePlan(appearance, profiles, "idle");
    expect(plain.some((piece) => piece.canisterGrip || piece.carriedLoad)).toBe(false);
  });

  it("uses paired clearance only when independent weapons occupy both hands", () => {
    const definitions = new Map([["sword", profile("sword")]]);
    for (const mirror of [false, true]) {
      const plan = characterModelAppearancePlan(
        {
          version: 1,
          body: "male",
          layers: [
            { slot: "HAND_1", profile: "sword", color: "gray" },
            { slot: "HAND_2", profile: "sword", color: "gray", mirror },
          ],
        },
        definitions,
        "slash",
        true,
      );
      expect(plan.map((piece) => piece.armClearance)).toEqual(
        mirror ? ["paired", "paired"] : ["weapon"],
      );
    }
  });

  it.each(["shield", "weapon-f08fab6aa1"])(
    "reserves the angled %s grip for blocks and armored sleeves",
    (id) => {
      const definitions = new Map([
        [id, { ...profile("sword"), profile: id }],
        ["plate", profile("plate")],
        ["armarmour", profile("armarmour")],
        ["wrapped-forearm-plates", profile("wrapped-forearm-plates")],
      ]);
      for (const mirror of [false, true]) {
        const appearance: SpriteAppearance = {
          version: 1,
          body: "male",
          layers: [{ slot: "HAND_1", profile: id, color: "gray", mirror }],
        };
        const plan = (clip: "idle" | "block", fitted = true) =>
          characterModelAppearancePlan(appearance, definitions, clip, fitted);
        const side = mirror ? 1 : -1;
        expect(plan("idle")[0]?.shieldArm).toBeUndefined();
        expect(plan("block", false)[0]?.shieldArm).toBeUndefined();
        expect(plan("block")[0]?.shieldArm).toBe(side);
        expect(characterModelLayoutsMatch(plan("idle"), plan("block"))).toBe(false);
        for (const [slot, profile] of [
          ["CHEST", "plate"],
          ["HAND_2", "armarmour"],
          ["FOREARMS", "wrapped-forearm-plates"],
        ] as const) {
          appearance.layers.push({ slot, profile, color: "gray" });
          expect(plan("idle", false).some((piece) => piece.shieldArm)).toBe(false);
          expect(plan("idle").find((piece) => piece.shieldArm)?.shieldArm).toBe(side);
          expect(characterModelLayoutsMatch(plan("idle"), plan("block"))).toBe(true);
          appearance.layers.pop();
        }
      }
    },
  );

  it("uses attachment bones rather than nominal variant labels for left-carried weapons", () => {
    const bow = profile("bow");
    for (const body of ["male", "female"] as const) {
      bow.variants[body].main[0]!.attachments[0]!.bone = "hand_l";
      bow.variants[body].offhand![0]!.attachments[0]!.bone = "hand_r";
      const worn = (piece: (typeof bow.variants.male.main)[number]) => ({
        ...piece,
        attachments: [{ node: "worn", bone: "pelvis", dropOnDefeat: false }],
      });
      bow.variants[body].stowed = {
        animations: ["punch"],
        main: bow.variants[body].main.map(worn),
        offhand: bow.variants[body].offhand!.map(worn),
      };
    }
    const profiles = new Map([["bow", bow]]);
    const appearance: SpriteAppearance = {
      version: 1,
      body: "female",
      layers: [{ profile: "bow", slot: "HAND_2", color: "gray", mirror: true }],
    };
    const left = characterModelAppearancePlan(appearance, profiles, "walk");
    expect(left[0]?.variant.attachments[0]?.bone).toBe("hand_l");
    expect(
      characterModelAppearancePlan(appearance, profiles, "punch")[0]?.variant,
    ).toBe(bow.variants.female.stowed?.main[0]);
    appearance.layers[0]!.mirror = false;
    const right = characterModelAppearancePlan(appearance, profiles, "walk");
    expect(right[0]?.variant.attachments[0]?.bone).toBe("hand_r");
    expect(
      characterModelAppearancePlan(appearance, profiles, "punch")[0]?.variant,
    ).toBe(bow.variants.female.stowed?.offhand?.[0]);
  });

  it("keeps torso equipment while a ranged pose occupies both hands", () => {
    const back = profile("back"),
      bow = profile("bow", { twoHandedAnimations: ["shoot"] });
    for (const body of ["male", "female"] as const)
      back.variants[body].main[0]!.attachments = [
        { node: "torso-socket", bone: "spine_03" },
      ];
    const definitions = new Map([back, bow].map((p) => [p.profile, p]));
    for (const body of ["male", "female"] as const) {
      const appearance: SpriteAppearance = {
        version: 1,
        body,
        layers: [
          { profile: "back", slot: "BACK", color: "gray" },
          { profile: "bow", slot: "HAND_1", color: "gray" },
        ],
      };
      const plan = characterModelAppearancePlan(appearance, definitions, "shoot");
      expect(plan.map((p) => p.variant.attachments[0]?.bone)).toEqual([
        "spine_03",
        "hand_r",
      ]);
    }
  });

  it("removes covered triangles without dropping visible sections, skin attributes or material groups", () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(27), 3));
    geometry.setAttribute(
      "_body_region",
      new BufferAttribute(new Uint8Array([1, 1, 1, 4, 4, 4, 6, 6, 6]), 1),
    );
    geometry.setAttribute(
      "skinWeight",
      new BufferAttribute(new Float32Array(36).fill(0.25), 4),
    );
    geometry.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    geometry.addGroup(0, 6, 0);
    geometry.addGroup(6, 3, 1);
    const source = geometry.clone();
    maskCharacterRegions(geometry, { hiddenRegions: new Set([1]) });
    expect([...geometry.index!.array]).toEqual([3, 4, 5, 6, 7, 8]);
    expect(geometry.groups).toEqual([
      { start: 0, count: 3, materialIndex: 0 },
      { start: 3, count: 3, materialIndex: 1 },
    ]);
    expect(geometry.getAttribute("skinWeight").array).toEqual(
      source.getAttribute("skinWeight").array,
    );
    expect(source.index?.count).toBe(9);
    geometry.dispose();
    source.dispose();
  });
});

it("retains the animated rig without drawing anatomy through a full costume", () => {
  const base = profile("body", {
    category: "body",
    replacesBodyParts: [...characterBodyParts],
  });
  base.variants.male.animations = nativeCharacterAnimations();
  const suit = profile("suit", { replacesBodyParts: [...characterBodyParts] });
  const definitions = new Map([base, suit].map((p) => [p.profile, p]));
  const appearance: SpriteAppearance = {
    version: 1,
    body: "male",
    layers: [
      { slot: "body", profile: "body", color: "light" },
      { slot: "CHEST", profile: "suit", color: "gray" },
    ],
  };
  const covered = characterModelAppearancePlan(appearance, definitions, "walk");
  expect(covered[0]?.rigOnly).toBe(true);
  expect(covered[1]?.rigOnly).toBeUndefined();
  expect(characterModelMotionPlan(covered, base, "male").motions).toBe(
    base.variants.male.animations,
  );
  suit.metadata.replacesBodyParts = characterBodyParts.filter(
    (part) => part !== "hands",
  );
  const gloves = profile("gloves", { replacesBodyParts: ["hands"] });
  definitions.set("gloves", gloves);
  appearance.layers.push({ slot: "HAND", profile: "gloves", color: "gray" });
  const separate = characterModelAppearancePlan(appearance, definitions, "walk");
  expect(separate[0]?.rigOnly).toBe(false);
  expect(characterModelLayoutsMatch(covered, separate)).toBe(false);
});

it("keeps authored skin pieces on source rigs and paints only their fitted counterparts", () => {
  const definitions = new Map([
    ["body", profile("body", { category: "body" })],
    ["head-soft", profile("head-soft", { category: "head" })],
    ["scar", profile("scar")],
    ["tattoo", profile("tattoo")],
  ]);
  const appearance: SpriteAppearance = {
    version: 1,
    body: "female",
    layers: [
      { slot: "body", profile: "body", color: "light" },
      { slot: "head", profile: "head-soft", color: "light" },
      { slot: "scar", profile: "scar", color: "black" },
      { slot: "tattoo", profile: "tattoo", color: "black" },
    ],
  };
  const original = characterModelAppearancePlan(appearance, definitions, "idle");
  expect(original).toHaveLength(4);
  expect(original.some((piece) => piece.colors?.scar || piece.colors?.tattoo)).toBe(
    false,
  );
  definitions.delete("scar");
  definitions.delete("tattoo");
  const plan = characterModelAppearancePlan(appearance, definitions, "idle", true);
  expect(plan).toHaveLength(2);
  expect(plan[0]?.colors?.tattoo).toBe(true);
  expect(plan[0]?.colors?.scar).toBeUndefined();
  expect(plan[1]?.colors?.scar).toBe(true);
  expect(plan[1]?.colors?.tattoo).toBeUndefined();
});

it.each([
  [12, 60],
  [6, 24],
] as const)(
  "hides whole beads at both ends of a %i-vertex bead strand",
  (vertices, indices) => {
    const geometry = new BufferGeometry();
    const count = vertices * 5;
    geometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(count * 3), 3),
    );
    geometry.setAttribute(
      "_body_region",
      new BufferAttribute(new Uint8Array(count), 1),
    );
    const strand = Array.from(
      { length: 5 * indices },
      (_, i) => Math.floor(i / indices) * vertices + (i % vertices),
    );
    geometry.setIndex(strand);
    geometry.addGroup(0, strand.length, 1);
    maskCharacterRegions(geometry, { hiddenBeads: 1 });
    expect(Array.from(geometry.index?.array ?? [])).toEqual(
      strand.slice(indices, -indices),
    );
    expect(geometry.groups).toEqual([
      { start: 0, count: indices * 3, materialIndex: 1 },
    ]);
  },
);

it.each([
  [12, 60],
  [6, 24],
] as const)(
  "tucks the rear of a closed %i-vertex bead strand into a scarf",
  (vertices, indices) => {
    const geometry = new BufferGeometry();
    const count = vertices * 30;
    geometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(count * 3), 3),
    );
    geometry.setAttribute(
      "_body_region",
      new BufferAttribute(new Uint8Array(count), 1),
    );
    const strand = Array.from(
      { length: 30 * indices },
      (_, i) => Math.floor(i / indices) * vertices + (i % vertices),
    );
    geometry.setIndex(strand);
    geometry.addGroup(0, strand.length, 1);
    maskCharacterRegions(geometry, { hiddenBeads: "scarf" });
    expect(Array.from(geometry.index?.array ?? [])).toEqual([
      ...strand.slice(0, 9 * indices),
      ...strand.slice(22 * indices),
    ]);
    expect(geometry.groups).toEqual([
      { start: 0, count: indices * 17, materialIndex: 1 },
    ]);
  },
);

it.each(["female", "male"] as const)(
  "gathers both %s bell sleeves without pulling the skirt or upper arm",
  (ceremonialSleeves) => {
    const geometry = new BufferGeometry();
    const position = new BufferAttribute(
      new Float32Array([
        0.32, 0.78, -0.17, -0.32, 0.78, -0.17, 0.32, 0.78, -0.17, 0.21, 1.1, 0,
      ]),
      3,
    );
    geometry.setAttribute("position", position);
    geometry.setAttribute(
      "skinIndex",
      new BufferAttribute(
        new Uint16Array([0, 1, 0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0]),
        4,
      ),
    );
    geometry.setAttribute(
      "skinWeight",
      new BufferAttribute(
        new Float32Array([0.1, 0.9, 0, 0, 0.1, 0.9, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
        4,
      ),
    );
    fitCharacterSeparates(geometry, { ceremonialSleeves }, [
      { name: "base" },
      { name: "elbow1" },
      { name: "elbow-1" },
    ]);
    expect(position.getY(0)).toBeGreaterThan(0.94);
    expect(position.getY(1)).toEqual(position.getY(0));
    expect(position.getX(0)).toBeCloseTo(-position.getX(1));
    expect(position.getX(0)).toBeLessThan(0.32);
    expect(position.getY(2)).toBeCloseTo(0.78);
    expect(position.getY(3)).toBeCloseTo(1.1);
  },
);

it.each(["female", "male"] as const)(
  "tapers both %s cuffs without narrowing the torso or elbow",
  (sleeveFit) => {
    const geometry = new BufferGeometry();
    const position = new BufferAttribute(
      new Float32Array([
        0.29, 0.91, 0.06, -0.29, 0.91, 0.06, 0.17, 0.92, 0, 0.24, 1.08, 0,
      ]),
      3,
    );
    geometry.setAttribute("position", position);
    fitCharacterSeparates(geometry, { sleeveFit });
    expect(position.getX(0)).toBeLessThan(0.29);
    expect(position.getX(0)).toBeCloseTo(-position.getX(1));
    expect(position.getZ(0)).toBeLessThan(0.06);
    expect(position.getX(2)).toBeCloseTo(0.17);
    expect(position.getX(3)).toBeCloseTo(0.24);
  },
);

it.each(["female", "male"] as const)(
  "fits both %s guards along the sleeve without flattening the bracelet",
  (body) => {
    for (const profile of ["armarmour", "bracelet"] as const) {
      const g = new BufferGeometry();
      const position = new BufferAttribute(
        new Float32Array([0.3, 0.91, 0.05, -0.3, 0.91, 0.05, 0.3, 1.04, 0.05]),
        3,
      );
      const normal = new BufferAttribute(
        new Float32Array([0.6, 0.8, 0, -0.6, 0.8, 0, 0, 1, 0]),
        3,
      );
      g.setAttribute("position", position);
      g.setAttribute("normal", normal);
      fitCharacterSeparates(g, { jacketCuff: { profile, body } });
      expect(position.getX(0)).toBeCloseTo(-position.getX(1));
      expect(position.getX(0)).toBeLessThan(0.3);
      expect(position.getY(2) - position.getY(0)).toBeCloseTo(
        profile === "armarmour" ? 0.0598 : 0.13,
        4,
      );
      expect(Math.hypot(normal.getX(0), normal.getY(0), normal.getZ(0))).toBeCloseTo(1);
      expect(normal.getY(0)).toBeCloseTo(normal.getY(1));
    }
  },
);

it("keeps the buckle centered while clearing both wrist guards and the pouch", () => {
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(
    new Float32Array([
      -0.19, 0.95, 0, 0.19, 0.95, 0, 0.22, 0.95, 0.01, 0.025, 0.95, 0.15,
    ]),
    3,
  );
  geometry.setAttribute("position", position);
  const original = geometry.clone();
  fitCharacterSeparates(geometry, { beltFit: "female-cuffs" });
  fitCharacterSeparates(original, { beltFit: "female" });
  const standard = original.getAttribute("position");
  expect(position.getX(0)).toBeCloseTo(-position.getX(1));
  expect(position.getX(1)).toBeLessThan(standard.getX(1));
  expect(position.getX(2)).toBeGreaterThan(position.getX(1));
  expect(position.getX(2)).toBeLessThan(standard.getX(2));
  expect(position.getX(3)).toBe(standard.getX(3));
  expect(position.getZ(3)).toBe(standard.getZ(3));
});

it("shortens the boot above the ankle without shifting the sole", () => {
  const g = new BufferGeometry();
  const positions = new BufferAttribute(
    new Float32Array([0.1, 0, 0.12, 0.12, 0.17, 0.04, 0.12, 0.4, 0.07]),
    3,
  );
  g.setAttribute("position", positions);
  const foot = positions.array.slice(0, 6);
  fitCharacterSeparates(g, { tuckCuffs: "shaft" });
  expect(positions.array.slice(0, 6)).toEqual(foot);
  expect(positions.getY(2)).toBeCloseTo(0.3032, 4);
});

it("tucks the distant trouser cuff into the shaft without moving the knee", () => {
  const shape = new BufferGeometry();
  shape.setAttribute(
    "position",
    new BufferAttribute(
      new Float32Array([0.16, 0.36, 0.1, 0.09, 0.36, -0.1, 0.1, 0.54, 0.04]),
      3,
    ),
  );
  shape.setIndex([0, 1, 2]);
  const close = shape.clone();
  try {
    fitCharacterSeparates(close, { gatherWaist: "tailBoots" });
    fitCharacterSeparates(shape, { gatherWaist: "tailCuff" });
    const near = close.getAttribute("position");
    const far = shape.getAttribute("position");
    expect(near.getY(0)).toBeCloseTo(0.269, 5);
    expect(far.getY(0)).toBeCloseTo(0.305, 5);
    expect(far.getX(0)).toBeLessThan(near.getX(0));
    expect(far.getX(1)).toBeGreaterThan(near.getX(1));
    expect(far.array.slice(6)).toEqual(near.array.slice(6));
  } finally {
    close.dispose();
    shape.dispose();
  }
});

it("keeps the trouser cuff and exposed folds in place when tucking the distant jacket", () => {
  const shape = new BufferGeometry();
  shape.setAttribute(
    "position",
    new BufferAttribute(
      new Float32Array([0, 1, 0.12, 0.12, 0.84, 0.02, 0.09, 0.36, -0.01]),
      3,
    ),
  );
  shape.setIndex([0, 1, 2]);
  const close = shape.clone();
  try {
    fitCharacterSeparates(close, { gatherWaist: "tailPants" });
    fitCharacterSeparates(shape, { gatherWaist: "tailJacket" });
    const near = close.getAttribute("position");
    const far = shape.getAttribute("position");
    expect(near.getY(0)).toBeCloseTo(0.96, 5);
    expect(far.getY(0)).toBeCloseTo(0.918, 5);
    expect(far.array.slice(3)).toEqual(near.array.slice(3));
    expect(far.getX(0)).toBe(near.getX(0));
    expect(far.getZ(0)).toBe(near.getZ(0));
  } finally {
    close.dispose();
    shape.dispose();
  }
});

it("lowers the waistband under a layered top without raising the hem", () => {
  const g = new BufferGeometry();
  const positions = new BufferAttribute(
    new Float32Array([0.1, 1, 0.14, 0.2, 0.9, 0.16, -0.23, 0.75, 0.19]),
    3,
  );
  g.setAttribute("position", positions);
  fitCharacterSeparates(g, { gatherWaist: "low" });
  expect(positions.getY(0)).toBeLessThan(0.94);
  expect(positions.getY(0)).toBeGreaterThan(positions.getY(1));
  expect(positions.getY(2)).toBeCloseTo(0.75);
});

it("lifts the flared hem without moving the skirt waistband", () => {
  const geometry = new BufferGeometry();
  const positions = new BufferAttribute(
    new Float32Array([0.2, 0.98, 0.15, 0.25, 0.75, 0.21, -0.25, 0.75, 0.21]),
    3,
  );
  geometry.setAttribute("position", positions);
  const waist = positions.array.slice(0, 3);
  fitCharacterSeparates(geometry, { gatherWaist: "short" });
  expect(positions.array.slice(0, 3)).toEqual(waist);
  expect(positions.getY(1)).toBeGreaterThan(0.8);
  expect(positions.getX(1)).toBeLessThan(0.25);
  expect(positions.getX(1)).toBe(-positions.getX(2));
});

it("keeps the hood and rear fabric when a scarf replaces the cloak collar", () => {
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(
    new Float32Array([
      -0.21, 0.8, -0.11, 0.21, 0.8, -0.11, 0, 1.4, -0.11, -0.1, 1.4, -0.12, 0.1, 1.4,
      -0.12, 0, 1.51, -0.12, -0.14, 1.43, 0.1, 0.14, 1.43, 0.1, 0, 1.43, -0.14,
    ]),
    3,
  );
  geometry.setAttribute("position", position);
  geometry.setAttribute("_body_region", new BufferAttribute(new Uint8Array(9), 1));
  geometry.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  const cape = geometry.clone();
  fitCharacterSeparates(geometry, { pinToLeather: "cloak" });
  fitCharacterSeparates(cape, { pinToLeather: "cape" });
  expect(geometry.index?.count).toBe(9);
  expect(Array.from(cape.index?.array ?? [])).toEqual([0, 1, 2, 3, 4, 5]);
  expect(position.getZ(0)).toBeLessThan(-0.2);
  expect(position.getY(5)).toBeLessThan(1.5);
  expect(position.getX(7)).toBeLessThan(0.1);
  expect(cape.getAttribute("position").array.slice(0, 18)).toEqual(
    position.array.slice(0, 18),
  );
});

it("pins the decorated chest panel to the jacket without side ties, back or straps", () => {
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(
    new Float32Array([
      -0.11, 1.3, 0.16, 0.11, 1.3, 0.16, 0, 1.16, 0.17, 0.18, 1.22, 0.04, 0.1, 1.42,
      0.12, 0, 1.31, -0.15, 0.12, 1.24, -0.1, 0, 1.14, -0.14,
    ]),
    3,
  );
  geometry.setAttribute("position", position);
  geometry.setAttribute("_body_region", new BufferAttribute(new Uint8Array(8), 1));
  const indices = new BufferAttribute(new Uint16Array(32), 4);
  const weights = new BufferAttribute(new Float32Array(32), 4);
  geometry.setAttribute("skinIndex", indices);
  geometry.setAttribute("skinWeight", weights);
  geometry.setIndex([0, 1, 2, 1, 3, 2, 0, 1, 4, 5, 6, 7]);
  fitCharacterSeparates(geometry, { pinToLeather: "plate" }, [
    { name: "base" },
    { name: "chest" },
  ]);
  expect(Array.from(geometry.index?.array ?? [])).toEqual([0, 1, 2]);
  expect(position.getX(1)).toBeGreaterThan(0.1);
  expect(position.getX(0)).toBeCloseTo(-position.getX(1), 5);
  expect(position.getZ(2)).toBeGreaterThan(position.getZ(1));
  for (const i of [0, 1, 2]) {
    expect(indices.getX(i)).toBe(1);
    expect(weights.getX(i)).toBe(1);
  }
});

it("keeps the short scarf on the chest and tucks both loose ends into the jacket", () => {
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(
    new Float32Array([
      -0.12, 1.45, 0, 0.12, 1.45, 0, 0, 1.49, 0.12, -0.09, 1.21, -0.11, -0.11, 1.44,
      -0.11, -0.08, 1.42, -0.1, 0.09, 1.21, -0.11, 0.11, 1.44, -0.11, 0.08, 1.42, -0.1,
    ]),
    3,
  );
  geometry.setAttribute("position", position);
  geometry.setAttribute("_body_region", new BufferAttribute(new Uint8Array(9), 1));
  const joints = new BufferAttribute(new Uint16Array(36), 4);
  const weights = new BufferAttribute(new Float32Array(36), 4);
  geometry.setAttribute("skinIndex", joints);
  geometry.setAttribute("skinWeight", weights);
  geometry.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  const wrap = { pinToLeather: "scarf" as const };
  fitCharacterSeparates(geometry, wrap, [{ name: "base" }, { name: "chest" }]);
  maskCharacterRegions(geometry, wrap);
  expect(Array.from(geometry.index?.array ?? [])).toEqual([0, 1, 2]);
  expect(position.getX(1)).toBeLessThan(0.08);
  expect(position.getY(2)).toBeGreaterThan(position.getY(1));
  for (const i of [0, 1, 2]) {
    expect(joints.getX(i)).toBe(1);
    expect(weights.getX(i)).toBe(1);
  }
});

it.each(["female", "male"] as const)(
  "keeps the %s bracelet cuff flexible and preserves unrelated joints",
  (body) => {
    const geometry = new BufferGeometry();
    const pos = new BufferAttribute(
      new Float32Array([
        0.31, 0.92, 0.04, -0.31, 0.92, 0.04, 0.19, 0.92, 0.02, 0.26, 1.14, 0.03,
      ]),
      3,
    );
    const joints = new BufferAttribute(
      new Uint16Array([2, 1, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0]),
      4,
    );
    const weights = new BufferAttribute(
      new Float32Array([0.4, 0.6, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
      4,
    );
    geometry.setAttribute("position", pos);
    geometry.setAttribute("skinIndex", joints);
    geometry.setAttribute("skinWeight", weights);
    const before = pos.array.slice();
    fitCharacterSeparates(
      geometry,
      { braceletSleeve: body },
      ["base", "elbow1", "hand1", "elbow-1"].map((name) => ({ name })),
    );
    expect(pos.getX(0)).toBeLessThan(0.31);
    expect(pos.getY(0)).toBe(Math.fround(0.92));
    expect(pos.array.slice(3)).toEqual(before.slice(3));
    expect(joints.getX(0)).toBe(1);
    expect(joints.getY(0)).toBe(2);
    expect(weights.getY(0)).toBeCloseTo(0.2);
    expect(weights.getX(0) + weights.getY(0)).toBeCloseTo(1);
    expect(weights.getX(1)).toBe(1);
  },
);

it("keeps the bracelet between the glove and the raised guard", () => {
  const edge = (
    profile: "armarmour" | "bracelet",
    stacked: "guard" | "glove",
    y: number,
  ) => {
    const g = new BufferGeometry();
    const position = new BufferAttribute(new Float32Array([0.29, y, 0.04]), 3);
    g.setAttribute("position", position);
    fitCharacterSeparates(g, { jacketCuff: { profile, body: "male", stacked } });
    return position.getY(0);
  };
  expect(edge("bracelet", "guard", 0.94)).toBeLessThan(
    edge("armarmour", "guard", 0.92),
  );
  expect(edge("bracelet", "glove", 0.9)).toBeGreaterThan(
    edge("bracelet", "guard", 0.9),
  );
});

it("lowers the pendant beneath beads and brings it forward over a chest panel", () => {
  const pendant = (pinToLeather: "overPlate" | "overBeads") => {
    const g = new BufferGeometry();
    const position = new BufferAttribute(
      new Float32Array([-0.04, 1.36, 0.15, 0.04, 1.36, 0.15, 0, 1.31, 0.14]),
      3,
    );
    g.setAttribute("position", position);
    fitCharacterSeparates(g, { pinToLeather });
    expect(position.getZ(0)).toEqual(position.getZ(1));
    return position;
  };
  const lower = pendant("overBeads");
  const raised = pendant("overPlate");
  expect(lower.getY(2)).toBeLessThan(1.25);
  expect(raised.getY(2)).toBeCloseTo(1.31);
  expect(raised.getZ(2)).toBeGreaterThan(0.16);
});

it("seats both pendant pins against the leather panel without moving the gem", () => {
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(
    new Float32Array([-0.04, 1.36, 0.142, 0.04, 1.36, 0.142, 0, 1.315, 0.149]),
    3,
  );
  const normal = new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3);
  geometry.setAttribute("position", position);
  geometry.setAttribute("normal", normal);
  fitCharacterSeparates(geometry, { pinToLeather: "necklace" });
  for (const i of [0, 1]) {
    expect(position.getZ(i)).toBeCloseTo(0.11, 3);
    expect(normal.getY(i)).toBeGreaterThan(0);
    expect(Math.hypot(normal.getY(i), normal.getZ(i))).toBeCloseTo(1);
  }
  expect(position.getZ(2)).toBeCloseTo(0.149);
  expect(normal.getY(2)).toBe(0);
});

it("seats both bead mounts at equal depth on the jacket", () => {
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(
    new Float32Array([-0.04, 1.35, 0.14, 0.04, 1.35, 0.14, 0, 1.31, 0.17]),
    3,
  );
  geometry.setAttribute("position", position);
  fitCharacterSeparates(geometry, { pinToLeather: "beads" });
  expect(position.getZ(0)).toBeCloseTo(0.12, 4);
  expect(position.getZ(1)).toBeCloseTo(position.getZ(0), 4);
  expect(position.getZ(2)).toBeCloseTo(0.15, 4);
});

it("gathers the waist without dragging the separate sleeve into the belt", () => {
  const geometry = new BufferGeometry();
  const vertices = new BufferAttribute(
    new Float32Array([
      0.18, 0.96, 0, 0, 0.96, 0.13, -0.18, 0.96, 0, 0.18, 0.96, 0, 0.25, 0.95, 0.07,
      0.31, 0.96, 0, 0.18, 1.3, 0,
    ]),
    3,
  );
  geometry.setAttribute("position", vertices);
  geometry.setIndex([0, 1, 2, 3, 4, 5, 0, 1, 6]);
  const skirt = geometry.clone();
  fitCharacterSeparates(geometry, { gatherWaist: "robe" });
  expect(vertices.getX(0)).toBeCloseTo(0.162, 4);
  expect(vertices.getX(3)).toBeGreaterThan(0.19);
  expect(vertices.getX(6)).toBeCloseTo(0.18, 4);
  fitCharacterSeparates(skirt, { gatherWaist: "skirt" });
  expect(skirt.getAttribute("position").getX(3)).toBeCloseTo(0.1584, 4);
});

it("removes complete split robe panels without cutting the jacket or cuffs", () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(
      new Float32Array([
        0, 1, 0, 0.1, 0.91, 0, 0.12, 0.74, 0, 0.1, 0.96, 0, 0.22, 0.86, 0, 0.24, 0.9, 0,
        0.21, 1.1, 0, 0, 0.88, 0, 0.1, 1, 0, 0, 1.42, 0,
      ]),
      3,
    ),
  );
  geometry.setAttribute("_body_region", new BufferAttribute(new Uint8Array(10), 1));
  geometry.setIndex([0, 1, 2, 0, 3, 1, 4, 5, 6, 7, 8, 9]);
  geometry.addGroup(0, 9, 0);
  geometry.addGroup(9, 3, 1);
  const fit = { gatherWaist: "shortRobe" as const };
  fitCharacterSeparates(geometry, fit);
  maskCharacterRegions(geometry, fit);
  expect(Array.from(geometry.index?.array ?? [])).toEqual([4, 5, 6, 7, 8, 9]);
  expect(geometry.groups.map(({ start, count }) => [start, count])).toEqual([
    [0, 3],
    [3, 3],
  ]);
});

it("keeps the narrow belt closed while removing the side pouch and its clasp", () => {
  const geometry = new BufferGeometry();
  const vertices = new BufferAttribute(
    new Float32Array([
      -0.19, 0.915, 0, 0.19, 0.915, 0, 0.15, 0.984, 0, 0, 0.984, 0.1, 0.18, 0.85, 0,
      0.2, 0.93, 0, 0.19, 0.99, 0.03, 0.2, 0.93, 0.01, 0.21, 0.93, 0.02, 0.21, 0.94,
      0.015,
    ]),
    3,
  );
  geometry.setAttribute("position", vertices);
  geometry.setAttribute("_body_region", new BufferAttribute(new Uint8Array(10), 1));
  geometry.setIndex([0, 1, 2, 2, 3, 0, 4, 5, 6, 7, 8, 9]);
  fitCharacterSeparates(geometry, { beltFit: "plate" });
  maskCharacterRegions(geometry, { hidePouch: "belt" });
  expect(Array.from(geometry.index?.array ?? [])).toEqual([0, 1, 2, 2, 3, 0]);
  expect(vertices.getZ(3)).toBeGreaterThan(0.125);
  expect(vertices.getX(0)).toBeCloseTo(-vertices.getX(1), 5);
});

it("removes whole pouch panels without cutting the thigh underneath", () => {
  const geometry = new BufferGeometry();
  const vertices = new BufferAttribute(
    new Float32Array([
      0.14, 0.69, 0.11, 0.22, 0.74, 0.09, 0.14, 0.8, 0.11, 0.12, 0.7, 0.08, 0.17, 0.73,
      0.07, 0.15, 0.79, 0.04, 0.13, 0.88, 0.04,
    ]),
    3,
  );
  geometry.setAttribute("position", vertices);
  geometry.setAttribute("_body_region", new BufferAttribute(new Uint8Array(7), 1));
  geometry.setIndex([0, 1, 2, 3, 4, 5, 5, 4, 6]);
  maskCharacterRegions(geometry, { hidePouch: "pants" });
  expect(Array.from(geometry.index?.array ?? [])).toEqual([3, 4, 5, 5, 4, 6]);
});

it("draws in the waist under a sash without pulling the inner sleeve toward the body", () => {
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(
    new Float32Array([
      0.18, 1, 0.1, 0, 1, 0.14, 0, 1.3, 0.14, 0.18, 1, 0.03, 0.24, 1, 0.02, 0.21, 0.9,
      0.03,
    ]),
    3,
  );
  geometry.setAttribute("position", position);
  geometry.setIndex([0, 1, 2, 3, 4, 5]);
  fitCharacterSeparates(geometry, { tuckJacket: "sash" });
  expect(position.getX(0)).toBeCloseTo(0.1584, 4);
  expect(position.getZ(1)).toBeCloseTo(0.1232, 4);
  expect(position.getZ(2)).toBeCloseTo(0.14, 4);
  expect(position.getX(3)).toBeCloseTo(0.18, 4);
  expect(position.getZ(3)).toBeCloseTo(0.03, 4);
});

it("tucks the jacket front and back without shrinking the chest or sleeves", () => {
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(
    new Float32Array([0.02, 0.92, 0.14, 0, 1, -0.13, 0.24, 0.94, 0.05, 0, 1.31, 0.13]),
    3,
  );
  geometry.setAttribute("position", position);
  fitCharacterSeparates(geometry, { tuckJacket: true });
  expect(position.getZ(0)).toBeCloseTo(0.1302, 4);
  expect(position.getZ(1)).toBeCloseTo(-0.1209, 4);
  expect(position.getZ(2)).toBeCloseTo(0.05, 4);
  expect(position.getZ(3)).toBeCloseTo(0.13, 4);
});

it("tucks cuffs and the waistband while keeping the knee and wrist seams in place", () => {
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(
    new Float32Array([
      0.17, 0.38, 0.05, -0.17, 0.38, 0.05, 0.17, 0.52, 0.05, 0.15, 0.95, 0.1,
    ]),
    3,
  );
  geometry.setAttribute("position", position);
  fitCharacterSeparates(geometry, { tuckCuffs: true, tuckWaist: true });
  expect(position.getX(0)).toBeLessThan(0.17);
  expect(position.getX(0)).toBeGreaterThan(0.115);
  expect(position.getX(1)).toBeCloseTo(-position.getX(0));
  expect(position.getX(2)).toBeCloseTo(0.17);
  expect(position.getZ(3)).toBeLessThan(0.1);
  const regions = new BufferAttribute(new Uint8Array([0, 0, 0, 0]), 1);
  geometry.setAttribute("_body_region", regions);
  position.setXYZ(0, 0.23, 1.05, 0);
  position.setXYZ(1, 0.26, 0.87, 0);
  position.setXYZ(2, 0.08, 1.03, 0);
  position.setXYZ(3, -0.23, 1.05, 0);
  fitCharacterSeparates(geometry, { coverForearms: true });
  expect([...regions.array]).toEqual([3, 0, 0, 3]);
});

it("fits the player headband to the scalp and tucks the hair without changing authored costumes", () => {
  const definitions = new Map(
    [
      profile("shirt"),
      profile("hair-ponytail", { category: "hair" }),
      profile("headband", { category: "headgear" }),
    ].map((p) => [p.profile, p]),
  );
  const shirt = { slot: "shirt", profile: "shirt", color: "red" };
  const hair = { slot: "hair", profile: "hair-ponytail", color: "black" };
  const band = { slot: "HEAD", profile: "headband", color: "blue" };
  const plan = (layers: SpriteAppearance["layers"], fitted = true) =>
    characterModelAppearancePlan(
      { body: "male", version: 1, layers },
      definitions,
      "idle",
      fitted,
    );
  expect(plan([shirt, band]).some((p) => p.headbandFit === "bare")).toBe(true);
  const worn = plan([shirt, hair, band]);
  expect(worn.some((p) => p.headbandFit === "hair")).toBe(true);
  expect(worn.some((p) => p.crownFit === "ponytailWrap")).toBe(true);
  expect(plan([hair, band]).some((p) => p.crownFit || p.headbandFit)).toBe(false);
  expect(
    plan([shirt, hair, band], false).some((p) => p.crownFit || p.headbandFit),
  ).toBe(false);
});

it("closes both ends of a thigh pouch and keeps the lid on the leg through a high step", () => {
  const g = new BufferGeometry();
  const ring = [0.12, 0.04, 0.205, 0.04, 0.205, 0.109, 0.12, 0.109, 0.12, 0.04];
  const p: number[] = [],
    indices: number[] = [];
  for (const y of [0.685, 0.815]) {
    for (let i = 0; i < ring.length; i += 2) p.push(ring[i] ?? 0, y, ring[i + 1] ?? 0);
  }
  for (let i = 0; i < 4; i++) indices.push(i, i + 1, i + 5, i + 5, i + 1, i + 6);
  p.push(0.06, 0.73, 0.04, 0.08, 0.74, 0.05, 0.08, 0.76, 0.04);
  indices.push(10, 11, 12);
  g.setAttribute("position", new BufferAttribute(new Float32Array(p), 3));
  g.setIndex(indices);
  g.addGroup(0, indices.length, 0);
  g.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(52), 4));
  g.setAttribute("skinWeight", new BufferAttribute(new Float32Array(52), 4));
  pinTrouserPouch(g, [{ name: "base" }, { name: "leg1" }]);
  expect(g.index?.count).toBe(indices.length + 12);
  expect(g.groups[0]?.count).toBe(g.index?.count);
  const fitted = g.getAttribute("position");
  expect(fitted.getX(1)).toBeLessThan(0.18);
  expect(fitted.getZ(1)).toBeGreaterThan(0.04);
  expect(fitted.getX(10)).toBeCloseTo(0.06, 5);
  expect(fitted.getY(10)).toBeCloseTo(0.73, 5);
  expect(g.getAttribute("skinIndex").getX(8)).toBe(1);
  expect(g.getAttribute("skinWeight").getX(8)).toBe(1);
  expect(g.getAttribute("skinIndex").getX(12)).toBe(0);
  g.dispose();
});
