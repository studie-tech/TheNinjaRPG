import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import LoadoutSelector, {
  type LoadoutSelectorDisplayProps,
} from "@/layout/LoadoutSelector";
import * as userContext from "@/utils/UserContext";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  vi.spyOn(userContext, "useUserDataSelector").mockImplementation(((
    select: (user: { itemLoadout: string }) => unknown,
  ) => ({ data: select({ itemLoadout: "l2" }) })) as never);
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const renderDropdown = (props: { renamable?: boolean; label?: string } = {}) => {
  const rename = vi.fn();
  render(
    <LoadoutSelector
      variant="dropdown"
      {...props}
      config={{
        query: {
          data: [{ id: "l1", name: "PvE" }, { id: "l2" }],
          isFetching: false,
        },
        selectMutation: { mutate: vi.fn(), isPending: false },
        renameMutation: { mutate: rename, isPending: false },
        maxLoadoutsFn: () => 2,
        getSelectedId: (user) => user.itemLoadout,
      }}
    />,
  );
  return { rename };
};

it("renames the selected loadout from the pencil beside the dropdown", () => {
  const { rename } = renderDropdown({ renamable: true });
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: "Rename Loadout 2" }));
  });
  const input = screen.getByRole("textbox", {
    name: "Rename Loadout 2",
  }) as HTMLInputElement;
  // An unnamed loadout shows the name it goes by.
  expect(input.placeholder).toBe("Loadout 2");
  act(() => {
    fireEvent.change(input, { target: { value: "  Arena  " } });
    fireEvent.keyDown(input, { key: "Enter" });
  });
  expect(rename).toHaveBeenCalledWith({ id: "l2", name: "Arena" });
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("renames in the selection's own place, with a check where the pencil was", () => {
  const { rename } = renderDropdown({ renamable: true });
  const pencil = screen.getByRole("button", { name: "Rename Loadout 2" });
  const row = pencil.parentElement;
  act(() => fireEvent.click(pencil));
  const input = screen.getByRole("textbox", { name: "Rename Loadout 2" });
  expect(screen.queryByRole("combobox")).toBeNull();
  const check = screen.getByRole("button", { name: "Save name" });
  expect(check === pencil).toBe(true);
  expect([...(row?.children ?? [])]).toEqual([input, check]);
  act(() => {
    fireEvent.change(input, { target: { value: "Arena" } });
  });
  // Pressing leaves the field alone, so the check is still there for the click.
  expect(fireEvent.mouseDown(check)).toBe(false);
  expect(screen.getByRole("textbox") === input).toBe(true);
  act(() => fireEvent.click(check));
  expect(rename.mock.calls).toEqual([[{ id: "l2", name: "Arena" }]]);
  expect(screen.getByRole("combobox")).toBeDefined();
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Rename Loadout 2");
});

it("keeps the name when the rename is cancelled with Escape", () => {
  const { rename } = renderDropdown({ renamable: true });
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: "Rename Loadout 2" }));
  });
  const input = screen.getByRole("textbox", { name: "Rename Loadout 2" });
  act(() => {
    fireEvent.change(input, { target: { value: "Arena" } });
    fireEvent.keyDown(input, { key: "Escape" });
  });
  expect(rename).not.toHaveBeenCalled();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("offers no rename on dropdowns that do not ask for it", () => {
  renderDropdown();
  expect(screen.queryByRole("button", { name: /Rename/ })).toBeNull();
});

it("names the dropdown by its label", () => {
  renderDropdown({ label: "Jutsu loadout" });
  expect(screen.getByRole("combobox", { name: "Jutsu loadout" })).toBeTruthy();
});

