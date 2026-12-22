import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import {
  useCharacterDesigns,
  useCharacterModelDesign,
  useCharacterModelSources,
} from "@/hooks/characterModels";
import { CharacterDesignBrowser } from "@/layout/CharacterDesignBrowser";
import * as models from "@/libs/rendering/world3d/modelLibrary";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { nativeCharacterDesign } from "../setup/nativeCharacterDesign";

beforeEach(() => installBrowserGlobals({ scrollIntoView: true }));
afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("shares the model directory across actors until the library rows change", async () => {
  const model = {
    format: "model",
    category: "equipment",
    url: "https://example.com/boots.json",
    bytes: 42,
    sha256: "a".repeat(64),
  } as const;
  let rows = [
    { id: "boots", characterManifest: model },
    { id: "sheet", characterManifest: { sha256: "sprite" } },
    { id: "pending", characterManifest: null },
  ];
  const fetch = vi.fn(async () => rows);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({ gameAsset: { getCharacterLibrary: { fetch } } }),
  });
  const actor = renderHook(useCharacterModelSources);
  const other = renderHook(useCharacterModelSources);
  const first = await actor.result.current();
  expect(first).toEqual({ boots: model, sheet: null, pending: null });
  expect(await other.result.current()).toBe(first);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenLastCalledWith(undefined, {
    staleTime: 300_000,
    trpc: { context: { skipBatch: true } },
  });

  rows = [{ id: "boots", characterManifest: { ...model, sha256: "b".repeat(64) } }];
  const refreshed = await actor.result.current(true);
  expect(fetch).toHaveBeenLastCalledWith(undefined, {
    staleTime: 0,
    trpc: { context: { skipBatch: true } },
  });
  expect(refreshed.boots?.sha256).toBe("b".repeat(64));
  expect(await other.result.current()).toBe(refreshed);
});

const library = () => {
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const rows = ["Boots", "Jacket", "Gloves"].map((name, index) => ({
    name,
    id: name.toLowerCase(),
    hidden: false,
    characterManifest: { format: "model", sha256: index ? "revision" : "published" },
  }));
  const directory = vi.fn(async () => [
    ...rows,
    { id: "unused-sheet", name: "Unused sheet", hidden: true, characterManifest: null },
  ]);
  Object.assign(vi.spyOn(client, "api" as never), {
    gameAsset: {
      getCharacterLibrary: {
        useQuery: (_input: unknown, { enabled }: { enabled: boolean }) =>
          useQuery({
            queryKey: ["directory"],
            queryFn: directory,
            enabled,
            staleTime: Infinity,
          }),
      },
    },
  });
  const published = vi.spyOn(models, "readCharacterModelLibrary").mockResolvedValue({
    designs: Object.fromEntries(rows.map(({ id }) => [id, nativeCharacterDesign()])),
    references: Object.fromEntries(
      rows.map(({ id }) => [id, { manifest: { sha256: "published" } }]),
    ),
  } as unknown as Awaited<ReturnType<typeof models.readCharacterModelLibrary>>);
  const design = vi
    .spyOn(models, "readCharacterModelDesign")
    .mockImplementation(async () => nativeCharacterDesign());
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={cache}>{children}</QueryClientProvider>
  );
  return { directory, published, design, wrapper };
};

