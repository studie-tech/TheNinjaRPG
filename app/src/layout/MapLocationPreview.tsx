"use client";

import { useMemo } from "react";
import { api } from "@/app/_trpc/client";
import Image from "@/layout/Image";
import SectorPreview from "@/layout/SectorPreview";
import { mergeDecorationAssets } from "@/libs/sector-map/decorations";
import { unpackSectorMap } from "@/libs/sector-map/packing";
import { isValidSectorId } from "@/libs/sector-map/sector-ids";
import { withSectorShrine } from "@/libs/sector-map/structures";
import { mergeTerrainSpecs } from "@/libs/sector-map/terrains";
import type { MapLocation } from "@/validators/mapLocation";

/**
 * Preview draft artwork with the player renderer and published village/map context.
 * Dynamic targets show artwork alone because their eventual entrance is resolved per run.
 */
export const MapLocationPreview = ({
  location,
  isDynamic = false,
}: {
  location: MapLocation;
  isDynamic?: boolean;
}) => {
  const validSector = isValidSectorId(location.sector);
  const { data, isPending, error } = api.worldMap.getPackedSectorWindow.useQuery(
    { sector: validSector ? location.sector : 0, revalidate: true },
    { enabled: validSector && !isDynamic, retry: false },
  );
  const { data: publicLocations = [] } = api.quests.getPublicLocations.useQuery(
    undefined,
    { enabled: validSector && !isDynamic },
  );
  const { data: assetData } = api.mapAsset.getAll.useQuery();
  const { data: terrainData } = api.mapTerrain.getAll.useQuery();
  const assets = useMemo(() => assetData ?? [], [assetData]);
  const terrains = useMemo(() => terrainData ?? [], [terrainData]);
  const decorationAssets = useMemo(() => mergeDecorationAssets(assets), [assets]);
  const terrainRegistry = useMemo(() => mergeTerrainSpecs(terrains), [terrains]);
  const { id, sector, longitude, latitude, assetId, scale } = location;
  // Inspect text does not affect the scene; typing must preserve the WebGL preview.
  const locations = useMemo<MapLocation[]>(
    () => [
      { id, sector, longitude, latitude, assetId, scale, name: "", description: "" },
    ],
    [id, sector, longitude, latitude, assetId, scale],
  );
  const center = data?.sectors.find((entry) => entry.sector === location.sector);
  const map = useMemo(
    () => (center ? unpackSectorMap(center.map) : undefined),
    [center],
  );
  const structures = useMemo(
    () =>
      center && map
        ? withSectorShrine(center.structures, map, center.globalTileType)
        : [],
    [center, map],
  );
  const asset = assets.find((entry) => entry.id === location.assetId);
  const collisions = structures.filter(
    (structure) =>
      structure.longitude === location.longitude &&
      structure.latitude === location.latitude,
  );
  const overlappingLocations = publicLocations.filter(
    (entry) =>
      entry.sector === location.sector &&
      entry.longitude === location.longitude &&
      entry.latitude === location.latitude &&
      entry.objectiveId !== location.id,
  );
  if (isDynamic)
    return (
      <div className="rounded border p-3">
        <p className="font-semibold">Structure preview</p>
        {asset && (
          <Image
            src={asset.imageUrl}
            alt={location.name}
            width={160}
            height={160}
            className="h-40 w-40 object-contain"
          />
        )}
        <p className="text-muted-foreground text-sm">
          The structure follows the quest’s resolved target. Choose a fixed sector and
          tile for a map preview.
        </p>
      </div>
    );
  if (!validSector)
    return (
      <p className="text-muted-foreground text-sm">
        Choose a fixed sector to preview this structure.
      </p>
    );
  return (
    <div className="rounded border p-3">
      <p className="font-semibold">Structure preview</p>
      {overlappingLocations.length > 0 && (
        <p role="status" className="text-amber-700 text-sm">
          Other quest landmarks share this tile:{" "}
          {overlappingLocations.map((entry) => entry.name).join(", ")}. Only one
          structure will be drawn.
        </p>
      )}
      {collisions.length > 0 && (
        <p role="status" className="text-amber-700 text-sm">
          This tile also contains{" "}
          {collisions.map((structure) => structure.name).join(", ")}. Check that both
          locations remain readable.
        </p>
      )}
      {center && map ? (
        <SectorPreview
          map={map}
          sector={location.sector}
          decorationAssets={decorationAssets}
          terrainRegistry={terrainRegistry}
          structures={structures}
          villageType={center.villageType}
          locations={locations}
          mapAssets={assets}
        />
      ) : (
        <p className="text-muted-foreground text-sm">
          {error?.message ??
            (isPending
              ? "Loading sector preview…"
              : "This sector has no published map.")}
        </p>
      )}
    </div>
  );
};