it("selects and renames loadouts through the menu presentation", async () => {
  const select = vi.fn();
  const rename = vi.fn();
  render(
    <LoadoutSelector
      variant="menu"
      label="Jutsu"
      config={{
        query: { data: [{ id: "l1", name: "PvE" }, { id: "l2" }], isFetching: false },
        selectMutation: { mutate: select, isPending: false },
        renameMutation: { mutate: rename, isPending: false },
        maxLoadoutsFn: () => 2,
        getSelectedId: () => "l2",
      }}
    />,
  );
  const trigger = screen.getByRole("button", { name: "Change loadout (Jutsu 2)" });
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole("button", { name: "Rename PvE" }));
  const input = screen.getByRole("textbox", { name: "Rename PvE" });
  fireEvent.change(input, { target: { value: "Arena" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(rename).toHaveBeenCalledWith({ id: "l1", name: "Arena" });
  fireEvent.click(screen.getByRole("button", { name: "PvE" }));
  expect(select).toHaveBeenCalledWith({ id: "l1" });
  await act(async () => flushRadixFocus());
  expect(screen.queryByRole("dialog")).toBeNull();
});

/** What has the focus on the page below. */
const focused = () => {
  const active = document.activeElement;
  if (active === document.body) return "page";
  return active?.textContent === "Elsewhere" ? "elsewhere" : active?.ariaLabel;
};

/** The selector on a page that can be busy with something else as well. */
const renderOnPage = (props: LoadoutSelectorDisplayProps) => {
  let setSaving = (_isSaving: boolean) => {};
  let setBusy = (_isBusy: boolean) => {};
  const Page = () => {
    const [isPending, setIsPending] = useState(false);
    const [isBusy, setIsBusy] = useState(false);
    setSaving = setIsPending;
    setBusy = setIsBusy;
    return (
      <>
        <LoadoutSelector
          {...props}
          disabled={isBusy}
          config={{
            query: {
              data: [{ id: "l1", name: "PvE" }, { id: "l2" }],
              isFetching: false,
            },
            selectMutation: { mutate: () => setIsPending(true), isPending },
            maxLoadoutsFn: () => 2,
            getSelectedId: () => "l2",
          }}
        />
        <button type="button">Elsewhere</button>
      </>
    );
  };
  render(<Page />);
  const trigger = screen.getByRole<HTMLButtonElement>(
    props.variant === "dropdown" ? "combobox" : "button",
    { name: /loadout/i },
  );
  trigger.focus();
  return {
    trigger,
    save: (isSaving: boolean) => act(() => setSaving(isSaving)),
    occupy: (isBusy: boolean) => act(() => setBusy(isBusy)),
    /** Opens the list and chooses, as Enter does; Radix then looks for the trigger. */
    choose: async (name: string) => {
      if (props.variant === "dropdown") {
        fireEvent.keyDown(trigger, { key: "Enter" });
        fireEvent.keyDown(screen.getByRole("option", { name }), { key: "Enter" });
      } else {
        fireEvent.click(trigger);
        fireEvent.click(screen.getByRole("button", { name }));
      }
      await act(async () => flushRadixFocus());
    },
  };
};

describe.each(["dropdown", "sheet", "menu"] as const)(
  "the focus of a %s",
  (variant) => {
    it("comes back once nothing holds the choice up any more", async () => {
      const { trigger, choose, save, occupy } = renderOnPage({
        variant,
        compact: true,
      });
      await choose("PvE");
      // Browsers take the focus from a button once it is disabled, and a disabled one cannot
      // take it when the list closes.
      trigger.blur();
      expect(focused()).toBe("page");
      occupy(true);
      save(false);
      expect(focused()).toBe("page");
      occupy(false);
      expect(focused()).toBe(trigger.ariaLabel);
    });

    it("stays where the player went meanwhile", async () => {
      const { choose, save } = renderOnPage({ variant, compact: true });
      await choose("PvE");
      const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
      elsewhere.focus();
      save(false);
      expect(focused()).toBe("elsewhere");
    });

    it.each([
      ["the loadout that is selected already", "Loadout 2", undefined],
      ["one that the page selects itself", "PvE", vi.fn()],
    ])(
      "is not taken later after choosing %s",
      async (_case, name, onSelectOverride) => {
        const { trigger, choose, occupy } = renderOnPage({
          variant,
          compact: true,
          onSelectOverride,
        });
        await choose(name);
        expect(focused()).toBe(trigger.ariaLabel);
        occupy(true);
        // Browsers take the focus from a button once it is disabled.
        trigger.blur();
        occupy(false);
        expect(focused()).toBe("page");
      },
    );
  },
);

it("gives the closed dropdown its focus back after a letter chose a loadout", () => {
  const { trigger, save } = renderOnPage({ variant: "dropdown" });
  fireEvent.keyDown(trigger, { key: "p" });
  expect(trigger.disabled).toBe(true);
  // Browsers take the focus from a button once it is disabled.
  trigger.blur();
  save(false);
  expect(focused()).toBe(trigger.ariaLabel);
});
