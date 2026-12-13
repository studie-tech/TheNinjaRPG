import { Box3, Matrix4, Quaternion, Vector3 } from "three";
import type { HomeType } from "@/drizzle/constants";
import { HOME_FURNITURE_ROTATION_DEGREES } from "@/drizzle/constants";
import type { HomeFurniture } from "@/libs/home";
import { getHomeFurnitureGeometry, getHomeFurnitureRotations } from "@/libs/home";
import type { HomeCamera } from "@/libs/homeProperty";
import { getHomePlacementRoom, getHomeRoom } from "@/libs/homeProperty";
import { HOME_ART_PLANS } from "@/libs/homeRoomGeometry";
import type { HomePlacement } from "@/validators/home";

/** Fixed projection keeps saved floor anchors, keyboard movement and pointer drops in one coordinate frame. */
export const HOME_WORLD_WIDTH = 20;
export const HOME_WORLD_PITCH = (55 * Math.PI) / 180;

/** Convert unscaled property percentages into metres without changing a saved room or furniture anchor. */
export const homeWorldPoint = (
  homeType: HomeType,
  x: number,
  y: number,
  height = 0,
  target = new Vector3(),
) => {
  const plan = HOME_ART_PLANS[homeType];
  return target.set(
    (x / plan.size - 0.5) * HOME_WORLD_WIDTH,
    height,
    ((y / plan.size - 0.5) * HOME_WORLD_WIDTH) /
      plan.aspectRatio /
      Math.sin(HOME_WORLD_PITCH),
  );
};

/** Pan and zoom the native camera with the same bounded state as decoration controls. */
export const homeWorldCamera = (homeType: HomeType, camera: HomeCamera) => ({
  zoom: (camera.scale * HOME_ART_PLANS[homeType].size) / 100,
  target: homeWorldPoint(
    homeType,
    (50 - camera.x) / camera.scale,
    (50 - camera.y) / camera.scale,
  ),
});

/** Preserve one physical size across facings; image framing never stretches a rotated native object. */
export const homeWorldFurnitureMatrix = (
  homeType: HomeType,
  furniture: HomeFurniture,
  placement: HomePlacement,
  bounds: HomeModelBounds,
  groundY: number,
  support: HomeSupportBounds,
) => {
  const room = getHomeRoom(homeType, getHomePlacementRoom(placement));
  if (!room) throw new Error("Furniture needs an available home room");
  const plan = HOME_ART_PLANS[homeType],
    footprint = getHomeFurnitureGeometry(furniture, placement, homeType).footprint,
    front = getHomeFurnitureGeometry(
      furniture,
      { ...placement, rotation: 0 },
      homeType,
    ).visibleBounds,
    width = ((front.width * room.width) / 100 / plan.size) * HOME_WORLD_WIDTH,
    source = new Box3(new Vector3(...bounds.min), new Vector3(...bounds.max)),
    rotation = new Quaternion().setFromAxisAngle(
      new Vector3(0, 1, 0),
      (-HOME_FURNITURE_ROTATION_DEGREES[placement.rotation] * Math.PI) / 180,
    ),
    supportWidth = support.max[0] - support.min[0],
    supportDepth = support.max[1] - support.min[1],
    factor = Math.min(
      width / (source.max.x - source.min.x),
      ...getHomeFurnitureRotations(furniture).map((rotation) => {
        const floor = getHomeFurnitureGeometry(
            furniture,
            { ...placement, rotation },
            homeType,
          ).footprint,
          worldWidth =
            ((floor.width * room.width) / 100 / plan.size) * HOME_WORLD_WIDTH,
          worldDepth =
            (((floor.height * room.height) / 100 / plan.size) * HOME_WORLD_WIDTH) /
            plan.aspectRatio /
            Math.sin(HOME_WORLD_PITCH);
        return Math.min(
          worldWidth / (rotation % 2 ? supportDepth : supportWidth),
          worldDepth / (rotation % 2 ? supportWidth : supportDepth),
        );
      }),
    ),
    scale = new Vector3(factor, factor, factor),
    centre = new Vector3(
      (support.min[0] + support.max[0]) / 2,
      source.min.y,
      (support.min[1] + support.max[1]) / 2,
    ),
    position = homeWorldPoint(
      homeType,
      room.x + ((footprint.x + footprint.width / 2) * room.width) / 100,
      room.y + ((footprint.y + footprint.height / 2) * room.height) / 100,
      groundY + (furniture.isFloor ? 0.002 : 0),
    );
  if (
    !Number.isFinite(factor) ||
    factor <= 0 ||
    source.max.z <= source.min.z ||
    supportWidth <= 0 ||
    supportDepth <= 0
  )
    throw new Error("Furniture needs finite nonempty native floor bounds");
  return new Matrix4()
    .compose(position, rotation, scale)
    .multiply(new Matrix4().makeTranslation(-centre.x, -source.min.y, -centre.z));
};

/** Native silhouette bounds keep accessible selection and storage-drop targets attached to the visible object. */
export const homeProjectedBounds = (homeType: HomeType, world: Box3) => {
  const plan = HOME_ART_PLANS[homeType],
    xs: number[] = [],
    ys: number[] = [];
  for (const x of [world.min.x, world.max.x])
    for (const y of [world.min.y, world.max.y])
      for (const z of [world.min.z, world.max.z]) {
        xs.push((x / HOME_WORLD_WIDTH + 0.5) * plan.size);
        ys.push(
          (((z * Math.sin(HOME_WORLD_PITCH) - y * Math.cos(HOME_WORLD_PITCH)) *
            plan.aspectRatio) /
            HOME_WORLD_WIDTH +
            0.5) *
            plan.size,
        );
      }
  const left = Math.min(...xs),
    top = Math.min(...ys);
  return {
    x: left,
    y: top,
    width: Math.max(...xs) - left,
    height: Math.max(...ys) - top,
  };
};

export type HomeModelBounds = {
  min: [number, number, number];
  max: [number, number, number];
};
/** Model-space base bounds retain the saved floor occupancy while seats and foliage may overhang. */
export type HomeSupportBounds = { min: [number, number]; max: [number, number] };
