import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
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
import { mockUserContextValue } from "../../../setup/userContext";

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

it("cancels a move before leaving full window or dismissing the editor dialog", async () => {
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
