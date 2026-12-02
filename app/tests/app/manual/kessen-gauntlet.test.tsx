import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as saveHook from "@/hooks/kessen/useKessenGauntlet";
import * as roleHook from "@/hooks/useRequireRole";
import * as guardHook from "@/hooks/useUnsavedChangesGuard";
import * as ContentBox from "@/layout/ContentBox";
import * as CircuitMap from "@/layout/kessen/hub/CircuitMap";
import * as Link from "@/layout/Link";
import { ManualKessenGauntletScreen } from "@/screens/manual/kessen/ManualKessenGauntletScreen";
import * as upload from "@/utils/uploadthing";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { mockUserContextValue } from "../../setup/userContext";

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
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