it("keeps other designs selectable and retries only the missing revision", async () => {
  const { directory, published, design, wrapper } = library();
  let offline = true;
  design.mockImplementation(async (id) => {
    if (offline && id === "jacket") throw new Error("Missing file");
    const design = nativeCharacterDesign();
    design.thumbnails.male.y = 384;
    return design;
  });
  const select = vi.fn();
  const view = render(
    <CharacterDesignBrowser body="male" selected="NONE" onSelect={select} />,
    { wrapper },
  );
  expect(directory).not.toHaveBeenCalled();
  fireEvent.click(view.getByText("Choose design"));
  await view.findByRole("alert");
  expect(view.queryByText("Loading equipment designs")).toBeNull();
  expect(view.getByLabelText("Choose Boots")).toBeDefined();
  expect(view.getByLabelText("Choose Gloves")).toBeDefined();
  expect(view.queryByLabelText("Choose Jacket")).toBeNull();
  offline = false;
  fireEvent.click(view.getByText("Retry designs"));
  const jacket = await view.findByLabelText("Choose Jacket");
  expect(view.getByRole("img", { name: "Jacket, male" }).getAttribute("viewBox")).toBe(
    "128 384 128 128",
  );
  expect(view.getByRole("img", { name: "Boots, male" }).getAttribute("viewBox")).toBe(
    "128 0 128 128",
  );
  fireEvent.click(jacket);
  expect(select).toHaveBeenCalledWith("jacket");
  expect(design.mock.calls.map(([id]) => id).sort()).toEqual([
    "gloves",
    "jacket",
    "jacket",
  ]);
  expect(directory).toHaveBeenCalledTimes(1);
  expect(published).toHaveBeenCalledTimes(1);
});

it("settles a failed library load and recovers without reading an absent baseline", async () => {
  const { directory, published, design, wrapper } = library();
  published.mockRejectedValueOnce(new Error("Unavailable"));
  const { result } = renderHook(() => useCharacterDesigns(), { wrapper });
  await waitFor(() => expect(result.current.error).toBeTruthy());
  expect(result.current.isPending).toBe(false);
  expect(design).not.toHaveBeenCalled();
  await act(async () => result.current.refetch());
  await waitFor(() => expect(result.current.data).toHaveLength(3));
  expect(result.current.error).toBeNull();
  expect(design).toHaveBeenCalledTimes(2);
  expect(directory).toHaveBeenCalledTimes(1);
});

it("settles a missing thumbnail instead of waiting indefinitely", async () => {
  const { design, wrapper } = library();
  design.mockResolvedValue(undefined as never);
  const { result } = renderHook(() => useCharacterModelDesign("missing"), { wrapper });
  await waitFor(() => expect(result.current.error).toBeTruthy());
  expect(result.current.isPending).toBe(false);
});

it("reports a missing selected design and refreshes the directory when it returns", async () => {
  const { directory, published, wrapper } = library();
  directory.mockResolvedValueOnce([]);
  const { result } = renderHook(() => useCharacterDesigns({ profiles: ["boots"] }), {
    wrapper,
  });
  await waitFor(() => expect(result.current.unavailable).toBe(1));
  expect(result.current.isPending).toBe(false);
  directory.mockResolvedValueOnce([
    {
      id: "boots",
      name: "Boots",
      hidden: false,
      characterManifest: { format: "model", sha256: "published" },
    },
  ]);
  await act(async () => result.current.refetch());
  await waitFor(() => expect(result.current.unavailable).toBe(0));
  expect(result.current.data?.[0]?.id).toBe("boots");
  expect(published).toHaveBeenCalledTimes(1);
});

it("shares an immutable revision between a card and the full library", async () => {
  const { design, wrapper } = library();
  const { result } = renderHook(
    () => {
      const card = useCharacterModelDesign("jacket", {
        format: "model",
        sha256: "revision",
      } as Parameters<typeof useCharacterModelDesign>[1]);
      const wardrobe = useCharacterDesigns();
      return { card, wardrobe };
    },
    { wrapper },
  );
  await waitFor(() => expect(result.current.wardrobe.data).toHaveLength(3));
  expect(result.current.card.data).toEqual(
    result.current.wardrobe.data?.[1]?.characterConfig,
  );
  expect(design).toHaveBeenCalledTimes(2);
});

it("excludes sprite-only artwork from the wardrobe availability count", async () => {
  const { wrapper, design } = library();
  const { result } = renderHook(() => useCharacterDesigns(), { wrapper });
  await waitFor(() => expect(result.current.isPending).toBe(false));
  expect(result.current.data?.map(({ id }) => id)).toEqual([
    "boots",
    "jacket",
    "gloves",
  ]);
  expect(result.current.unavailable).toBe(0);
  expect(design).toHaveBeenCalledTimes(2);
});
