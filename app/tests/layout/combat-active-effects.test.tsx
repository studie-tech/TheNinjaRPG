import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { VisualizeEffects, VisualizeGroundEffects } from "@/layout/VisualizeEffects";
import { getEffectMagnitude, getEffectPower } from "@/libs/combat/power";
import { applyEffects } from "@/libs/combat/process";
import { invertPower } from "@/libs/combat/tags";
import type { GroundEffect, UserEffect } from "@/libs/combat/types";
import { calcPoolCost, remainingEffectRounds } from "@/libs/combat/util";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import {
  makeBattleUser,
  makeCombatAction,
  makeCompleteBattle,
  makeDamageEffect,
  makeEffect,
} from "../setup/combat";

const userId = "holder";
const runtime = { targetId: userId, creatorId: userId, fromType: "jutsu" as const };
const storedCurse = (rounds = 2, damageBonusPercent = 70) =>
  makeEffect(
    "curse",
    { power: 50, rounds, damageBonusPercent },
    {
      ...runtime,
      curseState: { storedHealing: 125, activatedRound: 1 },
    },
  );

beforeEach(() => {
  installBrowserGlobals();
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  restoreBrowserGlobals();
});

function expectEffectRow(
  view: ReturnType<typeof render>,
  label: string,
  duration: string,
) {
  expect(
    view.getAllByText(label).map((text) => text.parentElement?.textContent),
  ).toContain(`${label} · ${duration}`);
}

