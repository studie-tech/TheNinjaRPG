import { expect, it } from "bun:test";
import {
  characterPreviewAnimation,
  spriteActionAnimation,
} from "@/libs/characterSprites/actions";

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

/** Explicit preview requests must use the same compatible attack as gameplay. */
it("maps the incompatible source thrust to the supported melee swing in previews", () => {
  expect(characterPreviewAnimation("thrust")).toBe("slash");
  for (const animation of ["walk", "slash", "shoot", "crossbow", "throw"] as const)
    expect(characterPreviewAnimation(animation)).toBe(animation);
});
