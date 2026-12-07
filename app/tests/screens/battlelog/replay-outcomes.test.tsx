import { afterEach, expect, it } from "bun:test";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { ReplayFighters } from "@/screens/battlelog/ReplayFighters";
import { makeBattleUser, makeCompleteBattle, makeEffect } from "../../setup/combat";

afterEach(cleanup);

const recording = () =>
  makeCompleteBattle({
    activeUserId: "hero",
    usersState: [
      makeBattleUser("hero", { username: "Hero", direction: "left" }),
      makeBattleUser("rival", { username: "Rival", direction: "right" }),
    ],
  });

it("keeps each recorded outcome on its fighter regardless of side or replay position", () => {
  const view = render(
    <ReplayFighters
      battle={recording()}
      outcomes={{ rival: "Won", hero: "Lost" }}
      compact
    />,
  );
  const hero = within(view.getByRole("region", { name: "Hero status" }));
  const rival = within(view.getByRole("region", { name: "Rival status" }));
  expect(hero.getByLabelText("Hero final result: Lost")).toBeTruthy();
  expect(hero.queryByText("Won")).toBeNull();
  expect(rival.getByLabelText("Rival final result: Won")).toBeTruthy();
  expect(hero.getByLabelText("Hero current turn")).toBeTruthy();
  expect(hero.queryByText("Current turn")).toBeNull();
  expect(hero.getByText("Final:")).toBeTruthy();
  view.rerender(
    <ReplayFighters
      battle={{ ...recording(), activeUserId: "rival" }}
      outcomes={{ rival: "Won", hero: "Lost" }}
      compact
    />,
  );
  expect(hero.queryByLabelText("Hero current turn")).toBeNull();
  expect(rival.getByLabelText("Rival current turn")).toBeTruthy();
});

it("leaves unknown results blank and does not give a summon its owner's result", () => {
  const battle = recording();
  battle.usersState.push(
    makeBattleUser("summon", {
      username: "Summon",
      controllerId: "hero",
      isSummon: true,
    }),
  );
  const view = render(
    <ReplayFighters battle={battle} outcomes={{ hero: "Won", rival: null }} />,
  );
  expect(
    within(view.getByRole("region", { name: "Hero status" })).getByText("Won"),
  ).toBeTruthy();
  for (const name of ["Rival", "Summon"]) {
    const card = within(view.getByRole("region", { name: `${name} status` }));
    expect(card.queryByText("Final:")).toBeNull();
    expect(card.queryByText("Not recorded")).toBeNull();
  }
});

it("matches original AI-controlled fighters to their recorded player identity", () => {
  const battle = recording();
  battle.usersState[0] = makeBattleUser("copy", {
    username: "Hero",
    controllerId: "hero",
    isOriginal: true,
    isAi: true,
  });
  const view = render(
    <ReplayFighters battle={battle} outcomes={{ hero: "Won" }} compact />,
  );
  expect(view.getByLabelText("Hero final result: Won")).toBeTruthy();
  view.rerender(
    <ReplayFighters battle={battle} outcomes={{ hero: "Won", copy: null }} compact />,
  );
  expect(view.queryByLabelText("Hero final result: Won")).toBeNull();
});

it("preserves draws and fled results instead of inferring wins or losses", () => {
  const view = render(
    <ReplayFighters
      battle={recording()}
      outcomes={{ hero: "Draw", rival: "Fled" }}
      isFinished
    />,
  );
  expect(view.getByLabelText("Hero final result: Draw")).toBeTruthy();
  expect(view.getByLabelText("Rival final result: Fled")).toBeTruthy();
  expect(view.queryByLabelText(/current turn/)).toBeNull();
});

it("keeps independent effect selections and inclusive modifier bars through replay frames", () => {
  const battle = recording();
  const active = makeEffect(
    "increaseheal",
    { rounds: 30, power: 10 },
    {
      id: "active",
      targetId: "hero",
      fromType: "jutsu",
      isNew: false,
      castThisRound: false,
    },
  );
  const passive = makeEffect(
    "increasedamagegiven",
    { rounds: 30, power: 25, calculation: "percentage" },
    {
      id: "passive",
      targetId: "hero",
      fromType: "armor",
      isNew: false,
      castThisRound: false,
    },
  );
  battle.usersEffects = [active, passive];
  const view = render(<ReplayFighters battle={battle} />);
  const hero = within(view.getByRole("region", { name: "Hero status" }));
  const rival = within(view.getByRole("region", { name: "Rival status" }));
  expect(
    hero.getByRole("tab", { name: "Active effects (1)" }).getAttribute("aria-selected"),
  ).toBe("true");
  expect(hero.getByRole("tabpanel").textContent).toContain("Increase healing");
  expect(hero.getByRole("tabpanel").textContent).not.toContain("Increase damage given");
  expect(rival.getByRole("tab", { name: "Passive effects (0)" })).toBeTruthy();
  const modifiers = hero.getByLabelText("Deals: 0% reduction, 25% increase");
  fireEvent.mouseDown(hero.getByRole("tab", { name: "Passive effects (1)" }), {
    button: 0,
    ctrlKey: false,
  });
  expect(hero.getByRole("tabpanel").textContent).toContain("Increase damage given");
  expect(hero.getByRole("tabpanel").textContent).not.toContain("Increase healing");
  expect(
    rival
      .getByRole("tab", { name: "Active effects (0)" })
      .getAttribute("aria-selected"),
  ).toBe("true");
  expect(hero.getByLabelText("Deals: 0% reduction, 25% increase")).toBe(modifiers);
  view.rerender(
    <ReplayFighters
      battle={{
        ...battle,
        round: 2,
        usersEffects: [passive, { ...active, id: "another" }, active],
      }}
    />,
  );
  expect(
    hero
      .getByRole("tab", { name: "Passive effects (1)" })
      .getAttribute("aria-selected"),
  ).toBe("true");
  expect(hero.getByRole("tab", { name: "Active effects (2)" })).toBeTruthy();
  expect(hero.getByRole("tabpanel").textContent).toContain("Increase damage given");
});
