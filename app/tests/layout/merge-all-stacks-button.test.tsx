import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as inventoryCache from "@/hooks/useInventoryCacheUpdate";
import { MergeAllStacksButton } from "@/layout/MergeAllStacksButton";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { waitOutSecondPress } from "../setup/secondPress";
import { mockUserContextValue } from "../setup/userContext";

const mutate = vi.fn();

beforeEach(() => {
  installBrowserGlobals();
  mutate.mockClear();
  Object.assign(vi.spyOn(client, "api" as never), {
    item: { mergeAllStacks: { useMutation: () => ({ mutate, isPending: false }) } },
  });
  mockUserContextValue({ prepareUserUpdate: vi.fn(), updateUser: vi.fn() } as never);
  vi.spyOn(inventoryCache, "useInventoryCacheUpdate").mockImplementation(
    () => ({}) as never,
  );
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it.each([
  {
    storedAtHome: true,
    label: "Merge stacks in Storage",
    text: /in your home storage .* Carried inventory is not affected/,
  },
  {
    storedAtHome: false,
    label: "Merge stacks in Backpack",
    text: /in your carried inventory .* Home storage is not affected/,
  },
  { storedAtHome: false, label: undefined, text: /Home storage is not affected/ },
])("names the place in the confirmation: $label", ({ storedAtHome, label, text }) => {
  render(<MergeAllStacksButton storedAtHome={storedAtHome} label={label} count={2} />);
  const name = label ?? "Merge all stacks";
  const button = screen.getByRole("button", { name: `${name} (2)` });
  expect(button.textContent).toBe(`${label ?? "Merge stacks"} (2)`);
  fireEvent.click(button);
  waitOutSecondPress();
  const dialog = within(screen.getByRole("dialog", { name }));
  expect(dialog.getByText(text)).toBeDefined();
  fireEvent.click(dialog.getByRole("button", { name }));
  expect(mutate).toHaveBeenCalledWith({ storedAtHome });
});
