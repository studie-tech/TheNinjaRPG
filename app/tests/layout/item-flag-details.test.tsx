import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import type { ItemWithEffectsProps } from "@/layout/ItemWithEffects";
import ItemWithEffects from "@/layout/ItemWithEffects";
import * as UserContext from "@/utils/UserContext";

const names = { useQuery: () => ({ data: [] }) };

const content = (overrides: Record<string, unknown>) =>
  ({
    id: "content",
    name: "Content",
    description: "Some content.",
    effects: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  }) as unknown as ItemWithEffectsProps["item"];

beforeEach(() => {
  Object.assign(vi.spyOn(client, "api" as never), {
    bloodline: { getAllNames: names },
    sageMode: { getAllNames: names },
    skillTree: { getAllNames: names },
    item: { getAllNames: names, getEvolutions: names },
    jutsu: { getEvolutions: names },
  });
  vi.spyOn(UserContext, "useUserDataSelector").mockImplementation(
    (select) => ({ data: select({ role: "USER" } as never) }) as never,
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const rowText = (view: ReturnType<typeof render>, label: string) =>
  view.queryByText(label)?.parentElement?.textContent ?? null;

it.each([
  [100, 0, 110],
  [100, 1, 100],
  [101, 0, 101],
])(
  "shows the playable ceiling for quests capped at %i with %i reward levels",
  (maxLevel, reward_level, expected) => {
    const item = content({
      questType: "event",
      maxLevel,
      content: { reward: { reward_level } },
      rewardSummary: null,
    });
    const view = render(<ItemWithEffects item={item} hideImage />);
    expect(rowText(view, "Max Level")).toBe(`Max Level: ${expected}`);
  },
);

it("lists only the content flags that are set, each as yes", () => {
  const flags = {
    canBeHunted: "Hunting material",
    canBeGathered: "Gathering material",
    canBeTraded: "Can be Traded",
    canBeCrafted: "Can be Crafted",
    onInitialBattleField: "On battlefield",
  };
  const set = render(
    <ItemWithEffects
      item={content(Object.fromEntries(Object.keys(flags).map((key) => [key, true])))}
      hideImage
    />,
  );
  for (const label of Object.values(flags)) {
    expect(rowText(set, label)).toBe(`${label}: yes`);
  }
  cleanup();
  const unset = render(
    <ItemWithEffects
      item={content(Object.fromEntries(Object.keys(flags).map((key) => [key, false])))}
      hideImage
    />,
  );
  for (const label of Object.values(flags)) expect(rowText(unset, label)).toBeNull();
});

it("highlights each required rank except NONE", () => {
  const view = render(
    <ItemWithEffects
      item={content({
        medicalRank: "CHUNIN",
        huntingRank: "NONE",
        gatheringRank: "GENIN",
        requiredSageRank: null,
      })}
      hideImage
    />,
  );
  const medical = view.getByText("Medical Rank Requirement").closest("div");
  expect(medical?.className).toBe("my-2 rounded-lg bg-poppopover p-2");
  expect(medical?.textContent).toBe("Medical Rank Requirement: CHUNIN");
  expect(rowText(view, "Gathering Rank Requirement")).toBe(
    "Gathering Rank Requirement: GENIN",
  );
  expect(view.queryByText("Hunting Rank Requirement")).toBeNull();
  expect(view.queryByText("Sage Rank Requirement")).toBeNull();
  cleanup();
  const sage = render(
    <ItemWithEffects item={content({ requiredSageRank: "S" })} hideImage />,
  );
  expect(rowText(sage, "Sage Rank Requirement")).toBe("Sage Rank Requirement: S");
});

it("shows the hidden flag to content staff only and names targets in plain words", () => {
  const item = content({ hidden: false, target: "OTHER_USER", method: "SINGLE" });
  const player = render(<ItemWithEffects item={item} hideImage />);
  expect(player.queryByText("Hidden")).toBeNull();
  expect(rowText(player, "Target")).toBe("Target: Other player");
  expect(rowText(player, "Method")).toBe("Method: Single target");
  cleanup();
  vi.spyOn(UserContext, "useUserDataSelector").mockImplementation(
    (select) => ({ data: select({ role: "CONTENT-ADMIN" } as never) }) as never,
  );
  const staff = render(<ItemWithEffects item={item} hideImage />);
  expect(rowText(staff, "Hidden")).toBe("Hidden: no");
});

it("distinguishes an immediate combat boost from a deferred stance", () => {
  const boost = (instant: boolean) =>
    content({
      target: "SELF",
      effects: [{ type: "increasedamagegiven", power: 50, rounds: 1, instant }],
    });
  const view = render(
    <ItemWithEffects item={boost(false)} combatActionType="basic" hideImage />,
  );
  expect(rowText(view, "Starts:")).toBe("Starts: Next round");
  expect(rowText(view, "Rounds:")).toBe("Rounds: 1");
  view.rerender(
    <ItemWithEffects item={boost(true)} combatActionType="jutsu" hideImage />,
  );
  expect(rowText(view, "Starts:")).toBe("Starts: This round");
  expect(rowText(view, "Rounds:")).toBe("Rounds: 2");
});

it("shows instant timing per Jutsu effect and omits it for other content", () => {
  const effects = [
    { type: "damage", power: 10, rounds: 3, instant: true },
    { type: "heal", power: 10, rounds: 3 },
  ];
  const view = render(
    <ItemWithEffects item={content({ jutsuType: "NORMAL", effects })} hideImage />,
  );
  expect(
    view
      .getAllByText("Instant:")
      .map((label) => label.parentElement?.textContent?.replace(/\s+/g, " ")),
  ).toEqual(["Instant: Yes", "Instant: No"]);
  view.rerender(
    <ItemWithEffects item={content({ itemType: "WEAPON", effects })} hideImage />,
  );
  expect(view.queryByText("Instant:")).toBeNull();
});
