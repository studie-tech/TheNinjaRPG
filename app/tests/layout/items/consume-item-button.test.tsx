import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { ConsumeItemButton } from "@/layout/items/ConsumeItemButton";
import { NonCombatQuestTag } from "@/validators/combat";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";

beforeEach(() => {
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
  fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!);
  expect(consume).not.toHaveBeenCalled();
  fireEvent.click(button("Check entry cost"));
  expect(refetch).toHaveBeenCalledTimes(2);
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
