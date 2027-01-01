import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import type { ComponentProps } from "react";
import { useRef, useState } from "react";
import {
  JutsuLoadoutSharingDialog,
  type JutsuLoadoutSharingMode,
} from "@/layout/JutsuLoadoutSharing";
import { exportJutsuLoadout } from "@/libs/loadout";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { deferred } from "../setup/deferred";

type Props = Omit<
  ComponentProps<typeof JutsuLoadoutSharingDialog>,
  "mode" | "onClose" | "returnFocusRef"
>;
const ownedJutsu = (id: string, name: string) => ({
  id: `inventory-${id}`,
  jutsuId: id,
  name,
  image: `/${id}.webp`,
});
const preview = {
  token: "a".repeat(64),
  destination: {
    id: "one",
    userId: "owner",
    name: "My name",
    jutsuIds: ["old"],
    hotkeys: {},
    customAi: false,
    aiProfile: { id: "ai" },
    createdAt: new Date(0),
  },
  owned: [ownedJutsu("strike", "Swift strike")],
  activeId: "one",
  jutsuIds: ["strike"],
  entries: [
    {
      jutsuId: "strike",
      name: "Swift strike",
      accepted: true,
      reason: null,
      message: "Ready to import",
    },
  ],
};

/** Render the real dialog with controlled server outcomes for draft, replacement and focus tests. */
const setup = (overrides: Partial<Props> = {}, returnToMenu = false) => {
  const props = {
    loadouts: [{ id: "one", name: "My name", jutsuIds: ["old"] }],
    activeId: "one",
    onPreview: vi.fn(async ({ loadoutId }: { loadoutId: string }) => ({
      success: true as const,
      preview: {
        ...preview,
        activeId: loadoutId,
        destination: { ...preview.destination, id: loadoutId },
      },
    })),
    onReplace: vi.fn(async () => ({ success: true, message: "Replaced" })),
    onRefresh: vi.fn(async () => true),
    ...overrides,
  };
  function Harness(current: Partial<Props>) {
    const [mode, setMode] = useState<JutsuLoadoutSharingMode | null>(null);
    const returnFocusRef = useRef<HTMLButtonElement>(null);
    return (
      <>
        {returnToMenu && (
          <button type="button" ref={returnFocusRef}>
            Jutsu options
          </button>
        )}
        {(["export", "import", "copy"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={(event) => {
              if (!returnToMenu) returnFocusRef.current = event.currentTarget;
              setMode(value);
            }}
          >
            {{ export: "Export", import: "Import", copy: "Copy from loadout" }[value]}
          </button>
        ))}
        {mode && (
          <JutsuLoadoutSharingDialog
            {...props}
            {...current}
            mode={mode}
            onClose={() => setMode(null)}
            returnFocusRef={returnFocusRef}
          />
        )}
      </>
    );
  }
  const view = render(<Harness />);
  /** Reach the preview step without confirming a replacement. */
  const pasteAndPreview = async (destination?: string) => {
    fireEvent.click(view.getByRole("button", { name: "Import" }));
    if (destination) {
      await act(async () => {
        fireEvent.keyDown(view.getByRole("combobox"), { key: "Enter" });
        await flushRadixFocus();
      });
      await act(async () => {
        fireEvent.keyDown(view.getByRole("option", { name: destination }), {
          key: "Enter",
        });
        await flushRadixFocus();
      });
    }
    fireEvent.change(view.getByLabelText("Loadout text"), {
      target: { value: exportJutsuLoadout(["strike"]) },
    });
    fireEvent.click(view.getByRole("button", { name: "Preview" }));
    await waitFor(() => expect(view.getByText("Swift strike")).toBeDefined());
  };
  /** Simulate a cache refresh without remounting the open dialog. */
  const refresh = (current: Partial<Props>) => view.rerender(<Harness {...current} />);
  return { view, props, pasteAndPreview, refresh };
};

beforeEach(() => {
  installBrowserGlobals({ scrollIntoView: true });
});
afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

