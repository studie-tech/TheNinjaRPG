import { afterEach, expect, it } from "bun:test";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { FighterEffects } from "@/layout/FighterEffects";
import { emptyPreBattleGearModifiers } from "@/libs/combat/damagePipeline";
import { maskBattle } from "@/libs/combat/masking";
import { makeBattleUser, makeCompleteBattle, makeEffect } from "../setup/combat";

afterEach(cleanup);

const user = makeBattleUser("hero", { username: "Hero" });
const current = { targetId: "hero", isNew: false, castThisRound: false };
const cast = { ...current, fromType: "jutsu" as const };
const skill = { ...current, fromType: "skill" as const };

it("keeps the active, passive and skill sections independently collapsible across rounds", () => {
  const battle = makeCompleteBattle({
    usersState: [user],
    usersEffects: [
      makeEffect("increaseheal", { power: 12, rounds: 2 }, cast),
      makeEffect("stun", { power: 80, rounds: 1, apReduction: 25 }, cast),
      makeEffect("decreasedamagetaken", { power: 20 }, skill),
      { ...makeEffect("shield", { power: 30 }, skill), isPetSpeciesEffect: true },
      makeEffect("decreaseheal", { power: 10 }, { ...current, fromType: "bloodline" }),
      makeEffect("increasemastery", { power: 15, masteryTypes: ["Ninjutsu"] }, skill),
      makeEffect("decreasemastery", { power: 10, masteryTypes: ["Taijutsu"] }, cast),
      {
        ...makeEffect("increasedamagegiven", { power: 8, elements: ["Fire"] }, current),
        fromType: "elementalMastery",
      },
      { ...makeEffect("poison", { rounds: 1 }, cast), rounds: 0 },
      makeEffect("recoil", { rounds: 1 }, { ...cast, targetId: "someone-else" }),
    ],
  });
  const view = render(<FighterEffects battle={battle} user={user} />);
  const tab = (name: string) =>
    fireEvent.mouseDown(view.getByRole("tab", { name }), { button: 0, ctrlKey: false });
  const panel = () => within(view.getByRole("tabpanel"));
  const button = (label: string) =>
    panel().getByRole("button", { name: `${label} (1)` });
  expect(view.getByLabelText("Deals: 0% reduction, 0% increase")).toBeTruthy();
  expect(view.getByLabelText("Takes: 20% reduction, 0% increase")).toBeTruthy();
  expect(panel().getByText("Increase healing")).toBeTruthy();
  expect(panel().queryByText("80")).toBeNull();
  fireEvent.click(button("Buffs"));
  expect(panel().queryByText("Increase healing")).toBeNull();
  expect(panel().getByText("Stun")).toBeTruthy();
  fireEvent.click(button("Debuffs"));
  expect(panel().queryByText("Stun")).toBeNull();
  tab("Passive effects (3)");
  expect(panel().getByText("Shield")).toBeTruthy();
  expect(panel().getByText("Decrease healing")).toBeTruthy();
  expect(panel().getByText("Decrease damage taken")).toBeTruthy();
  fireEvent.click(button("Skill Tree Passives"));
  view.rerender(<FighterEffects battle={{ ...battle, round: 2 }} user={user} />);
  expect(panel().queryByText("Decrease damage taken")).toBeNull();
  expect(button("Buffs").getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(button("Skill Tree Passives"));
  expect(panel().getByText("Decrease damage taken")).toBeTruthy();
  tab("Active effects (2)");
  expect(button("Buffs").getAttribute("aria-expanded")).toBe("false");
  expect(button("Debuffs").getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(view.getByText("Detailed effect breakdown"));
  expect(view.container.textContent).not.toMatch(/master|ninjutsu|taijutsu/i);
  expect(view.getByRole("button", { name: "Filter effects by source" })).toBeTruthy();
});

it("keeps private gear totals and mastery-only details out of live panels", () => {
  const battle = makeCompleteBattle({
    usersState: [user],
    usersEffects: [makeEffect("increasemastery", { power: 9 }, skill)],
  });
  const gear = {
    ...emptyPreBattleGearModifiers(),
    incDamageGivenFromGear: 12,
    incDamageGivenFromKeystone: 3,
  };
  battle.extraState.preBattleGearModifiers = { hero: gear };
  const presented = maskBattle(battle, "spectator");
  expect(presented.extraState).not.toHaveProperty("preBattleGearModifiers");
  const view = render(<FighterEffects battle={presented} user={user} />);
  expect(view.getByLabelText("Deals: 0% reduction, 0% increase")).toBeTruthy();
  expect(view.getByRole("tab", { name: "Passive effects (0)" })).toBeTruthy();
  expect(view.queryByText("Detailed effect breakdown")).toBeNull();
  expect(presented.usersEffects).toHaveLength(1);
  view.rerender(<FighterEffects battle={battle} user={user} replay />);
  expect(view.getByLabelText("Deals: 0% reduction, 15% increase")).toBeTruthy();
  expect(view.getByRole("tab", { name: "Passive effects (1)" })).toBeTruthy();
});
