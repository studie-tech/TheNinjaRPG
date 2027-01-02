import { type Camera, Group } from "three";
import type { prepareWorldArenaTerrain } from "@/libs/rendering/world3d/arenaTerrain";
import type { createWorldScene } from "@/libs/rendering/world3d/scene";
import { createWorldScenery, sceneryRange } from "@/libs/rendering/world3d/scenery";
import type { SectorDressing } from "@/libs/rendering/world3d/sectorDressing";

/** Keep collision objects at their authored detail even when the same
 * geometry elsewhere falls below the ground-cover cutoff. */
export const createArenaScenery = async (
  plan: Pick<ReturnType<typeof prepareWorldArenaTerrain>, "grid" | "scenery">,
  signal: AbortSignal,
  dressing?: SectorDressing,
) => {
  signal.throwIfAborted();
  const plants = plan.scenery.filter((item) => !item.id.startsWith("block:"));
  const solids = plan.scenery.filter((item) => item.id.startsWith("block:"));
  const [ambient, cover] = await Promise.allSettled([
    createWorldScenery(plants, plan.grid, signal, undefined, dressing),
    solids.length ? createWorldScenery(solids, plan.grid, signal) : undefined,
  ]);
  const container = new Group();
  const dispose = () => {
    container.removeFromParent();
    if (ambient.status === "fulfilled") ambient.value.dispose();
    if (cover.status === "fulfilled") cover.value?.dispose();
  };
  try {
    signal.throwIfAborted();
    if (ambient.status === "rejected") throw ambient.reason;
    if (cover.status === "rejected") throw cover.reason;
    container.add(ambient.value.container);
    if (cover.value) container.add(cover.value.container);
    return {
      container,
      dispose,
      missingAssets: ambient.value.missingAssets + (cover.value?.missingAssets ?? 0),
      updateCulling(
        camera: Camera,
        shadow: Camera,
        range: number,
        pixelHeight: number,
      ) {
        ambient.value.updateCulling(camera, shadow, range, pixelHeight);
        cover.value?.updateCulling(camera, shadow);
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

/** Re-evaluate the live detail setting and the fitted shadow camera before either GPU pass. */
export const bindArenaScenery = (
  game: Pick<
    ReturnType<typeof createWorldScene>,
    "setBeforeRender" | "canvas" | "detail"
  >,
  field: Pick<Awaited<ReturnType<typeof createArenaScenery>>, "updateCulling">,
) => {
  game.setBeforeRender((camera, shadow) => {
    field.updateCulling(
      camera,
      shadow,
      sceneryRange(game.detail.scenery),
      game.canvas.height,
    );
  });
};
