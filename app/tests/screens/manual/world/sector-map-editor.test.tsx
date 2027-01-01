import { afterEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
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

it("retires personal claims only for the published sector and retains them on a draft save", async () => {
  setupEditor();
  const cache = new QueryClient();
  const claims = (sector: number) => [
    getQueryKey(testApi.gathering.sources, { sector }, "query"),
    getQueryKey(testApi.hunting.getTrails, { sector }, "query"),
  ];
  for (const key of [...claims(1), ...claims(2)]) cache.setQueryData(key, "old map");
  Object.assign(client.api, { useUtils: testApi.useUtils });
  Object.assign(client.api.worldMap, { saveSectorMap: testApi.worldMap.saveSectorMap });
  let version = 1;
  const trpc = fakeTrpcClient((path) => {
    if (path !== "worldMap.saveSectorMap") throw Error(path);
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
  await view.findByText("Draft v2");
  for (const key of claims(1)) expect(cache.getQueryData(key)).toBe("old map");
  fireEvent.click(view.getByText("Publish"));
  const dialog = await view.findByRole("dialog");
  fireEvent.click(within(dialog).getByText("Publish"));
  await waitFor(() =>
    expect(cache.getMutationCache().getAll()[1]?.state.status).toBe("success"),
  );
  for (const key of claims(1)) expect(cache.getQueryData(key)).toBeUndefined();
  for (const key of claims(2)) expect(cache.getQueryData(key)).toBe("old map");
  cache.clear();
});