describe("jutsu loadout sharing dialogs", () => {
  it("returns focus to the persistent menu button after a sharing dialog closes", async () => {
    const { view } = setup({}, true);
    fireEvent.click(view.getByRole("button", { name: "Export" }));
    await waitFor(() =>
      expect(view.getByRole("dialog").contains(document.activeElement)).toBe(true),
    );
    fireEvent.click(view.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(
        view.getByRole("button", { name: "Jutsu options" }),
      ),
    );
  });

  it.each(["Export", "Import"])(
    "returns focus to the %s opener after cancellation",
    async (mode) => {
      const { view } = setup();
      const opener = view.getByRole("button", { name: mode });
      opener.focus();
      fireEvent.click(opener);
      await waitFor(() =>
        expect(view.getByRole("dialog").contains(document.activeElement)).toBe(true),
      );
      fireEvent.click(view.getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(opener));
    },
  );

  it("supports a single slot and cancellation after preview never replaces it", async () => {
    const { view, props, pasteAndPreview } = setup();
    await pasteAndPreview();
    expect(props.onReplace).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
    expect(props.onReplace).not.toHaveBeenCalled();
  });

  it("requires explicit replacement and closes on success", async () => {
    const { view, props, pasteAndPreview } = setup();
    await pasteAndPreview();
    fireEvent.click(view.getByRole("button", { name: "Replace loadout" }));
    await waitFor(() => expect(view.queryAllByRole("dialog").length).toBe(0));
    expect(props.onReplace).toHaveBeenCalledWith({
      loadoutId: "one",
      text: exportJutsuLoadout(["strike"]),
      previewToken: preview.token,
    });
    await waitFor(() =>
      expect(
        document.activeElement === view.getByRole("button", { name: "Import" }),
      ).toBe(true),
    );
  });

  it("pins the default import destination when the profile refreshes", async () => {
    const { view, props, pasteAndPreview, refresh } = setup({
      loadouts: [
        { id: "one", name: "PVP", jutsuIds: ["old"] },
        { id: "two", name: "Spare", jutsuIds: [] },
      ],
      onPreview: async () => ({
        success: true,
        preview: { ...preview, activeId: "two" },
      }),
    });
    await pasteAndPreview();
    expect(view.getByRole("combobox").textContent).toBe("PVP");
    expect(view.getByRole("status", { name: "Preview" }).textContent).toContain(
      "Your equipped jutsu will stay the same.",
    );
    refresh({ activeId: "two" });
    expect(view.getByRole("combobox").textContent).toBe("PVP");
    fireEvent.click(view.getByRole("button", { name: "Replace loadout" }));
    await waitFor(() => expect(view.queryAllByRole("dialog").length).toBe(0));
    expect(props.onReplace).toHaveBeenCalledWith({
      loadoutId: "one",
      text: exportJutsuLoadout(["strike"]),
      previewToken: preview.token,
    });
  });

  it("keeps selectable text when clipboard access fails", async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn(async () => {
          throw new Error("Denied");
        }),
      },
    });
    try {
      const { view } = setup();
      fireEvent.click(view.getByRole("button", { name: "Export" }));
      fireEvent.click(view.getByRole("button", { name: "Copy" }));
      await waitFor(() =>
        expect(view.getByRole("status").textContent).toContain("copy it manually"),
      );
      const area = view.getByLabelText("Loadout text") as HTMLTextAreaElement;
      expect(area.readOnly).toBe(true);
      expect(area.value).toBe(exportJutsuLoadout(["old"]));
      expect(area.selectionStart).toBe(0);
      expect(area.selectionEnd).toBe(area.value.length);
    } finally {
      if (original) Object.defineProperty(navigator, "clipboard", original);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("sends one preview for a same-tick double activation and keeps the dialog open until it settles", async () => {
    const pending = deferred<Awaited<ReturnType<Props["onPreview"]>>>();
    const onPreview = vi.fn(() => pending.promise);
    const { view } = setup({ onPreview });
    fireEvent.click(view.getByRole("button", { name: "Import" }));
    fireEvent.change(view.getByLabelText("Loadout text"), {
      target: { value: exportJutsuLoadout(["strike"]) },
    });
    const previewButton = view.getByRole("button", { name: "Preview" });
    // Both activations land before React re-renders the disabled button.
    act(() => {
      fireEvent.click(previewButton);
      fireEvent.click(previewButton);
    });
    expect(onPreview).toHaveBeenCalledTimes(1);
    expect(
      (view.getByRole("button", { name: "Please wait…" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.keyDown(view.getByRole("dialog"), { key: "Escape" });
    expect(view.getByRole("dialog")).toBeDefined();
    pending.resolve({ success: true, preview });
    await waitFor(() => expect(view.getByText("Swift strike")).toBeDefined());
    expect(
      (view.getByRole("button", { name: "Preview" }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("shows recoverable mutation errors, clears pending state and requires another preview", async () => {
    const onReplace = vi.fn(async () => ({
      success: false,
      message: "Loadout changed. Preview again.",
    }));
    const { view, pasteAndPreview } = setup({ onReplace });
    await pasteAndPreview();
    fireEvent.click(view.getByRole("button", { name: "Replace loadout" }));
    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toContain("Preview again"),
    );
    expect(
      (view.getByRole("button", { name: "Preview" }) as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(
      (view.getByRole("button", { name: "Replace loadout" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(view.getByRole("button", { name: "Preview" }));
    await waitFor(() => expect(view.queryByRole("alert")).toBeNull());
    await waitFor(() =>
      expect(
        (view.getByRole("button", { name: "Replace loadout" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
  });

  it("recovers from a failed preview and invalidates a preview after editing text", async () => {
    const onPreview = vi
      .fn<Props["onPreview"]>()
      .mockRejectedValueOnce(new Error("Connection lost"))
      .mockResolvedValue({ success: true, preview });
    const { view } = setup({ onPreview });
    fireEvent.click(view.getByRole("button", { name: "Import" }));
    fireEvent.change(view.getByLabelText("Loadout text"), {
      target: { value: "pasted" },
    });
    fireEvent.click(view.getByRole("button", { name: "Preview" }));
    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toBe("Connection lost"),
    );
    fireEvent.click(view.getByRole("button", { name: "Preview" }));
    await waitFor(() => expect(view.getByText("Swift strike")).toBeDefined());
    fireEvent.change(view.getByLabelText("Loadout text"), {
      target: { value: "changed" },
    });
    expect(view.queryByText("Swift strike")).toBeNull();
    expect(
      (view.getByRole("button", { name: "Replace loadout" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("shows an active import destination even if the profile refresh fails", async () => {
    const { view, pasteAndPreview } = setup({
      activeId: null,
      onRefresh: async () => false,
    });
    await pasteAndPreview();
    expect(view.getByRole("combobox").textContent).toBe("My name (active)");
    expect(view.getByRole("status", { name: "Preview" }).textContent).toContain(
      "These jutsu will be equipped immediately.",
    );
  });

  it("refreshes a changed active slot when importing into a third loadout", async () => {
    const { view, props, pasteAndPreview } = setup({
      loadouts: [
        { id: "one", name: "PVP", jutsuIds: ["old"] },
        { id: "two", name: "Arena", jutsuIds: [] },
        { id: "three", name: "Spare", jutsuIds: [] },
      ],
      onPreview: async () => ({
        success: true,
        preview: {
          ...preview,
          activeId: "two",
          destination: { ...preview.destination, id: "three", jutsuIds: [] },
        },
      }),
    });
    await pasteAndPreview("Spare");
    expect(props.onRefresh).toHaveBeenCalledTimes(1);
    expect(view.getByRole("combobox").textContent).toBe("Spare");
    fireEvent.click(view.getByRole("button", { name: "Replace loadout" }));
    await waitFor(() => expect(view.queryAllByRole("dialog").length).toBe(0));
  });

  it("disables replacement for an empty usable result", async () => {
    const { view } = setup({
      onPreview: async () => ({
        success: true,
        preview: { ...preview, entries: [], jutsuIds: [] },
      }),
    });
    fireEvent.click(view.getByRole("button", { name: "Import" }));
    fireEvent.change(view.getByLabelText("Loadout text"), {
      target: { value: "pasted" },
    });
    fireEvent.click(view.getByRole("button", { name: "Preview" }));
    await waitFor(() =>
      expect(
        view.getByText("No usable jutsu. The destination will stay unchanged."),
      ).toBeDefined(),
    );
    expect(
      (view.getByRole("button", { name: "Replace loadout" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});

describe("copying another loadout", () => {
  const loadouts = [
    { id: "one", name: "PVP", jutsuIds: ["old"] },
    { id: "two", name: "", jutsuIds: ["strike", "locked"] },
    { id: "three", name: "Spare", jutsuIds: [] },
  ];
  const openCopy = (overrides: Partial<Props> = {}) => {
    const { view, props, refresh } = setup({ loadouts, ...overrides });
    fireEvent.click(view.getByRole("button", { name: "Copy from loadout" }));
    // Radix focuses the options after the list opens.
    const options = async () => {
      await act(async () => {
        fireEvent.keyDown(view.getByRole("combobox", { name: "Copy from" }), {
          key: "Enter",
        });
        await flushRadixFocus();
      });
      return view.getAllByRole("option");
    };
    const choose = async () => {
      const [first] = await options();
      await act(async () => {
        fireEvent.keyDown(first!, { key: "Enter" });
        await flushRadixFocus();
      });
    };
    const copyButton = () =>
      view.getByRole("button", { name: "Replace loadout" }) as HTMLButtonElement;
    return { view, props, options, choose, copyButton, refresh };
  };

  it("focuses the copy picker and disables empty loadouts", async () => {
    const { view, options } = openCopy();
    await act(async () => flushRadixFocus());
    expect(document.activeElement).toBe(
      view.getByRole("combobox", { name: "Copy from" }),
    );
    expect(view.getByRole("dialog").textContent).toContain(
      "Replace the jutsu saved in PVP and equip the result immediately.",
    );
    expect(view.queryByLabelText("Loadout text")).toBeNull();
    expect(
      (await options()).map((option) => [
        option.textContent,
        option.getAttribute("aria-disabled"),
      ]),
    ).toEqual([
      ["Loadout 2 (2)", null],
      ["Spare (empty)", "true"],
    ]);
  });

  it("waits for fresh copy sources and offers a retry after a failed refresh", async () => {
    const { view, props, refresh, choose, copyButton } = openCopy({ isLoading: true });
    const picker = view.getByRole("combobox") as HTMLButtonElement;
    expect(picker.disabled).toBe(true);
    refresh({ isLoading: false, loadError: "Refresh failed" });
    expect(picker.disabled).toBe(true);
    expect(view.getByRole("alert").textContent).toBe("Refresh failed");
    const retry = view.getByRole("button", { name: "Refresh loadouts" });
    expect(document.activeElement).toBe(retry);
    fireEvent.click(retry);
    await waitFor(() => expect(props.onRefresh).toHaveBeenCalledTimes(1));
    expect(props.onPreview).not.toHaveBeenCalled();
    const fresh = [loadouts[0]!, { ...loadouts[1]!, jutsuIds: ["strike"] }];
    refresh({ isLoading: false, loadouts: fresh });
    await waitFor(() => expect(document.activeElement).toBe(picker));
    await choose();
    expect(props.onPreview).toHaveBeenCalledWith({
      loadoutId: "one",
      text: exportJutsuLoadout(["strike"]),
    });
    await waitFor(() => expect(copyButton().disabled).toBe(false));
    refresh({ isLoading: true, loadouts: fresh });
    expect(copyButton().disabled).toBe(true);
    refresh({ isLoading: false, loadouts: fresh });
    expect(copyButton().disabled).toBe(false);
  });

  it("refreshes a stale active slot when the only alternative is empty", async () => {
    const { view, props, refresh, choose, copyButton } = openCopy({
      loadouts: [loadouts[0]!, loadouts[2]!],
    });
    const picker = view.getByRole("combobox") as HTMLButtonElement;
    expect(picker.disabled).toBe(true);
    expect(view.getByText("No other loadout contains jutsu.")).toBeDefined();
    expect(props.onRefresh).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Refresh loadouts" }));
    await waitFor(() => expect(props.onRefresh).toHaveBeenCalledTimes(1));
    refresh({ activeId: "three" });
    await waitFor(() => expect(picker.disabled).toBe(false));
    expect(view.queryByText("Refresh loadouts")).toBeNull();
    expect(props.onPreview).not.toHaveBeenCalled();
    await choose();
    await waitFor(() => expect(copyButton().disabled).toBe(false));
    expect(props.onPreview).toHaveBeenCalledWith({
      loadoutId: "three",
      text: exportJutsuLoadout(["old"]),
    });
  });

  it("locks the picker during copy and lets the player retry a rejected replacement by keyboard", async () => {
    const pendingPreview = deferred<Awaited<ReturnType<Props["onPreview"]>>>();
    const pendingReplace = deferred<Awaited<ReturnType<Props["onReplace"]>>>();
    const { view, props, choose, copyButton } = openCopy({
      onPreview: vi.fn(() => pendingPreview.promise),
      onReplace: () => pendingReplace.promise,
    });
    const picker = view.getByRole("combobox") as HTMLButtonElement;
    await choose();
    expect(picker.disabled).toBe(true);
    pendingPreview.resolve({ success: true, preview });
    await waitFor(() => expect(copyButton().disabled).toBe(false));
    expect(picker.disabled).toBe(false);
    // The focus follows the render that enables the picker.
    await waitFor(() => expect(document.activeElement).toBe(picker));
    expect(copyButton().hasAttribute("aria-busy")).toBe(false);
    fireEvent.click(copyButton());
    expect(picker.disabled).toBe(true);
    expect(copyButton().getAttribute("aria-busy")).toBe("true");
    pendingReplace.resolve({ success: false, message: "Loadout changed." });
    await waitFor(() => expect(picker.disabled).toBe(false));
    await waitFor(() => expect(document.activeElement).toBe(picker));
    expect(view.getByRole("alert").textContent).toBe(
      "Loadout changed.Choose the loadout again.",
    );
    expect(copyButton().disabled).toBe(true);
    await choose();
    await waitFor(() => expect(copyButton().disabled).toBe(false));
    expect(props.onPreview).toHaveBeenCalledTimes(2);
    expect(view.queryByRole("alert")).toBeNull();
  });

  it("previews the chosen loadout and replaces the active one after confirmation", async () => {
    const palm = { ...preview.entries[0]!, jutsuId: "palm", name: "Steady palm" };
    const locked = {
      jutsuId: "locked",
      name: "Sealed art",
      accepted: false,
      reason: "not-owned" as const,
      message: "Not owned",
    };
    const { view, props, choose, copyButton } = openCopy({
      onPreview: vi.fn(async () => ({
        success: true as const,
        preview: {
          ...preview,
          // The saved order comes from the server; the loaded loadout lacks "palm".
          destination: { ...preview.destination, jutsuIds: ["old", "palm"] },
          jutsuIds: ["strike", "palm"],
          entries: [...preview.entries, palm, locked],
          owned: [
            ownedJutsu("old", "Old reskin"),
            ownedJutsu("palm", "Steady palm"),
            ownedJutsu("strike", "Swift strike"),
          ],
        },
      })),
    });
    expect(copyButton().disabled).toBe(true);
    await choose();
    const input = {
      loadoutId: "one",
      text: exportJutsuLoadout(["strike", "locked"]),
    };
    await waitFor(() => expect(copyButton().disabled).toBe(false));
    expect(props.onPreview).toHaveBeenCalledWith(input);
    const listed = (name: string) =>
      within(view.getByRole("region", { name }))
        .getAllByRole("listitem")
        .map((item) => item.textContent);
    expect(listed("Before")).toEqual(["RemovedOld reskin", "Steady palm"]);
    expect(listed("After")).toEqual(["AddedSwift strike", "Steady palm"]);
    expect(listed("Left out")).toEqual(["Sealed art: Not owned"]);
    expect(view.getByRole("status", { name: "Preview" }).textContent).toBe(
      "1 added, 1 removed. 1 left out.",
    );
    const [removed] = within(view.getByRole("region", { name: "Before" }))
      .getAllByRole("listitem")
      .map((item) => item.querySelector("img")?.getAttribute("src"));
    expect(removed).toContain("old.webp");
    expect(props.onReplace).not.toHaveBeenCalled();
    fireEvent.click(copyButton());
    await waitFor(() => expect(view.queryAllByRole("dialog").length).toBe(0));
    expect(props.onReplace).toHaveBeenCalledWith({
      ...input,
      previewToken: preview.token,
    });
  });

  const previewChanges: {
    change: string;
    update: Partial<Props>;
    destination: string;
    ids: string[];
  }[] = [
    {
      change: "source changed",
      update: { loadouts: [loadouts[0]!, { ...loadouts[1]!, jutsuIds: ["strike"] }] },
      destination: "one",
      ids: ["strike"],
    },
    {
      change: "source removed",
      update: { loadouts: [loadouts[0]!, { ...loadouts[2]!, jutsuIds: ["strike"] }] },
      destination: "one",
      ids: ["strike"],
    },
    {
      change: "destination changed",
      update: { activeId: "three" },
      destination: "three",
      ids: ["old"],
    },
  ];
  it.each(previewChanges)(
    "requires a fresh copy preview after a refresh ($change)",
    async ({ update, destination, ids }) => {
      const { view, props, choose, copyButton, refresh } = openCopy();
      await choose();
      await waitFor(() => expect(copyButton().disabled).toBe(false));
      refresh(update);
      expect(copyButton().disabled).toBe(true);
      expect(view.queryByRole("region", { name: "After" })).toBeNull();
      expect(view.getByRole("alert").textContent).toContain("Choose the loadout again");
      expect(props.onReplace).not.toHaveBeenCalled();
      await choose();
      await waitFor(() => expect(copyButton().disabled).toBe(false));
      const input = { loadoutId: destination, text: exportJutsuLoadout(ids) };
      expect(props.onPreview).toHaveBeenLastCalledWith(input);
      fireEvent.click(copyButton());
      await waitFor(() => expect(view.queryAllByRole("dialog").length).toBe(0));
      expect(props.onReplace).toHaveBeenCalledWith({
        ...input,
        previewToken: preview.token,
      });
    },
  );

  it("labels forgotten jutsu without blocking replacement", async () => {
    const { view, choose, copyButton } = openCopy();
    await choose();
    await waitFor(() => expect(view.getByText("Unavailable jutsu")).toBeDefined());
    expect(view.getByRole("status", { name: "Preview" }).textContent).toBe(
      "1 added, 1 removed.",
    );
    expect(copyButton().disabled).toBe(false);
  });

  it("replaces nothing when the active loadout is outside the allowance", async () => {
    const { view, props } = openCopy({ activeId: "lapsed" });
    expect(view.getByRole("alert").textContent).toContain("no longer available");
    const source = view.getByRole("combobox", { name: "Copy from" });
    expect((source as HTMLButtonElement).disabled).toBe(true);
    expect(view.getByRole("dialog").textContent).not.toContain("jutsu in PVP");
    expect(props.onPreview).not.toHaveBeenCalled();
  });

  it.each(["one", null])(
    "refreshes a stale active loadout (cached ID %j) without replacing it",
    async (activeId) => {
      const { view, props, choose, copyButton } = openCopy({
        activeId,
        onPreview: async () => ({
          success: true,
          preview: { ...preview, activeId: "two" },
        }),
      });
      await choose();
      await waitFor(() =>
        expect(view.getByRole("alert").textContent).toContain(
          "active loadout has changed",
        ),
      );
      expect(view.queryByRole("region", { name: "After" })).toBeNull();
      expect(copyButton().disabled).toBe(true);
      expect(props.onRefresh).toHaveBeenCalledTimes(1);
      expect(props.onReplace).not.toHaveBeenCalled();
    },
  );

  it("copies into the first loadout before one has been selected", async () => {
    const { props, choose, copyButton } = openCopy({ activeId: null });
    await choose();
    await waitFor(() => expect(copyButton().disabled).toBe(false));
    expect(props.onPreview).toHaveBeenCalledWith(
      expect.objectContaining({ loadoutId: "one" }),
    );
  });

  it.each([
    [["a", "b"], ["b", "a"], "Same jutsu in a new order."],
    [["a", "b"], ["a", "b"], "This loadout already has these jutsu."],
  ])("announces the change from %j to %j", async (before, jutsuIds, summary) => {
    const { view, choose } = openCopy({
      onPreview: async () => ({
        success: true,
        preview: {
          ...preview,
          destination: { ...preview.destination, jutsuIds: before },
          jutsuIds,
        },
      }),
    });
    await choose();
    await waitFor(() =>
      expect(view.getByRole("status", { name: "Preview" }).textContent).toBe(summary),
    );
  });

  it("asks for the loadout again after a failed preview", async () => {
    const onPreview = vi
      .fn<Props["onPreview"]>()
      .mockRejectedValueOnce(new Error("Connection lost"))
      .mockResolvedValue({ success: true, preview });
    const { view, choose, copyButton } = openCopy({ onPreview });
    await choose();
    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toContain("Connection lost"),
    );
    expect(copyButton().disabled).toBe(true);
    await choose();
    await waitFor(() => expect(copyButton().disabled).toBe(false));
  });
});
