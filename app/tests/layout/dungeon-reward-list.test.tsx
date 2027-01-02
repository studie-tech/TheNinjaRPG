import { afterEach, expect, it } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";
import { DungeonRewardList, nameDungeonDrops } from "@/layout/DungeonRewardList";

afterEach(cleanup);

const configured = {
  money: 2500,
  experience: 0,
  tokens: 15,
  prestige: 0,
  drops: [
    { type: "cache" as const, id: "box", chance: 100, quantity: 2 },
    { type: "jutsu" as const, id: "bell", chance: 3, quantity: 1, onlyOnce: true },
  ],
};

it("lists currencies and every drop with its quantity, chance and limit", () => {
  const view = render(
    <DungeonRewardList
      rewards={nameDungeonDrops(configured, {
        ...configured,
        drops: [
          {
            type: "cache",
            id: "box",
            name: "Sage's Strongbox",
            quantity: 2,
            chance: 100,
            onlyOnce: false,
          },
          {
            type: "jutsu",
            id: "bell",
            name: "Bell Barrier",
            quantity: 1,
            chance: 3,
            onlyOnce: true,
          },
        ],
      })}
      headingLevel={4}
    />,
  );
  expect(
    view.getByRole("heading", { level: 4, name: "Completion rewards" }),
  ).toBeTruthy();
  expect(view.getByText("Ryo")).toBeTruthy();
  expect(view.getByText("2,500")).toBeTruthy();
  expect(view.getByText("Tokens")).toBeTruthy();
  expect(view.queryByText("Experience")).toBeNull();
  expect(view.queryByText("Prestige")).toBeNull();
  const rows = view.getAllByRole("row").slice(1);
  expect(rows.map((row) => row.textContent)).toEqual([
    "Sage's Strongbox2100%",
    "Bell BarrierOnce per player per dungeon13%",
  ]);
  expect(within(rows[0]!).queryByText("Once per player per dungeon")).toBeNull();
  expect(view.getByText(/Each drop rolls independently per member/)).toBeTruthy();
});

it("shows reward types until drop names load and ignores mismatched names", () => {
  const unnamed = nameDungeonDrops(configured);
  expect(unnamed.drops.map((drop) => drop.name)).toEqual(["Cache", "Jutsu"]);
  const stale = nameDungeonDrops(configured, {
    ...configured,
    drops: [
      {
        type: "item",
        id: "other",
        name: "Other",
        quantity: 1,
        chance: 5,
        onlyOnce: false,
      },
    ],
  });
  expect(stale.drops.map((drop) => drop.name)).toEqual(["Cache", "Jutsu"]);
  expect(stale.drops[1]).toMatchObject({ chance: 3, quantity: 1, onlyOnce: true });
});

it("says when a dungeon grants nothing", () => {
  const view = render(
    <DungeonRewardList
      rewards={{ money: 0, experience: 0, tokens: 0, prestige: 0, drops: [] }}
    />,
  );
  expect(view.getByText("No completion rewards.")).toBeTruthy();
  expect(view.queryByRole("table")).toBeNull();
});
