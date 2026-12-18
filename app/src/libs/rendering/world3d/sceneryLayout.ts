import alea from "alea";
import type { Grid } from "honeycomb-grid";
import { Matrix4, Quaternion, Vector3 } from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import type { WorldSpriteDescription } from "@/libs/rendering/sectorSprites";
import type { ModelMediaReference } from "@/libs/rendering/world3d/modelMedia";
import {
  dressSector,
  type SectorDressing,
} from "@/libs/rendering/world3d/sectorDressing";
import {
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { worldAssetSource } from "@/libs/rendering/worldAssetSources";
import { transformImageUrl } from "@/utils/image";

/** Resolve exact authored artwork identities and preserve their clearances, offsets and apparent size in physical space. */
export const worldSceneryLayout = (
  descriptions: readonly WorldSpriteDescription[],
  grid: Grid<TerrainHex>,
  catalog: WorldSceneryCatalog,
  dressing?: SectorDressing,
) => {
  const sources = new Map(
    catalog.sources.map((entry) => [
      sourceKey(entry.image, entry.frame),
      entry.profile,
    ]),
  );
  const groups = new Map<
    string,
    {
      definition: WorldSceneryCatalog["models"][string];
      matrices: Matrix4[];
      locationId?: string;
    }
  >();
  let missingAssets = 0;
  for (const description of descriptions) {
    const locationId =
      description.kind === "questStructure" &&
      description.locationId &&
      description.id === `location:${description.locationId}`
        ? description.locationId
        : undefined;
    if (
      !locationId &&
      !["decoration", "garden", "street-light"].includes(description.kind)
    )
      continue;
    const contact = description.groundPoint ?? {
      x: description.x,
      y: description.groundY,
    };
    const tile = grid.pointToHex(contact, { allowOutside: false });
    if (!tile) continue;
    const profile = sources.get(sourceKey(description.image, description.frame));
    const definition = profile && catalog.models[profile];
    const scale =
      definition &&
      (description.size * 2 * WORLD_HEX_RADIUS) / tile.width / definition.displayHeight;
    if (!profile || !definition || !scale || !Number.isFinite(scale) || scale < 0) {
      missingAssets++;
      continue;
    }
    if (!locationId && profile.startsWith("ice.floe-") && !tile.spec?.isWater) continue;
    // Ground litter shares a projected sprite size with clumps of grass, but lies flat.
    const litter =
      !locationId &&
      /^ground-detail\.(moss|leaves|roots|twigs|snow-needles|dry-twigs)-/.test(profile);
    const tree = !locationId && isWorldTree(profile);
    const size = litter
      ? scale * 0.45
      : tree
        ? Math.min(1.55, Math.max(0.91, scale * 1.25))
        : scale;
    const point = worldGroundPoint(contact, tile.width);
    const yaw =
      litter || (!locationId && definition.randomRotation && !description.rotation)
        ? alea(description.id)() * Math.PI * 2
        : (description.rotation ?? 0);
    const matrix = new Matrix4().compose(
      new Vector3(point.x, worldGroundHeight(tile) - (litter ? 0.012 : 0), point.z),
      new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw),
      new Vector3(size, size, size),
    );
    // Sparse destinations retain their own click owner, as village campuses do; spatial cells cannot mix their identities.
    const key = locationId ? JSON.stringify([profile, locationId]) : profile;
    let group = groups.get(key);
    if (!group) {
      group = { definition, matrices: [], locationId };
      groups.set(key, group);
    }
    group.matrices.push(matrix);
  }
  if (dressing) dressSector(grid, dressing, groups, catalog);
  return { groups, missingAssets };
};

export const isWorldTree = (profile: string) =>
  /^(?:tree\.|woodland\.(?:oak|cedar))/.test(profile);

const sourceKey = (image: string, frame?: WorldSpriteDescription["frame"]) =>
  JSON.stringify([
    transformImageUrl(worldAssetSource(image)?.image ?? image).split(/[?#]/)[0],
    frame ? [frame.x, frame.y, frame.width, frame.height] : null,
  ]);

export type WorldSceneryCatalog = {
  version: number;
  sources: {
    image: string;
    frame?: WorldSpriteDescription["frame"];
    profile: string;
  }[];
  models: Record<
    string,
    {
      media: ModelMediaReference;
      /** Projected extent at the reference world camera, so low cover keeps its footprint instead of becoming tall. */
      displayHeight: number;
      randomRotation: boolean;
      /** Peak horizontal bend per metre of height about the ground pivot; rigid props omit this field. */
      wind?: number;
    }
  >;
};
