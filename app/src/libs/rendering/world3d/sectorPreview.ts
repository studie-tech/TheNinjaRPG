import { Box3 } from "three";
import type { SectorPreviewData } from "@/libs/rendering/scenes/sectorPreview";
import {
  lightOutdoorScene,
  outdoorSunlight,
} from "@/libs/rendering/world3d/outdoorLight";
import { createWorldScene } from "@/libs/rendering/world3d/scene";
import { sceneryRange } from "@/libs/rendering/world3d/scenery";
import { createWorldSector } from "@/libs/rendering/world3d/sector";

/** Inspect the same physical sector geometry and model ownership used by travel. */
export const createWorldSectorPreview = async (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  onError: (error: unknown) => void;
  data: SectorPreviewData;
}) => {
  const game = createWorldScene({ ...options, surface: "sector-preview" });
  let sector: Awaited<ReturnType<typeof createWorldSector>> | undefined;
  const dispose = () => {
    sector?.dispose();
    game.dispose();
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  try {
    sector = await createWorldSector({ ...options, compactScenery: true });
    options.signal.throwIfAborted();
    game.scene.add(sector.container);
    game.setBeforeRender((camera, shadow) => {
      const detail = game.detail.scenery;
      const density =
        Math.abs(camera.projectionMatrix.elements[5]) * game.canvas.height * 0.5;
      sector?.structures.updateDetail(
        () => density * (detail === "sparse" ? 0.67 : detail === "dense" ? 1.24 : 1),
        0,
        camera.position,
        undefined,
        false,
        camera,
      );
      sector?.scenery.updateCulling(
        camera,
        shadow,
        sceneryRange(detail),
        game.canvas.height,
      );
      sector?.walls.updateCulling(camera, shadow);
    });
    game.fit(new Box3().setFromObject(sector.container));
    const noon = outdoorSunlight();
    const updateLight = () => lightOutdoorScene(game, game.controls.target, noon);
    updateLight();
    game.setOnChange(updateLight);
    return { dispose, missingAssets: sector.missingAssets };
  } catch (error) {
    dispose();
    throw error;
  }
};
