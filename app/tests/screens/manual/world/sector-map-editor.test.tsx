import { afterEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { dismissFullscreenStageOnEscape } from "@/hooks/useFullscreenStage";
import * as ContentBox from "@/layout/ContentBox";
import * as preview from "@/layout/SectorPreview";
import { SectorMapEditorScreen } from "@/screens/manual/world/sector-maps/SectorMapEditorScreen";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../../setup/browserGlobals";
import { deferred } from "../../../setup/deferred";
import { sectorMap } from "../../../setup/sectorMap";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../../../setup/trpc";
import { mockUserContextValue } from "../../../setup/userContext";

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

const setupEditor = () => {
  installBrowserGlobals({ resizeObserver: true });
  mockUserContextValue({ data: { role: "CODER", sector: 1 } });
  vi.spyOn(navigation, "useRouter").mockReturnValue({} as never);
  vi.spyOn(navigation, "useSearchParams").mockReturnValue(
    new URLSearchParams() as never,
  );
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => <>{children}</>);
  vi.spyOn(preview, "default").mockReturnValue(<div />);
  const empty = { useQuery: () => ({ data: [] }) };
  const mutation = { useMutation: () => ({ isPending: false }) };
  const saved = { normalizedJson: sectorMap(3, 3), version: 1 };
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    mapAsset: { getAll: empty },
    mapTerrain: { getAll: empty },
    hunting: { getAll: empty },
    travel: { getVillageInSector: { useQuery: () => ({}) } },
    worldMap: {
      listSectorMaps: { useQuery: () => ({ data: [{ id: "map", version: 1 }] }) },
      getSectorMapById: { useQuery: () => ({ data: saved }) },
      saveSectorMap: mutation,
      archiveSectorMap: mutation,
    },
  });
};

it("cancels a move before leaving full window or dismissing the editor dialog", async () => {
  setupEditor();
  const view = render(
    <Dialog defaultOpen>
      <DialogContent
        aria-describedby={undefined}
        onEscapeKeyDown={(event) =>
          dismissFullscreenStageOnEscape(event, document.body)
        }
      >
        <DialogTitle>Editor</DialogTitle>
        <SectorMapEditorScreen />
        <Dialog>
          <DialogTrigger>Open details</DialogTrigger>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>Details</DialogTitle>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>,
  );
  const pressEscape = () => fireEvent.keyDown(document.body, { key: "Escape" });
  fireEvent.click(await view.findByLabelText("Move spawn.default"));
  fireEvent.click(view.getByText("Open details"));
  pressEscape();
  expect(view.queryByText("Details")).toBeNull();
  expect(view.getByText("Cancel move")).toBeTruthy();
  pressEscape();
  expect(view.queryByText("Cancel move")).toBeNull();
  expect(view.getByLabelText("Exit full window")).toBeTruthy();
  pressEscape();
  expect(view.getByLabelText("Full window")).toBeTruthy();
  fireEvent.click(view.getByLabelText("Move spawn.default"));
  pressEscape();
  expect(view.getByLabelText("Move spawn.default")).toBeTruthy();
  pressEscape();
  expect(view.queryByText("Editor")).toBeNull();
});

it("can restore an older publication when archival is incomplete", async () => {
  setupEditor();
  const versions = ["DRAFT", "PUBLISHED", "PUBLISHED"].map((status, index) => ({
    id: String(3 - index),
    version: 3 - index,
    status,
    createdAt: new Date(),
    normalizedJson: { ...sectorMap(3, 3), name: `Map ${3 - index}` },
  }));
  const mutate = vi.fn();
  Object.assign(client.api.worldMap, {
    listSectorMaps: { useQuery: () => ({ data: versions }) },
    getSectorMapById: {
      useQuery: ({ id }: { id: string }) => ({
        data: versions.find((row) => row.id === id),
      }),
    },
    saveSectorMap: { useMutation: () => ({ isPending: false, mutate }) },
  });
  const view = render(<SectorMapEditorScreen />);
  await view.findByText("Live v2");
  expect(view.getByText("Publish").hasAttribute("disabled")).toBe(true);
  expect(view.getByText("Save draft").hasAttribute("disabled")).toBe(true);
  fireEvent.click(view.getByText("History"));
  expect(view.getAllByText("Live")).toHaveLength(1);
  fireEvent.click(view.getByRole("button", { name: /^v1 Archived/ }));
  await view.findByText("Archived v1");
  expect(view.getByText("Save draft").hasAttribute("disabled")).toBe(false);
  fireEvent.click(view.getByText("Publish"));
  const dialog = await view.findByRole("dialog");
  fireEvent.click(within(dialog).getByText("Publish"));
  expect(mutate).toHaveBeenCalledWith(
    expect.objectContaining({
      map: expect.objectContaining({ name: "Map 1" }),
      latestVersion: 3,
      publish: true,
    }),
  );
});

