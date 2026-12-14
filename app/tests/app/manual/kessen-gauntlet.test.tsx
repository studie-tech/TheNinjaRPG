import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as saveHook from "@/hooks/kessen/useKessenGauntlet";
import * as roleHook from "@/hooks/useRequireRole";
import * as guardHook from "@/hooks/useUnsavedChangesGuard";
import * as ContentBox from "@/layout/ContentBox";
import * as CircuitMap from "@/layout/kessen/hub/CircuitMap";
import * as Link from "@/layout/Link";
import { starterDeck } from "@/libs/kessen/deck";

import { ManualKessenGauntletScreen } from "@/screens/manual/kessen/ManualKessenGauntletScreen";
import * as upload from "@/utils/uploadthing";
import { KESSEN_SEED_CATALOG } from "../../libs/kessen/fixtures/catalog";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { mockUserContextValue } from "../../setup/userContext";

beforeEach(() => {
  installBrowserGlobals({
    resizeObserver: true,
    scrollIntoView: true,
    animationFrame: true,
  });
  mockUserContextValue({ data: { role: "CONTENT" } });
  vi.spyOn(roleHook, "useRequireRole").mockReturnValue({ hasAccess: true } as never);
  vi.spyOn(Link, "default").mockImplementation(({ children, href }) => (
    <a href={String(href)}>{children}</a>
  ));
  vi.spyOn(ContentBox, "default").mockImplementation(({ title, children }) => (
    <section>
      <h2>{title}</h2>
      {children}
    </section>
  ));
  vi.spyOn(CircuitMap, "CircuitMap").mockImplementation(() => <div>Map</div>);
  vi.spyOn(upload, "UploadButton").mockImplementation(() => (
    <button type="button">Upload</button>
  ));
  vi.spyOn(saveHook, "useKessenGauntlet").mockReturnValue({
    isPending: false,
    mutate: vi.fn(),
  } as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("retains drafts until an explicit confirmed reload, including the same saved revision", async () => {
  const data = {
    revision: 1,
    configuration: { mapImage: "", boardImage: "", opponents: [] },
    ais: [],
  };
  const refetch = vi.fn(async () => ({ data, isError: false }));
  const confirmDiscard = vi.fn((action: () => void) => action());
  vi.spyOn(guardHook, "useUnsavedChangesGuard").mockReturnValue({
    confirmDiscard,
    dialog: <></>,
  });
  const useQuery = vi.fn(() => ({ data, isPending: false, refetch }));
  Object.assign(vi.spyOn(client, "api" as never), {
    kessenGauntlet: { get: { useQuery } },
    kessen: {
      getCatalog: {
        useQuery: () => ({ data: { cards: [], packs: [] }, isPending: false }),
      },
    },
  });
  const view = render(<ManualKessenGauntletScreen />);
  fireEvent.change(view.getByLabelText("Circuit map background"), {
    target: { value: "https:" },
  });
  expect(view.getByAltText("Circuit map preview").getAttribute("src")).toContain(
    "kessen-pCfiLTiQHD",
  );
  fireEvent.change(view.getByLabelText("Circuit map background"), {
    target: { value: "https://uploadthing.b-cdn.net/f/draft.webp" },
  });
  view.rerender(<ManualKessenGauntletScreen />);
  expect(
    (view.getByLabelText("Circuit map background") as HTMLInputElement).value,
  ).toContain("draft.webp");
  expect(useQuery).toHaveBeenLastCalledWith(
    undefined,
    expect.objectContaining({
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      staleTime: Infinity,
    }),
  );
  fireEvent.click(view.getByRole("button", { name: "Reload configuration" }));
  expect(confirmDiscard).toHaveBeenCalledTimes(1);
  await waitFor(() =>
    expect(
      (view.getByLabelText("Circuit map background") as HTMLInputElement).value,
    ).toBe(""),
  );
  expect(refetch).toHaveBeenCalledTimes(1);
});

const data = {
  revision: 1,
  configuration: {
    mapImage: "",
    boardImage: "",
    opponents: [
      {
        aiId: "gauntlet-ai",
        location: "East gate",
        tier: "GENIN" as const,
        x: 26,
        y: 22,
        ...starterDeck("AKIKAZE"),
      },
    ],
  },
  ais: [{ userId: "gauntlet-ai", username: "Challenger", avatar: null, npcTitle: "" }],
};

it("labels a chapter-wide publishing error on the selected map", () => {
  mockQueries();
  const view = render(<ManualKessenGauntletScreen />);
  fireEvent.click(view.getByRole("button", { name: "Add chapter" }));
  fireEvent.click(view.getByLabelText("Published"));
  fireEvent.click(view.getByRole("button", { name: "Save Gauntlet" }));
  expect(view.getByRole("alert").textContent).toBe(
    "Opponents: Add an opponent before publishing.",
  );
});
it("keeps chapter drafts separate when reordering and revisiting maps", () => {
  mockQueries();
  const view = render(<ManualKessenGauntletScreen />);
  fireEvent.click(view.getByRole("button", { name: "Add chapter" }));
  expect((view.getByLabelText("Published") as HTMLInputElement).checked).toBe(false);
  fireEvent.change(view.getByLabelText("Chapter name"), {
    target: { value: "Mountain" },
  });
  fireEvent.click(view.getByRole("button", { name: "Move earlier" }));
  fireEvent.change(view.getByRole("combobox", { name: "Chapter" }), {
    target: { value: "1" },
  });
  expect(view.getByRole("button", { name: /Opponent 1: Challenger/ })).toBeTruthy();
  fireEvent.change(view.getByRole("combobox", { name: "Chapter" }), {
    target: { value: "0" },
  });
  expect((view.getByLabelText("Chapter name") as HTMLInputElement).value).toBe(
    "Mountain",
  );
});
it("previews only selected chapter opponents and keeps labeled, collapsible decks before the save controls and map", () => {
  mockQueries();
  const map = vi.spyOn(CircuitMap, "CircuitMap");
  const view = render(<ManualKessenGauntletScreen />);
  const circuit = map.mock.calls.at(-1)![0].circuit;
  expect(circuit.map((npc) => npc.key)).toEqual(["gauntlet:gauntlet-ai"]);
  expect(circuit.find((npc) => npc.key === "gauntlet:gauntlet-ai")?.position).toEqual({
    x: 26,
    y: 22,
  });
  const opponent = view.getByRole("button", { name: /Opponent 1: Challenger/ });
  expect(opponent.textContent).toContain("Deck is valid.");
  expect(opponent.getAttribute("aria-expanded")).toBe("false");
  expect(view.queryByLabelText("Location")).toBeNull();
  fireEvent.click(opponent);
  expect(view.getByText("Gauntlet AI", { selector: "label" }).getAttribute("for")).toBe(
    view.getByRole("combobox", { name: "Gauntlet AI" }).id,
  );
  expect(view.getByText("Leader", { selector: "label" }).getAttribute("for")).toBe(
    view.getByRole("combobox", { name: "Leader" }).id,
  );
  fireEvent.change(view.getByLabelText("Location"), {
    target: { value: "Draft location" },
  });
  fireEvent.click(opponent);
  fireEvent.click(opponent);
  expect((view.getByLabelText("Location") as HTMLInputElement).value).toBe(
    "Draft location",
  );
  const save = view.getByRole("button", { name: "Save Gauntlet" });
  const preview = view.getByRole("heading", { name: "Map preview" });
  expect(
    save.compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Remove card 1" }));
  fireEvent.click(opponent);
  expect(opponent.textContent).toContain("Deck needs attention.");
});

it("limits map coordinates to positions the Circuit map can display", () => {
  mockQueries();
  const view = render(<ManualKessenGauntletScreen />);
  fireEvent.click(view.getByRole("button", { name: /Opponent 1: Challenger/ }));
  const x = view.getByLabelText("Map X (%)") as HTMLInputElement;
  const y = view.getByLabelText("Map Y (%)") as HTMLInputElement;
  expect([x.min, x.max]).toEqual(["9", "91"]);
  expect([y.min, y.max]).toEqual(["13", "79"]);
});

it("saves fractional map coordinates without rejecting their native step", () => {
  mockQueries();
  const mutate = vi.fn();
  vi.spyOn(saveHook, "useKessenGauntlet").mockReturnValue({
    isPending: false,
    mutate,
  } as never);
  const view = render(<ManualKessenGauntletScreen />);
  fireEvent.click(view.getByRole("button", { name: /Opponent 1: Challenger/ }));
  for (const [label, value] of [
    ["Map X (%)", "32.5"],
    ["Map Y (%)", "45.5"],
  ] as const) {
    const input = view.getByLabelText(label) as HTMLInputElement;
    fireEvent.input(input, { target: { value } });
    expect(input.validity.valid).toBe(true);
  }
  fireEvent.click(view.getByRole("button", { name: "Save Gauntlet" }));
  expect(mutate).toHaveBeenCalledWith(
    {
      revision: 1,
      configuration: {
        ...data.configuration,
        opponents: [{ ...data.configuration.opponents[0], x: 32.5, y: 45.5 }],
      },
    },
    expect.anything(),
  );
});

it.each([
  ["Map X (%)", "8", "26"],
  ["Map Y (%)", "", "22"],
  ["Copies of card 1", "1.5", "1"],
])(
  "reveals a collapsed invalid %s before allowing a save",
  async (label, value, correction) => {
    mockQueries();
    const mutate = vi.fn();
    vi.spyOn(saveHook, "useKessenGauntlet").mockReturnValue({
      isPending: false,
      mutate,
    } as never);
    const view = render(<ManualKessenGauntletScreen />);
    const opponent = view.getByRole("button", { name: /Opponent 1: Challenger/ });
    const reportValidity = vi.spyOn(HTMLInputElement.prototype, "reportValidity");
    fireEvent.click(opponent);
    fireEvent.input(view.getByLabelText(label), { target: { value } });
    fireEvent.click(opponent);
    expect(view.queryByLabelText(label)).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Save Gauntlet" }));
    expect(mutate).not.toHaveBeenCalled();
    expect(opponent.getAttribute("aria-expanded")).toBe("true");
    expect(view.getByRole("alert").textContent).toContain(`Opponent 1, ${label}`);
    expect(view.getByRole("alert").textContent).toContain(
      "Please enter a valid number.",
    );
    await waitFor(() => expect(reportValidity).toHaveBeenCalled());
    expect((view.getByLabelText(label) as HTMLInputElement).validity.valid).toBe(false);
    fireEvent.input(view.getByLabelText(label), { target: { value: correction } });
    fireEvent.change(view.getByLabelText("Location"), {
      target: { value: "Corrected draft" },
    });
    fireEvent.click(view.getByRole("button", { name: "Save Gauntlet" }));
    expect(mutate).toHaveBeenCalledTimes(1);
  },
);

it.each([false, true])(
  "locks edits and actions until reload settles (isError=%s)",
  async (isError) => {
    let settle!: (result: { isError: boolean }) => void;
    const refetch = vi.fn(
      () =>
        new Promise<{ isError: boolean }>((resolve) => {
          settle = resolve;
        }),
    );
    mockQueries(refetch);
    const view = render(<ManualKessenGauntletScreen />);
    fireEvent.click(view.getByRole("button", { name: /Opponent 1: Challenger/ }));
    fireEvent.change(view.getByLabelText("Location"), {
      target: { value: "Draft location" },
    });
    fireEvent.click(view.getByRole("button", { name: "Reload configuration" }));
    expect(
      view.getByRole("button", { name: "Reloading…" }).hasAttribute("disabled"),
    ).toBe(true);
    for (const control of view.container.querySelectorAll(
      "input, button[role='combobox']",
    )) {
      expect(control.hasAttribute("disabled")).toBe(true);
    }
    for (const name of [
      "Save Gauntlet",
      "Add opponent",
      "Add card",
      "Remove opponent 1",
      "Remove card 1",
    ]) {
      expect(view.getByRole("button", { name }).hasAttribute("disabled")).toBe(true);
    }
    await act(async () => settle({ isError }));
    expect(
      view
        .getByRole("button", { name: "Reload configuration" })
        .hasAttribute("disabled"),
    ).toBe(false);
    if (!isError)
      fireEvent.click(view.getByRole("button", { name: /Opponent 1: Challenger/ }));
    expect((view.getByLabelText("Location") as HTMLInputElement).value).toBe(
      isError ? "Draft location" : "East gate",
    );
    expect(view.getByLabelText("Location").hasAttribute("disabled")).toBe(false);
    expect(refetch).toHaveBeenCalledTimes(1);
  },
);

const mockQueries = (
  refetch: () => Promise<{ isError: boolean }> = async () => ({ isError: false }),
) => {
  vi.spyOn(guardHook, "useUnsavedChangesGuard").mockReturnValue({
    confirmDiscard: (action: () => void) => action(),
    dialog: <></>,
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    kessenGauntlet: { get: { useQuery: () => ({ data, isPending: false, refetch }) } },
    kessen: {
      getCatalog: {
        useQuery: () => ({
          data: { cards: KESSEN_SEED_CATALOG, packs: [] },
          isPending: false,
        }),
      },
    },
  });
};
