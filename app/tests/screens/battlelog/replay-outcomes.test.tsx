import { afterEach, expect, it } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";
import { ReplayFighters } from "@/screens/battlelog/ReplayFighters";
import { makeBattleUser, makeCompleteBattle } from "../../setup/combat";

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
    <ReplayFighters battle={recording()} outcomes={{ rival: "Won", hero: "Lost" }} />,
  );
  const hero = within(view.getByRole("region", { name: "Hero status" }));
  const rival = within(view.getByRole("region", { name: "Rival status" }));
  expect(hero.getByLabelText("Hero final result: Lost")).toBeTruthy();
  expect(hero.queryByText("Won")).toBeNull();
  expect(rival.getByLabelText("Rival final result: Won")).toBeTruthy();
  expect(hero.getByText("Current turn")).toBeTruthy();
  expect(hero.getByText("Final:")).toBeTruthy();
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
  expect(view.queryByText("Current turn")).toBeNull();
});
