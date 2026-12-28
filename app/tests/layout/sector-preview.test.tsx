import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as modelHooks from "@/hooks/characterModels";
import SectorPreview from "@/layout/SectorPreview";
import * as telemetry from "@/libs/rendering/telemetry";
import * as terrain from "@/libs/rendering/world3d/sectorPreview";
import { sectorMap } from "../setup/sectorMap";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("retries a failed 3D terrain preview", async () => {
  vi.spyOn(modelHooks, "useCharacterModelSources").mockReturnValue(async () => ({}));
  const focusPost = vi.fn();
  vi.spyOn(telemetry, "reportRendererFailure").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  const create = vi
    .spyOn(terrain, "createWorldSectorPreview")
    .mockRejectedValueOnce(new Error("3D renderer unavailable"));
  create.mockImplementation(async ({ mount }) => {
    const canvas = mount.appendChild(document.createElement("canvas"));
    return {
      dispose: () => canvas.remove(),
      missingAssets: 0,
      update: vi.fn(),
      zoom: vi.fn(),
      home: vi.fn(),
      focusPost,
    };
  });
  const map = sectorMap(3, 3);
  const props = {
    map,
    sector: map.sector,
    decorationAssets: new Map(),
    terrainRegistry: new Map(),
  };
  const view = render(<SectorPreview {...props} />);
  await view.findByText("Error loading the game renderer.");
  expect(view.queryByRole("status")).toBeNull();

  fireEvent.click(view.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(view.queryByRole("status")).toBeNull());
  view.rerender(<SectorPreview {...props} focusPost={{ anchor: "gate" }} />);
  await waitFor(() => expect(focusPost).toHaveBeenCalledWith({ anchor: "gate" }));
  const lamp = { anchor: "gate", visit: true, pendingProp: "coldLamp" as const };
  view.rerender(<SectorPreview {...props} focusPost={lamp} />);
  await waitFor(() => expect(focusPost).toHaveBeenCalledWith(lamp));
  expect(create).toHaveBeenCalledTimes(2);
  expect(create.mock.calls[1]?.[0].data.structures?.map((s) => s.route)).toEqual([
    "/shrine",
  ]);
  expect(view.container.querySelector("canvas")).not.toBeNull();
  expect(view.queryByText("Error loading the game renderer.")).toBeNull();
});
