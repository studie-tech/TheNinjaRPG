import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, render, waitFor } from "@testing-library/react";
import SectorPreview from "@/layout/SectorPreview";
import * as placement from "@/libs/rendering/scenes/sectorPreview";
import * as telemetry from "@/libs/rendering/telemetry";
import * as terrain from "@/libs/rendering/world3d/sectorPreview";
import { sectorMap } from "../setup/sectorMap";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("restores placement view after the 3D terrain preview fails to load", async () => {
  vi.spyOn(telemetry, "reportRendererFailure").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(terrain, "createWorldSectorPreview").mockRejectedValue(
    new Error("3D renderer unavailable"),
  );
  const createPlacement = vi
    .spyOn(placement, "createSectorPreview")
    .mockImplementation(async ({ mount }) => {
      const canvas = mount.appendChild(document.createElement("canvas"));
      return { dispose: () => canvas.remove(), missingAssets: 0 };
    });
  const map = sectorMap(3, 3);
  const props = {
    map,
    sector: map.sector,
    decorationAssets: new Map(),
    terrainRegistry: new Map(),
  };
  const view = render(<SectorPreview {...props} />);
  await waitFor(() => expect(view.queryByRole("status")).toBeNull());

  view.rerender(<SectorPreview {...props} threeDimensional />);
  await view.findByText("Error loading the game renderer.");
  expect(view.queryByRole("status")).toBeNull();

  view.rerender(<SectorPreview {...props} />);
  await waitFor(() => expect(view.queryByRole("status")).toBeNull());
  expect(createPlacement).toHaveBeenCalledTimes(2);
  expect(view.container.querySelector("canvas")).not.toBeNull();
  expect(view.queryByText("Error loading the game renderer.")).toBeNull();
});
