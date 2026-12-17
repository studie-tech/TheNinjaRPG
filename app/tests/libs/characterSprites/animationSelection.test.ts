import { expect, it } from "bun:test";
import { spriteActionAnimation } from "@/libs/characterSprites/actions";
import {
  characterAnimationNames,
  characterPreviewAnimationNames,
} from "@/validators/characterSprites";

it("selects attack families from combat semantics and the captured equipment appearance", () => {
  const action = { id: "weapon", type: "item", effects: [] };
  expect(spriteActionAnimation({ ...action, data: { weaponType: "BOW" } })).toBe(
    "shoot",
  );
  expect(
    spriteActionAnimation(
      { ...action, data: { weaponType: "BOW", characterProfile: "bow" } },
      "crossbow",
    ),
  ).toBe("crossbow");
  expect(spriteActionAnimation({ ...action, data: { weaponType: "SHURIKEN" } })).toBe(
    "throw",
  );
  expect(
    spriteActionAnimation({ ...action, data: { weaponType: "NONE" } }, "boomerang"),
  ).toBe("throw");
  expect(
    spriteActionAnimation({ ...action, data: { weaponType: "FIST_WEAPON" } }),
  ).toBe("punch");
  expect(spriteActionAnimation({ ...action, id: "basicAttack" })).toBe("punch");
  expect(
    spriteActionAnimation({ ...action, data: { statClassification: "Taijutsu" } }),
  ).toBe("punch");
  expect(spriteActionAnimation({ ...action, data: { weaponType: "SWORD" } })).toBe(
    "slash",
  );
  for (const weaponType of ["DAGGER", "POLEARM", "STAFF"])
    expect(spriteActionAnimation({ ...action, data: { weaponType } })).toBe("slash");
  expect(spriteActionAnimation({ ...action, id: "defensiveStance" })).toBe("block");
  expect(spriteActionAnimation({ ...action, id: "wait" })).toBe("idle");
  expect(
    spriteActionAnimation({
      ...action,
      type: "jutsu",
      data: { statClassification: "Ninjutsu" },
    }),
  ).toBe("spellcast");
});

it("offers every native motion as an explicit preview choice", () => {
  expect(characterPreviewAnimationNames).toEqual(characterAnimationNames);
  expect(characterPreviewAnimationNames).toContain("thrust");
});

it("restricts weapon sweeps to basic strikes with a melee grip", () => {
  const action = { id: "basicAttack", type: "basic", effects: [] };
  for (const profile of [
    "katana",
    "dagger",
    "hachiwara",
    "saber",
    "streamered-leaf-spear",
    "serpent-broadsword",
  ])
    expect(spriteActionAnimation(action, profile)).toBe("slash");
  for (const profile of [
    "shield",
    "bow",
    "crossbow",
    "shuriken",
    "inspection-canister",
    "gloves",
  ])
    expect(spriteActionAnimation(action, profile)).toBe("punch");
  expect(
    spriteActionAnimation(
      {
        ...action,
        id: "technique",
        type: "jutsu",
        data: { statClassification: "Taijutsu" },
      },
      "katana",
    ),
  ).toBe("punch");
});
