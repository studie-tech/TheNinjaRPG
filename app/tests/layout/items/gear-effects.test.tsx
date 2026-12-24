import { afterEach, expect, it } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { GearEffectsList, gearEffectRows } from "@/layout/items/GearEffects";

afterEach(cleanup);

const worn = (over: Record<string, unknown> = {}, item: Record<string, unknown> = {}) =>
  ({
    id: "vest",
    itemId: "vest",
    equipped: "CHEST",
    quantity: 1,
    level: 1,
    durability: 50,
    imbuements: [],
    ...over,
    item: {
      id: "vest",
      name: "Vest",
      image: null,
      rarity: "RARE",
      itemType: "ARMOR",
      slot: "CHEST",
      maxDurability: 50,
      bloodlineId: null,
      requiredSkillId: null,
      canBeImbued: false,
      effects: [
        { type: "decreasedamagetaken", power: 5, calculation: "percentage", rounds: 9 },
        { type: "increasepoolcost", power: 10, calculation: "percentage", rounds: 9 },
      ],
      ...item,
    },
  }) as unknown as UserItemWithRelations;

const wearer = {
  level: 50,
  bloodlineId: null,
  ninjutsuMastery: 10,
  genjutsuMastery: 10,
  taijutsuMastery: 10,
  bukijutsuMastery: 10,
  bloodlineMastery: 10,
  sageMastery: 10,
  userSkills: [],
} as never as Parameters<typeof gearEffectRows>[1];

it("words the effects as the item's card does, harmful ones apart", () => {
  render(<GearEffectsList rows={gearEffectRows([worn()], wearer)} />);
  const [gain, drawback] = screen.getAllByRole("listitem");
  expect(gain?.textContent).toContain("Damage taken−5%, 9 rounds");
  expect(gain?.querySelector(".text-success")).not.toBeNull();
  expect(drawback?.textContent).toContain("Pool cost+10%");
  expect(drawback?.querySelector(".text-success")).toBeNull();
  expect(drawback?.querySelector(".text-destructive")).not.toBeNull();
});

it.each([
  ["PVE", "PvE only"],
  ["PVP", "PvP only"],
  ["BOTH", null],
])("says which battles gear for %s counts in", (battleUsageType, note) => {
  render(
    <GearEffectsList rows={gearEffectRows([worn({}, { battleUsageType })], wearer)} />,
  );
  const [row] = screen.getAllByRole("listitem");
  if (note) expect(row?.textContent).toContain(note);
  else expect(row?.textContent).not.toContain("only");
});

it("leaves out effects without any power, but not those that never have one", () => {
  const effects = [
    { type: "increasedamagegiven", power: 0, calculation: "percentage", rounds: 9 },
    { type: "immunity", power: 0, calculation: "percentage", rounds: 9 },
  ];
  const rows = gearEffectRows([worn({}, { effects })], wearer);
  expect(rows.map(({ type }) => type)).toEqual(["immunity"]);
});

it.each([
  ["worn out", worn({ durability: 0 })],
  ["without its mastery", worn({}, { requiredNinjutsuMastery: 500 })],
  ["without its skill", worn({}, { requiredSkillId: "skill" })],
  ["without its bloodline", worn({}, { bloodlineId: "lava" })],
])("leaves out gear that battles switch off: %s", (_reason, gear) => {
  expect(gearEffectRows([gear], wearer)).toEqual([]);
});