it.each(["confirmed", "uncertain"])(
  "retires claims for the published sector but preserves them on draft saves (%s)",
  async (outcome) => {
    setupEditor();
    const cache = new QueryClient();
    const claims = (sector: number) => [
      getQueryKey(testApi.gathering.sources, { sector }, "query"),
      getQueryKey(testApi.hunting.getTrails, { sector }, "query"),
    ];
    for (const key of [...claims(1), ...claims(2)]) cache.setQueryData(key, "old map");
    Object.assign(client.api, { useUtils: testApi.useUtils });
    Object.assign(client.api.worldMap, {
      saveSectorMap: testApi.worldMap.saveSectorMap,
    });
    const history = getQueryKey(
      testApi.worldMap.listSectorMaps,
      { sector: 1 },
      "query",
    );
    const windowKey = getQueryKey(
      testApi.worldMap.getPackedSectorWindow,
      { sector: 1 },
      "query",
    );
    cache.setQueryData(history, []);
    const ringKey = getQueryKey(
      testApi.worldMap.getPackedSectorEntries,
      { center: 1, known: [1] },
      "query",
    );
    cache.setQueryData(windowKey, "old map");
    cache.setQueryData(ringKey, "old ring");
    // A neighbouring window can still be waiting for its first map when we publish.
    const pending = deferred<string>();
    const read = vi.fn(async () => "published").mockReturnValueOnce(pending.promise);
    const active = new QueryObserver(cache, {
      queryKey: getQueryKey(
        testApi.worldMap.getPackedSectorWindow,
        { sector: 2, revalidate: true },
        "query",
      ),
      queryFn: read,
      staleTime: Infinity,
    });
    const unsubscribe = active.subscribe(() => {});
    let version = 1;
    const trpc = fakeTrpcClient((path) => {
      if (path !== "worldMap.saveSectorMap") throw Error(path);
      if (outcome === "uncertain") throw Error("Lost response");
      return { success: true, message: "Saved", version: ++version, userDelta: {} };
    });
    const view = render(
      <TrpcTestProviders client={trpc} queryClient={cache}>
        <SectorMapEditorScreen />
      </TrpcTestProviders>,
    );
    fireEvent.change(await view.findByLabelText("Map name"), {
      target: { value: "Woods" },
    });
    fireEvent.click(view.getByText("Save draft"));
    if (outcome === "confirmed") await view.findByText("Draft v2");
    else await view.findByText(/Save could not be confirmed/);
    expect(cache.getQueryState(history)?.isInvalidated).toBe(true);
    expect(cache.getQueryState(windowKey)?.isInvalidated).toBe(false);
    expect(cache.getQueryData(ringKey)).toBe("old ring");
    for (const key of claims(1)) expect(cache.getQueryData(key)).toBe("old map");
    expect(read).toHaveBeenCalledTimes(1);
    cache.setQueryData(history, []);
    fireEvent.click(view.getByText("Publish"));
    const dialog = await view.findByRole("dialog");
    fireEvent.click(within(dialog).getByText("Publish"));
    await waitFor(() => {
      for (const key of claims(1)) expect(cache.getQueryData(key)).toBeUndefined();
    });
    expect(cache.getQueryState(history)?.isInvalidated).toBe(true);
    expect(cache.getQueryState(windowKey)?.isInvalidated).toBe(true);
    expect(cache.getQueryData(ringKey)).toBeUndefined();
    for (const key of claims(2)) expect(cache.getQueryData(key)).toBe("old map");
    await waitFor(() => expect(active.getCurrentResult().data).toBe("published"));
    pending.resolve("old map");
    await pending.promise;
    expect(active.getCurrentResult().data).toBe("published");
    expect(read).toHaveBeenCalledTimes(2);
    unsubscribe();
    cache.clear();
  },
);
