import { Box3 } from "three";
import type { SectorPreviewData } from "@/libs/rendering/scenes/sectorPreview";
import { createWorldScene } from "@/libs/rendering/world3d/scene";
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
      sector?.scenery.updateCulling(camera, shadow);
      sector?.walls.updateCulling(camera, shadow);
    });
    game.fit(new Box3().setFromObject(sector.container));
    return { dispose, missingAssets: sector.missingAssets };
  } catch (error) {
    dispose();
    throw error;
  }
};
