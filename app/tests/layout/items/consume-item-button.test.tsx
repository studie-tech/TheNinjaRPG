import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { ConsumeItemButton } from "@/layout/items/ConsumeItemButton";
import { NonCombatQuestTag, RollRandomBloodline } from "@/validators/combat";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { stopClocks, waitOutSecondPress } from "../../setup/secondPress";

beforeEach(() => {
  stopClocks();
  installBrowserGlobals();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const item = { name: "Amber", effects: [NonCombatQuestTag.parse({ questId: "echo" })] };
const single = {
  name: "Echo",
  revision: "a".repeat(64),
  extra: [] as { name: string; quantity: number }[],
  isolated: false,
};
const button = (name: string) => screen.getByRole("button", { name });

it("keeps ordinary consumables and card packs direct", () => {
  const direct = vi.fn();
  const ordinary = { name: "Phoenix", effects: [] };
  const page = render(
    <ConsumeItemButton item={ordinary} disabled={false} onConsume={direct} />,
  );
  fireEvent.click(button("Consume"));
  page.rerender(
    <ConsumeItemButton item={ordinary} isPack disabled={false} onConsume={direct} />,
  );
  fireEvent.click(button("Open pack"));
  expect(direct).toHaveBeenCalledTimes(2);
});

it("quotes only on intent, keeps stale prices disabled and confirms the current revision", () => {
  const refetch = vi.fn(),
    consume = vi.fn();
  let result = {
    data: single as typeof single | null,
    refetch,
    isFetching: false,
    isError: false,
  };
  const query = vi.fn(() => result);
  Object.assign(vi.spyOn(client, "api" as never), {
    quests: { specialEntry: { useQuery: query } },
  });
  const action = () => (
    <ConsumeItemButton
      item={item}
      variant="info"
      disabled={false}
      onConsume={consume}
    />
  );
  const view = render(action());
  expect(query).toHaveBeenCalledWith({ id: "echo" }, { enabled: false, retry: false });
  expect(refetch).not.toHaveBeenCalled();
  fireEvent.click(button("Check entry cost"));
  expect(refetch).toHaveBeenCalledTimes(1);
  expect(screen.getByText("1× Amber")).toBeTruthy();
  waitOutSecondPress();
  fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!);
  expect(consume).not.toHaveBeenCalled();
  fireEvent.click(button("Check entry cost"));
  expect(refetch).toHaveBeenCalledTimes(2);
  waitOutSecondPress();
  const pending = () => {
    fireEvent.click(button("Spend and start"));
    expect(consume).not.toHaveBeenCalled();
  };
  result = { ...result, isFetching: true };
  view.rerender(action());
  expect(screen.getByRole("status").textContent).toContain("Checking");
  pending();
  result = { ...result, isFetching: false, isError: true };
  view.rerender(action());
  expect(screen.getByRole("alert").textContent).toContain("Could not check");
  pending();
  fireEvent.click(button("Check again"));
  expect(refetch).toHaveBeenCalledTimes(3);
  result = { ...result, isError: false, data: null };
  view.rerender(action());
  expect(screen.getByRole("alert").textContent).toContain("unavailable");
  pending();
  const revision = "b".repeat(64);
  result = {
    ...result,
    data: {
      ...single,
      revision,
      extra: [{ name: "Ticket", quantity: 2 }],
      isolated: true,
    },
  };
  view.rerender(action());
  expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual([
    "1× Amber",
    "2× Ticket",
  ]);
  expect(screen.getByText(/as soon as you start/)).toBeTruthy();
  expect(screen.getByText(/won’t return/)).toBeTruthy();
  expect(screen.getByText(/Outside activities/)).toBeTruthy();
  fireEvent.click(button("Spend and start"));
  expect(consume).toHaveBeenCalledTimes(1);
  expect(consume).toHaveBeenCalledWith(revision);
});

it("requires a fresh confirmation for each guaranteed roll and respects pending item use", () => {
  const consume = vi.fn();
  const roll = RollRandomBloodline.parse({ rank: "S", power: 100 });
  const action = (disabled = false) => (
    <ConsumeItemButton
      item={{ name: "Seal", effects: [roll] }}
      disabled={disabled}
      onConsume={consume}
    />
  );
  const page = render(action());
  fireEvent.click(button("Consume"));
  expect(consume).not.toHaveBeenCalled();
  expect(screen.getByText(/guaranteed random S-rank bloodline/i)).toBeTruthy();
  expect(screen.getByText(/replaces your current bloodline/i)).toBeTruthy();
  expect(screen.queryByText(/even if/i)).toBeNull();
  waitOutSecondPress();
  fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!);
  expect(consume).not.toHaveBeenCalled();
  fireEvent.click(button("Consume"));
  waitOutSecondPress();
  page.rerender(action(true));
  fireEvent.click(button("Use and roll"));
  expect(consume).not.toHaveBeenCalled();
  page.rerender(action());
  const accept = button("Use and roll");
  fireEvent.click(accept);
  fireEvent.click(accept);
  expect(consume).toHaveBeenCalledTimes(1);
  fireEvent.click(button("Consume"));
  expect(consume).toHaveBeenCalledTimes(1);
  waitOutSecondPress();
  fireEvent.click(button("Use and roll"));
  expect(consume).toHaveBeenCalledTimes(2);
});

it("warns about spending a roll item on a miss", () => {
  const consume = vi.fn();
  const roll = RollRandomBloodline.parse({ rank: "A", power: 1 });
  render(
    <ConsumeItemButton
      item={{ name: "Ash", effects: [roll] }}
      disabled={false}
      variant="info"
      onConsume={consume}
    />,
  );
  fireEvent.click(button("Consume"));
  expect(screen.getByText(/1% chance of a random A-rank bloodline/i)).toBeTruthy();
  expect(screen.getByText(/even if the roll fails/i)).toBeTruthy();
  expect(consume).not.toHaveBeenCalled();
});

it("explains the last successful roll inside a combined quest confirmation", () => {
  const consume = vi.fn();
  const rolls = [
    RollRandomBloodline.parse({ rank: "A", power: 100 }),
    RollRandomBloodline.parse({ rank: "B", power: 75 }),
  ];
  const query = vi.fn(() => ({
    data: single,
    refetch: vi.fn(),
    isFetching: false,
    isError: false,
  }));
  Object.assign(vi.spyOn(client, "api" as never), {
    quests: { specialEntry: { useQuery: query } },
  });
  render(
    <ConsumeItemButton
      item={{ ...item, effects: [...item.effects, ...rolls] }}
      disabled={false}
      onConsume={consume}
    />,
  );
  fireEvent.click(button("Check entry cost"));
  expect(
    screen.getByText(
      /guaranteed random A-rank bloodline. 75% chance of a random B-rank/i,
    ),
  ).toBeTruthy();
  expect(screen.getByText(/last successful roll/i)).toBeTruthy();
  expect(consume).not.toHaveBeenCalled();
  fireEvent.click(button("Spend and start"));
  expect(consume).not.toHaveBeenCalled();
  waitOutSecondPress();
  fireEvent.click(button("Spend and start"));
  expect(consume).toHaveBeenCalledWith(single.revision);
});
