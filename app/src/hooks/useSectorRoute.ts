import { useLayoutEffect, useRef } from "react";
import type { TerrainHex } from "@/libs/hexgrid";
import type { TravelSnapshot } from "@/libs/rendering/scenes/travel";
import type { SectorMapEdge } from "@/libs/sector-map/crossing";
import type { SectorPoint } from "@/libs/sector-map/world-types";

/** Keep the live tile and queued route together while a sector scene stays mounted. */
export function useSectorRoute(
  sector: number,
  target: SectorPoint | null,
  isTraveling = false,
) {
  const sectorRef = useRef(sector);
  const originRef = useRef<TerrainHex | undefined>(undefined);
  // A scene rebuilt mid-walk must resume at the animated tile until the profile catches up.
  const animatedPositionRef = useRef<SectorPoint | null>(null);
  const routeTargetRef = useRef<TravelSnapshot["routeTarget"]>(
    target ? { sector, ...target } : null,
  );
  const crossingSectorRef = useRef<number | null>(null);
  const pendingCrossRef = useRef<SectorMapEdge | null>(null);
  const pendingWorldTargetRef = useRef<TravelSnapshot["routeTarget"]>(null);

  useLayoutEffect(() => {
    if (sectorRef.current === sector) return;
    // A profile poll can see a committed crossing while the walk to the edge
    // is still animating. Only the crossing handler can route the next leg.
    if (!isTraveling && crossingSectorRef.current === sector) return;
    crossingSectorRef.current = null;
    sectorRef.current = sector;
    originRef.current = undefined;
    animatedPositionRef.current = null;
    routeTargetRef.current = null;
    pendingCrossRef.current = null;
    pendingWorldTargetRef.current = null;
  }, [sector, isTraveling]);

  return {
    sectorRef,
    originRef,
    animatedPositionRef,
    routeTargetRef,
    crossingSectorRef,
    pendingCrossRef,
    pendingWorldTargetRef,
  };
}
