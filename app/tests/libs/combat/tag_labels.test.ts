import { expect, it } from "bun:test";
import { POTENCY_TAG_LABELS } from "@/libs/combat/potency";
import { humanizeTagNames, TAG_LABELS } from "@/libs/combat/tagLabels";

it("spells joined tag names in battle-log lines as words", () => {
  expect(
    humanizeTagNames(
      "Shirayuri marked the ground with decreasedamagetaken for the next 2 rounds",
    ),
  ).toBe(
    "Shirayuri marked the ground with decrease damage taken for the next 2 rounds",
  );
  expect(
    humanizeTagNames("Ninja copied increasedamagegiven (10%), lifesteal (5%)"),
  ).toBe("Ninja copied increase damage given (10%), lifesteal (5%)");
  expect(humanizeTagNames("Ninja has immunity to onehitkill prevention")).toBe(
    "Ninja has immunity to one-hit kill prevention",
  );
});

it("leaves usernames and words that only contain a tag name unchanged", () => {
  const text = "increasedamagetakenNinja takes 10.00 damage from Finalstandfan";
  expect(humanizeTagNames(text)).toBe(text);
});

it("names every tag in readable lower-case words", () => {
  for (const [type, label] of Object.entries(TAG_LABELS)) {
    expect(label).toBe(label.toLowerCase());
    expect(label.replace(/[ -]/g, "")).toBe(type);
  }
});

it("keeps the potency selector labels in title case", () => {
  expect(POTENCY_TAG_LABELS.increasedamagetaken).toBe("Increase Damage Taken");
  expect(POTENCY_TAG_LABELS.increaseheal).toBe("Increase Heal");
  expect(POTENCY_TAG_LABELS.lifesteal).toBe("Lifesteal");
  expect(POTENCY_TAG_LABELS.all).toBe("All supported tags");
});