describe("combat active effects", () => {
  it("labels prevention as a status and leaves out its internal power", () => {
    const effect = makeEffect(
      "buffprevent",
      { power: 100, powerPerLevel: 0.3, rounds: 1 },
      { ...runtime, isNew: false, level: 30 },
    );
    const view = render(<VisualizeEffects effects={[effect]} userId={userId} />);
    expectEffectRow(view, "Buff Prevention", "1 round");
    expect(view.container.textContent).not.toContain("109");
  });

  it("counts only usable rounds for protection against a later cast", () => {
    const shield = makeEffect(
      "stunprevent",
      { instant: true, rounds: 1 },
      { ...runtime, isNew: false, castThisRound: true },
    );
    const lock = makeEffect(
      "moveprevent",
      { instant: true, rounds: 1 },
      { ...runtime, isNew: false, castThisRound: true },
    );
    expect(remainingEffectRounds(shield)).toBe(1);
    expect(remainingEffectRounds(lock)).toBe(2);
  });

  it("labels an active stun without its completed success-roll chance", () => {
    const effect = makeEffect(
      "stun",
      { power: 80, rounds: 2, apReduction: 25 },
      { ...runtime, isNew: false },
    );
    const view = render(<VisualizeEffects effects={[effect]} userId={userId} />);
    expectEffectRow(view, "Stunned", "2 rounds");
    expect(view.container.textContent).not.toContain("80");
  });

  it("includes the current round in the duration of a newly cast instant Bind", () => {
    const bind = makeEffect(
      "stun",
      { power: 100, rounds: 1, instant: true, apReduction: 100 },
      { ...runtime, isNew: false, castThisRound: true },
    );
    const view = render(<VisualizeEffects effects={[bind]} userId={userId} />);
    expectEffectRow(view, "Stunned", "2 rounds");
    view.rerender(
      <VisualizeEffects
        effects={[{ ...bind, castThisRound: false }]}
        userId={userId}
      />,
    );
    expectEffectRow(view, "Stunned", "1 round");
  });

  it("distinguishes Absorb conversions and their real damage scope and rounds", () => {
    const effects = [
      makeEffect(
        "absorb",
        {
          power: 35,
          rounds: 3,
          poolsAffected: ["Chakra", "Health"],
          generalTypes: ["Highest"],
          elements: ["Fire"],
        },
        { ...runtime, id: "split", highestGenerals: ["speed"] },
      ),
      makeEffect(
        "absorb",
        { power: 20, rounds: 2, poolsAffected: ["Chakra"] },
        { ...runtime, id: "chakra" },
      ),
      makeEffect(
        "absorb",
        { power: 65, rounds: 3, poolsAffected: ["Stamina"] },
        { ...runtime, id: "opponent", targetId: "opponent" },
      ),
    ];
    const view = render(<VisualizeEffects effects={effects} userId={userId} />);
    expectEffectRow(
      view,
      "Absorb up to 35% of Speed damage, split across Chakra, Health",
      "3 rounds",
    );
    expectEffectRow(view, "Absorb up to 20% of damage into Chakra", "2 rounds");
    expect(view.container.textContent).not.toMatch(/Fire|55%|65%/);
  });

  it.each([false, true])(
    "preserves masked Absorb's Highest scope alongside an explicit general: %s",
    (hasExplicitGeneral) => {
      const effect = makeEffect(
        "absorb",
        {
          power: 35,
          rounds: 2,
          generalTypes: hasExplicitGeneral ? ["Strength", "Highest"] : ["Highest"],
        },
        { ...runtime, creatorId: "opponent", highestGenerals: undefined },
      );
      const view = render(<VisualizeEffects effects={[effect]} userId={userId} />);
      expectEffectRow(
        view,
        `Absorb up to 35% of ${hasExplicitGeneral ? "Strength or " : ""}Highest damage into Health`,
        "2 rounds",
      );
    },
  );

  it("uses a flat amount for Absorb in older battle data", () => {
    const absorb = makeEffect("absorb", { power: 35, rounds: 1 }, runtime);
    // Older packed effects can carry a flat calculation even though the current tag is percentage-only.
    const effect = { ...absorb, calculation: "static" } as unknown as UserEffect;
    const view = render(<VisualizeEffects effects={[effect]} userId={userId} />);
    expectEffectRow(view, "Absorb up to 35 damage into Health", "1 round");
  });

  it("distinguishes elemental scope from unrestricted damage and names mastery", () => {
    const effects = [
      makeEffect(
        "increasedamagegiven",
        { power: 20, rounds: 1, elements: ["None"] },
        { ...runtime, id: "non-elemental" },
      ),
      makeEffect(
        "increasedamagegiven",
        { power: 10, rounds: 1 },
        { ...runtime, id: "all-damage" },
      ),
      makeEffect(
        "increasemastery",
        { power: 15, rounds: 1, masteryTypes: ["Ninjutsu"] },
        { ...runtime, id: "mastery" },
      ),
    ];
    const view = render(<VisualizeEffects effects={effects} userId={userId} />);
    const damage = within(view.getByRole("region", { name: "Damage Given Buffs" }));
    expect(damage.getByText("Non-elemental", { selector: "div" }).textContent).toBe(
      "Non-elemental 20%",
    );
    expect(damage.getByText("All damage", { selector: "div" }).textContent).toBe(
      "All damage 10%",
    );
    expect(view.getByText("Ninjutsu", { selector: "div" }).textContent).toBe(
      "Ninjutsu +15%",
    );
  });

  it("caps stacked Parry at its effective maximum", () => {
    const effects = [60, 70].map((power) =>
      makeEffect("parry", { power, rounds: 3 }, { ...runtime, id: `parry-${power}` }),
    );
    const view = render(<VisualizeEffects effects={effects} userId={userId} />);
    expectEffectRow(view, "Parry +100%", "3 rounds");
  });

  it.each(["parry", "curse"] as const)(
    "caps scaled %s power at its applied percentage",
    (type) => {
      const effect = makeEffect(
        type,
        { power: 120, powerPerLevel: 0.3, rounds: 3 },
        { ...runtime, level: 100 },
      );
      const view = render(<VisualizeEffects effects={[effect]} userId={userId} />);
      const label = type === "parry" ? "Parry" : "Curse healing power";
      expectEffectRow(view, `${label} +100%`, "3 rounds");
    },
  );

  it("shows other statuses at their applied percentage", () => {
    const effect = makeEffect(
      "reflect",
      { power: 120, powerPerLevel: 0.3, rounds: 3, calculation: "percentage" },
      { ...runtime, level: 100 },
    );
    const view = render(<VisualizeEffects effects={[effect]} userId={userId} />);
    expectEffectRow(view, "Reflect +100%", "3 rounds");
  });

  it("shows ground effects at their applied percentage", () => {
    const effect = makeEffect(
      "reflect",
      { power: 120, powerPerLevel: 0.3, rounds: 3, calculation: "percentage" },
      { ...runtime, level: 100 },
    );
    const view = render(
      <VisualizeGroundEffects effects={[effect as unknown as GroundEffect]} />,
    );
    expect(view.getByText(/100%/)).toBeTruthy();
    expect(view.queryByText(/150%/)).toBeNull();
  });

  it("keeps static power uncapped and caps inverted percentage decreases at -100", () => {
    const tag = { power: 120, powerPerLevel: 0.3, rounds: 3 };
    const flat = makeEffect(
      "reflect",
      { ...tag, calculation: "static" },
      { ...runtime, level: 100 },
    );
    const flatDecrease = invertPower(
      makeEffect(
        "decreasedamagegiven",
        { ...tag, calculation: "static" },
        { ...runtime, level: 100 },
      ),
    );
    const decrease = invertPower(
      makeEffect(
        "decreasedamagegiven",
        { ...tag, calculation: "percentage" },
        { ...runtime, level: 100 },
      ),
    );
    expect(getEffectMagnitude(flat)).toBe(150);
    expect(getEffectPower(flatDecrease)).toBe(-150);
    expect(getEffectPower(decrease)).toBe(-100);
    expect(getEffectMagnitude(decrease)).toBe(100);
  });

  it("hides stored Curse healing with its filtered source", () => {
    window.localStorage.setItem("ve_include_jutsu", "false");
    const view = render(<VisualizeEffects effects={[storedCurse()]} userId={userId} />);
    expect(view.queryByText(/^Curse healing power \+/)).toBeNull();
    expect(view.queryByText("Curse Healing")).toBeNull();
    expect(view.queryByText(/125\.00 HP stored/)).toBeNull();
    expect(view.queryByText(/Configured damage bonus:/)).toBeNull();
  });

  it("labels the next Diffuse repayment as an upper bound when defenses reduce it", () => {
    const round = 3;
    const effectRuntime = {
      ...runtime,
      targetType: "user" as const,
      createdRound: round,
      isNew: true,
      castThisRound: true,
      level: 0,
    };
    const deferred = applyEffects(
      makeCompleteBattle({
        round,
        usersState: [makeBattleUser("attacker"), makeBattleUser(userId)],
        usersEffects: [
          makeDamageEffect({
            ...effectRuntime,
            creatorId: "attacker",
            power: 100,
            powerPerLevel: 0,
            calculation: "static",
            rounds: 0,
          }),
          makeEffect("diffuse", { power: 50, delayRounds: 1 }, effectRuntime),
        ],
      }),
      "attacker",
    ).newBattle;
    deferred.round += 1;
    deferred.usersEffects = [
      makeEffect(
        "decreasedamagetaken",
        { power: 50, calculation: "percentage", rounds: 3 },
        { ...effectRuntime, isNew: false, castThisRound: false },
      ),
    ];
    const holder = deferred.usersState.find((user) => user.userId === userId)!;
    expect(holder.diffuseDamage?.[0]?.remainingDamage).toBeCloseTo(40);
    const view = render(
      <VisualizeEffects
        effects={deferred.usersEffects}
        userId={userId}
        diffuseDamage={holder.diffuseDamage}
      />,
    );
    expect(view.getByText("Next repayment: up to 40.00 HP")).toBeTruthy();
    const repaid = applyEffects(deferred, userId).newBattle;
    const remaining = repaid.usersState.find((user) => user.userId === userId)!;
    expect(holder.curHealth - remaining.curHealth).toBeCloseTo(20);
    view.rerender(
      <VisualizeEffects
        effects={repaid.usersEffects}
        userId={userId}
        diffuseDamage={remaining.diffuseDamage}
      />,
    );
    expect(view.queryByText("Deferred Damage")).toBeNull();
  });

  it.each([1, 2])("labels stored Curse healing with %s remaining rounds", (rounds) => {
    const view = render(
      <VisualizeEffects effects={[storedCurse(rounds)]} userId={userId} />,
    );
    expect(
      view.getByText(
        `125.00 HP stored · ${rounds} ${rounds === 1 ? "round" : "rounds"} remaining`,
      ),
    ).toBeTruthy();
  });

  it("distinguishes Curse healing power from its configured damage bonus", () => {
    const view = render(<VisualizeEffects effects={[storedCurse()]} userId={userId} />);
    expectEffectRow(view, "Curse healing power +50%", "2 rounds");
    expect(view.getByText("Configured damage bonus: +70%")).toBeTruthy();
  });

  it("keeps stacked Curse bonuses separate rather than displaying an additive total", () => {
    const second = { ...storedCurse(3, 20), id: "second-curse", creatorId: "ally" };
    const view = render(
      <VisualizeEffects effects={[storedCurse(), second]} userId={userId} />,
    );
    expect(view.getByText("Configured damage bonus: +70%")).toBeTruthy();
    expect(view.getByText("Configured damage bonus: +20%")).toBeTruthy();
    expect(view.queryByText("Configured damage bonus: +90%")).toBeNull();
  });

  it("shows the configured bonus when a Seal disables the Curse", () => {
    window.localStorage.setItem("ve_include_item", "false");
    const curse = { ...storedCurse(), fromType: "bloodline" as const };
    const seal = makeEffect(
      "seal",
      { rounds: 2 },
      { ...runtime, fromType: "item", isNew: false },
    );
    const view = render(<VisualizeEffects effects={[curse, seal]} userId={userId} />);
    expect(view.getByText("Configured damage bonus: +70%").className).not.toContain(
      "line-through",
    );
  });

  it("hides damage bonuses for expired and settled Curses", () => {
    const expired = { ...storedCurse(), rounds: 0 };
    const settled = {
      ...storedCurse(),
      id: "settled",
      curseState: { storedHealing: 125, activatedRound: 1, settled: true },
    };
    const view = render(
      <VisualizeEffects effects={[expired, settled]} userId={userId} />,
    );
    expect(view.queryByText(/Configured damage bonus:/)).toBeNull();
  });

  const gearReflect = (rounds?: number) =>
    makeEffect(
      "reflect",
      { power: 8, rounds, calculation: "percentage" },
      { ...runtime, id: "gear-reflect", fromType: "accessory", isNew: false },
    );
  const jutsuReflect = () =>
    makeEffect(
      "reflect",
      { power: 30, powerPerLevel: 0.4, rounds: 2, calculation: "percentage" },
      { ...runtime, id: "jutsu-reflect", level: 25 },
    );

  it("adds an active Reflect jutsu to Reflect from gear", () => {
    const view = render(
      <VisualizeEffects effects={[gearReflect(3), jutsuReflect()]} userId={userId} />,
    );
    expectEffectRow(view, "Reflect +48%", "2–3 rounds");
  });

  it("marks a total that mixes a timed effect with an untimed effect", () => {
    const view = render(
      <VisualizeEffects effects={[gearReflect(), jutsuReflect()]} userId={userId} />,
    );
    expectEffectRow(view, "Reflect +48%", "Mixed durations");
  });

  it("says which effects the source filter hides and can show them again", () => {
    window.localStorage.setItem("ve_include_jutsu", "false");
    const view = render(
      <VisualizeEffects effects={[gearReflect(3), jutsuReflect()]} userId={userId} />,
    );
    expectEffectRow(view, "Reflect +8%", "3 rounds");
    expect(view.getByText(/1 effect hidden by the Jutsu filter/)).toBeTruthy();
    fireEvent.click(view.getByText("Show all"));
    expectEffectRow(view, "Reflect +48%", "2–3 rounds");
    expect(view.queryByText(/hidden by the/)).toBeNull();
  });

  it("makes the source filter a focusable button that opens its source controls", () => {
    const view = render(
      <VisualizeEffects effects={[jutsuReflect()]} userId={userId} />,
    );
    const trigger = view.getByRole("button", { name: "Filter effects by source" });
    trigger.focus();
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute("type")).toBe("button");
    fireEvent.click(trigger);
    expect(view.getByRole("switch", { name: "Jutsu" })).toBeTruthy();
  });

  it("uses player-facing potency target labels", () => {
    const effect = makeEffect(
      "increasepotency",
      {
        power: 20,
        rounds: 2,
        affectedTag: ["increasedamagegiven"],
        affectedElements: ["Fire"],
      },
      { ...runtime, id: "damage-potency" },
    );
    const view = render(<VisualizeEffects effects={[effect]} userId={userId} />);
    expectEffectRow(view, "Potency (Increase Damage Given; Fire) +20", "2 rounds");
  });

  it("lists active effects that have no dedicated section", () => {
    const effects = [
      makeEffect(
        "increasepotency",
        { power: 20, rounds: 2, affectedTag: ["reflect"] },
        { ...runtime, id: "potency" },
      ),
      makeEffect(
        "decreasepoolcost",
        { power: 10, calculation: "percentage" },
        { ...runtime, id: "poolcost", fromType: "bloodline" },
      ),
      makeEffect("visual", { rounds: 2 }, { ...runtime, id: "visual" }),
    ];
    const view = render(<VisualizeEffects effects={effects} userId={userId} />);
    expect(view.getByText("Other Effects")).toBeTruthy();
    expectEffectRow(view, "Potency (Reflect) +20", "2 rounds");
    expect(view.getByText("Health Cost -10%")).toBeTruthy();
    expect(view.queryByText(/^Visual/)).toBeNull();
  });

  it("keeps sequential pool-cost modifiers on individual rows", () => {
    const effects = [2, 3].map((rounds) =>
      makeEffect(
        "decreasepoolcost",
        { power: 10, calculation: "percentage", poolsAffected: ["Chakra"], rounds },
        { ...runtime, id: `pool-cost-${rounds}` },
      ),
    );
    const view = render(<VisualizeEffects effects={effects} userId={userId} />);
    expectEffectRow(view, "Chakra Cost -10%", "2 rounds");
    expectEffectRow(view, "Chakra Cost -10%", "3 rounds");
    expect(view.queryByText("Chakra Cost -20%")).toBeNull();
    expect(
      calcPoolCost(
        makeCombatAction({ chakraCost: 100 }),
        effects,
        makeBattleUser(userId),
      ).cpCost,
    ).toBe(81);
  });

  it("names the pool on each cost modifier", () => {
    const effects = [
      makeEffect(
        "decreasepoolcost",
        { power: 25, rounds: 3, poolsAffected: ["Chakra"] },
        { ...runtime, id: "chakra-cost" },
      ),
      makeEffect(
        "increasepoolcost",
        { power: 65, rounds: 3, poolsAffected: ["Stamina"] },
        { ...runtime, id: "stamina-cost" },
      ),
    ];
    const view = render(<VisualizeEffects effects={effects} userId={userId} />);
    expectEffectRow(view, "Chakra Cost -25%", "3 rounds");
    expectEffectRow(view, "Stamina Cost +65%", "3 rounds");
  });

  it("does not display a pool-cost modifier with no selected pool", () => {
    const effect = makeEffect(
      "decreasepoolcost",
      { power: 25, rounds: 3, poolsAffected: [] },
      runtime,
    );
    const view = render(<VisualizeEffects effects={[effect]} userId={userId} />);
    expect(view.queryByText("Other Effects")).toBeNull();
  });

  it("keeps pool-cost rows separate when flat and percentage modifiers are interleaved", () => {
    const effects = [
      makeEffect(
        "increasepoolcost",
        { power: 10, calculation: "static", poolsAffected: ["Chakra"], rounds: 2 },
        { ...runtime, id: "flat-before" },
      ),
      makeEffect(
        "decreasepoolcost",
        { power: 50, calculation: "percentage", poolsAffected: ["Chakra"], rounds: 2 },
        { ...runtime, id: "percentage" },
      ),
      makeEffect(
        "increasepoolcost",
        { power: 10, calculation: "static", poolsAffected: ["Chakra"], rounds: 3 },
        { ...runtime, id: "flat-after" },
      ),
    ];
    const view = render(<VisualizeEffects effects={effects} userId={userId} />);
    expectEffectRow(view, "Chakra Cost +10", "2 rounds");
    expectEffectRow(view, "Chakra Cost -50%", "2 rounds");
    expectEffectRow(view, "Chakra Cost +10", "3 rounds");
    expect(
      calcPoolCost(
        makeCombatAction({ chakraCost: 100 }),
        effects,
        makeBattleUser(userId),
      ).cpCost,
    ).toBe(65);
  });

  it("distinguishes current enmity from damage-generated aggro", () => {
    const effects = [
      makeEffect(
        "increaseaggro",
        { power: 20, aggroMode: "ENMITY", rounds: 2 },
        { ...runtime, id: "enmity" },
      ),
      makeEffect(
        "decreaseaggro",
        { power: 20, aggroMode: "GENERATION", rounds: 2 },
        { ...runtime, id: "generation" },
      ),
    ];
    const view = render(<VisualizeEffects effects={effects} userId={userId} />);
    expectEffectRow(view, "Aggro (Current Enmity) +20%", "2 rounds");
    expectEffectRow(view, "Aggro (Generation) -20%", "2 rounds");
    expect(view.queryByText(/Aggro 0%/)).toBeNull();
  });

  it("keeps percentage heal modifiers under Heal Given only", () => {
    const effect = makeEffect(
      "increaseheal",
      { power: 20, rounds: 2, calculation: "percentage" },
      { ...runtime, id: "heal-mod" },
    );
    const view = render(<VisualizeEffects effects={[effect]} userId={userId} />);
    expect(view.getByText("Heal Given")).toBeTruthy();
    expect(view.queryByText("Other Effects")).toBeNull();
  });

  it("separates classification and tag potency for the same element", () => {
    const potency = (fromType: "skill" | "jutsu", power: number) =>
      makeEffect(
        "increasepotency",
        { power, rounds: 2, affectedTag: ["reflect"], affectedElements: ["Fire"] },
        { ...runtime, id: fromType, fromType },
      );
    const view = render(
      <VisualizeEffects
        effects={[potency("skill", 20), potency("jutsu", 10)]}
        userId={userId}
      />,
    );
    expectEffectRow(view, "Potency (Reflect; Fire; Skills) +20", "2 rounds");
    expectEffectRow(view, "Potency (Reflect; Fire; Jutsu/items) +10", "2 rounds");
  });

  it("keeps potency for different element selections on separate rows", () => {
    const potency = (id: string, power: number, affectedElements: string[]) =>
      makeEffect(
        "increasepotency",
        { power, rounds: 2, affectedTag: ["reflect"], affectedElements } as never,
        { ...runtime, id },
      );
    const view = render(
      <VisualizeEffects
        effects={[potency("fire", 20, ["Fire"]), potency("water", 30, ["Water"])]}
        userId={userId}
      />,
    );
    expectEffectRow(view, "Potency (Reflect; Fire; Jutsu/items) +20", "2 rounds");
    expectEffectRow(view, "Potency (Reflect; Water; Jutsu/items) +30", "2 rounds");
    expect(view.queryByText(/\+50/)).toBeNull();
  });

  it("resolves partial tag overlaps without hiding the skill's other tags", () => {
    const skill = makeEffect(
      "increasepotency",
      {
        power: 5,
        rounds: 10,
        affectedTag: ["damage", "heal"],
      },
      { ...runtime, fromType: "skill", id: "skill" },
    );
    const jutsu = makeEffect(
      "increasepotency",
      {
        power: 10,
        rounds: 2,
        affectedTag: ["damage"],
      },
      { ...runtime, id: "jutsu" },
    );
    const original = structuredClone(skill);
    const view = render(<VisualizeEffects effects={[skill, jutsu]} userId={userId} />);
    expectEffectRow(view, "Potency (Damage) +10", "2 rounds");
    expectEffectRow(view, "Potency (Heal) +5", "10 rounds");
    expect(skill).toEqual(original);
    view.rerender(<VisualizeEffects effects={[jutsu, skill]} userId={userId} />);
    expectEffectRow(view, "Potency (Damage) +10", "2 rounds");
    jutsu.rounds = 0;
    view.rerender(<VisualizeEffects effects={[skill, jutsu]} userId={userId} />);
    expectEffectRow(view, "Potency (Damage, Heal) +5", "10 rounds");
  });

  it("keeps broad skill and meal contributions separate from narrower jutsu potency", () => {
    const skill = makeEffect(
      "increasepotency",
      { power: 5, rounds: 10, affectedTag: ["all"], affectedElements: ["Water"] },
      { ...runtime, fromType: "skill", id: "skill" },
    );
    const jutsu = makeEffect(
      "increasepotency",
      {
        power: 10,
        rounds: 3,
        affectedTag: ["damage", "heal"],
        affectedElements: ["Water"],
      },
      { ...runtime, id: "jutsu" },
    );
    const meal = makeEffect(
      "increasepotency",
      { power: 3, affectedTag: ["all"], affectedElements: ["Water"] },
      {
        ...runtime,
        fromType: "item",
        id: "meal",
        timedBuffExpiresAt: Date.now() + 60_000,
      },
    );
    const view = render(
      <VisualizeEffects effects={[skill, jutsu, meal]} userId={userId} />,
    );
    expectEffectRow(view, "Potency (Damage, Heal; Water; Jutsu/items) +10", "3 rounds");
    expectEffectRow(view, "Potency (Water; Skills) +5", "10 rounds");
    expect(view.getByText("Potency (Water; Other bonuses) +3")).toBeTruthy();
  });

  it("shows source contributions when overlapping element scopes depend on the jutsu", () => {
    const skill = makeEffect(
      "increasepotency",
      {
        power: 5,
        rounds: 10,
        affectedTag: ["damage"],
        affectedElements: ["Water", "Fire"],
      },
      { ...runtime, fromType: "skill", id: "skill" },
    );
    const item = makeEffect(
      "increasepotency",
      {
        power: 10,
        rounds: 2,
        affectedTag: ["damage"],
        affectedElements: ["Water"],
      },
      { ...runtime, fromType: "item", id: "item" },
    );
    const view = render(<VisualizeEffects effects={[skill, item]} userId={userId} />);
    expectEffectRow(view, "Potency (Damage; Water; Jutsu/items) +10", "2 rounds");
    expectEffectRow(view, "Potency (Damage; Fire, Water; Skills) +5", "10 rounds");
    expect(view.getByText(/Each jutsu uses the larger matching/)).toBeTruthy();
    expect(view.queryByText(/\+15/)).toBeNull();
  });

  it.each(["jutsu", "item"] as const)(
    "shows skill and %s potency separately until expiry",
    (fromType) => {
      const skill = makeEffect(
        "increasepotency",
        { power: 5, rounds: 10, affectedTag: ["damage"], affectedElements: ["Water"] },
        { ...runtime, id: "skill-potency", fromType: "skill" },
      );
      const active = makeEffect(
        "increasepotency",
        { power: 10, rounds: 2, affectedTag: ["damage"], affectedElements: ["Water"] },
        { ...runtime, id: "active-potency", fromType },
      );
      const view = render(
        <VisualizeEffects effects={[skill, active]} userId={userId} />,
      );
      expectEffectRow(view, "Potency (Damage; Water; Jutsu/items) +10", "2 rounds");
      expectEffectRow(view, "Potency (Damage; Water; Skills) +5", "10 rounds");
      expect(view.queryByText(/\+15/)).toBeNull();
      view.rerender(<VisualizeEffects effects={[active, skill]} userId={userId} />);
      expectEffectRow(view, "Potency (Damage; Water; Jutsu/items) +10", "2 rounds");
      expectEffectRow(view, "Potency (Damage; Water; Skills) +5", "10 rounds");
      active.rounds = 0;
      view.rerender(<VisualizeEffects effects={[skill, active]} userId={userId} />);
      expectEffectRow(view, "Potency (Damage; Water) +5", "10 rounds");
    },
  );

  it.each([false, true])(
    "uses only active seals for potency with expired=%s",
    (expired) => {
      const potency = makeEffect(
        "increasepotency",
        { power: 5, affectedTag: ["damage"] },
        {
          ...runtime,
          id: "bloodline-potency",
          fromType: "bloodline",
        },
      );
      const seal = makeEffect(
        "seal",
        { rounds: undefined },
        {
          ...runtime,
          id: "timed-seal",
          timedBuffExpiresAt: Date.now() + (expired ? -60000 : 60000),
        },
      );
      potency.rounds = undefined;
      const view = render(
        <VisualizeEffects effects={[potency, seal]} userId={userId} />,
      );
      expect(view.getAllByText(/^Potency/)).toHaveLength(1);
      const row = view.getByText(
        expired ? "Potency (Damage) +5" : "Potency (Damage) 0",
      );
      expect(row.classList.contains("line-through")).toBe(!expired);
    },
  );

  it("names and colors damage modifiers by their effect on the fighter", () => {
    const mod = (type: string, id: string, power: number, elements?: string[]) =>
      makeEffect(
        type as "increasedamagegiven",
        { power, rounds: 2, elements } as never,
        {
          ...runtime,
          id,
        },
      );
    const view = render(
      <VisualizeEffects
        effects={[
          mod("increasedamagegiven", "dgb", 20, ["Fire"]),
          mod("decreasedamagegiven", "dgr", 15, ["Water"]),
          mod("decreasedamagetaken", "dtr", 25, ["Wind"]),
          mod("increasedamagetaken", "dti", 30, ["Lightning"]),
        ]}
        userId={userId}
      />,
    );
    const sections = [
      ["Damage Given Buffs", "Fire", "20%", "green"],
      ["Damage Given Reduction", "Water", "15%", "red"],
      ["Damage Taken Reduction", "Wind", "25%", "green"],
      ["Damage Taken Increase", "Lightning", "30%", "red"],
    ] as const;
    for (const [label, element, value, color] of sections) {
      const section = view.getByRole("region", { name: label });
      expect(within(section).getByText(label)).toBeTruthy();
      expect(section.querySelector("abbr")).toBeNull();
      const scope = within(section).getByText(element, { selector: "div" });
      expect(scope.className).not.toMatch(/text-(green|red)-/);
      const amount = within(section).getByText(value);
      expect(amount.classList.contains(`text-${color}-700`)).toBe(true);
      expect(amount.classList.contains(`dark:text-${color}-400`)).toBe(true);
      expect(
        amount.classList.contains(
          `in-[:is([role=tooltip],[data-sidebar-content],.tnr-pixel-side-panel)]:text-${color}-400`,
        ),
      ).toBe(true);
      expect(within(section).getByText("2 rounds").className).not.toMatch(
        /text-(green|red)-/,
      );
      expect(section.textContent).not.toMatch(/[+-]\d/);
    }
    expect(view.queryByText("Damage Given")).toBeNull();
    expect(view.queryByText("Damage Taken")).toBeNull();
  });

  it.each([false, true])(
    "preserves zero damage modifier directions with seal=%s",
    (sealed) => {
      const modifiers = [
        ["increasedamagegiven", "Damage Given Buffs", "Fire"],
        ["decreasedamagegiven", "Damage Given Reduction", "Water"],
        ["decreasedamagetaken", "Damage Taken Reduction", "Wind"],
        ["increasedamagetaken", "Damage Taken Increase", "Lightning"],
      ] as const;
      const effects = modifiers.map(([type, , element]) =>
        makeEffect(
          type,
          { power: sealed ? 20 : 0, rounds: 2, elements: [element] },
          { ...runtime, id: type, fromType: "bloodline" },
        ),
      );
      if (sealed) {
        effects.push(makeEffect("seal", { rounds: 2 }, { ...runtime, isNew: false }));
      }
      const view = render(<VisualizeEffects effects={effects} userId={userId} />);
      for (const [, label] of modifiers) {
        const section = view.getByRole("region", { name: label });
        const value = within(section).getByText("0%");
        expect(value.classList.contains("line-through")).toBe(sealed);
        expect(value.className).not.toMatch(/text-(green|red)-/);
        expect(section.textContent).toContain("2 rounds");
      }
    },
  );

  it("colors signed non-damage values by their direction", () => {
    const effects = [
      makeEffect(
        "decreasestat",
        { power: 12, rounds: 2, direction: "offence" },
        runtime,
      ),
      makeEffect("increasemastery", { power: 13, rounds: 2 }, runtime),
      makeEffect("increaseheal", { power: 20, rounds: 2 }, runtime),
    ];
    const view = render(<VisualizeEffects effects={effects} userId={userId} />);
    expect(view.getByText("-12%").classList.contains("text-red-700")).toBe(true);
    expect(view.getByText("+13%").classList.contains("text-green-700")).toBe(true);
    expect(view.getByText("+20%").classList.contains("text-green-700")).toBe(true);
  });

  it("keeps an amount neutral when it rounds to zero", () => {
    const effect = makeEffect(
      "increasedamagegiven",
      { power: 0.4, rounds: 2 },
      runtime,
    );
    const view = render(<VisualizeEffects effects={[effect]} userId={userId} />);
    expect(view.getByText("0%").className).not.toMatch(/text-(green|red)-/);
  });

  it("colors residual damage as harmful when its magnitude is positive", () => {
    const effect = makeDamageEffect({
      ...runtime,
      calculation: "static",
      power: 17,
      rounds: 2,
    });
    const view = render(<VisualizeEffects effects={[effect]} userId={userId} />);
    expect(view.getByText("+17").classList.contains("text-red-700")).toBe(true);
  });

  it("files a net damage modifier under the direction it ends up in", () => {
    const mod = (type: string, id: string, power: number) =>
      makeEffect(type as "increasedamagetaken", { power, rounds: 2 } as never, {
        ...runtime,
        id,
      });
    const view = render(
      <VisualizeEffects
        effects={[
          mod("increasedamagetaken", "up", 10),
          mod("decreasedamagetaken", "down", 25),
        ]}
        userId={userId}
      />,
    );
    const reduction = view.getByRole("region", { name: "Damage Taken Reduction" });
    expect(reduction.textContent).toContain("15%");
    expect(view.queryByRole("region", { name: "Damage Taken Increase" })).toBeNull();
  });

  it.each([false, true])(
    "displays the strongest recoil's own duration (reversed: %s)",
    (reversed) => {
      const strong = makeEffect(
        "recoil",
        { power: 40, rounds: 1, calculation: "percentage" },
        { ...runtime, id: "recoil-strong" },
      );
      const weak = makeEffect(
        "recoil",
        { power: 20, rounds: 3, calculation: "percentage" },
        { ...runtime, id: "recoil-weak" },
      );
      const effects = reversed ? [weak, strong] : [strong, weak];
      const view = render(<VisualizeEffects effects={effects} userId={userId} />);
      expectEffectRow(view, "Recoil +40%", "1 round");
      expect(view.queryByText(/Recoil \+60%/)).toBeNull();
    },
  );

  it("uses the longest duration among equally strong recoil effects", () => {
    const effects = [1, 3].map((rounds) =>
      makeEffect(
        "recoil",
        { power: 40, rounds },
        { ...runtime, id: `recoil-${rounds}` },
      ),
    );
    const view = render(<VisualizeEffects effects={effects} userId={userId} />);
    expectEffectRow(view, "Recoil +40%", "3 rounds");
  });
});
