import { useLayoutEffect, useRef } from "react";
import type { TerrainHex } from "@/libs/hexgrid";
import type { TravelSnapshot } from "@/libs/rendering/scenes/travel";
import type { SectorMapEdge } from "@/libs/sector-map/crossing";
import type { SectorPoint } from "@/libs/sector-map/world-types";

/** Keep the live tile and queued route together while a sector scene stays mounted. */
export function useSectorRoute(sector: number, target: SectorPoint | null) {
  const sectorRef = useRef(sector);
  const originRef = useRef<TerrainHex | undefined>(undefined);
  // A scene rebuilt mid-walk must resume at the animated tile until the profile catches up.
  const animatedPositionRef = useRef<SectorPoint | null>(null);
  const routeTargetRef = useRef<TravelSnapshot["routeTarget"]>(
    target ? { sector, ...target } : null,
  );
  const pendingCrossRef = useRef<SectorMapEdge | null>(null);
  const pendingWorldTargetRef = useRef<TravelSnapshot["routeTarget"]>(null);

  useLayoutEffect(() => {
    // Walking across a border advances the scene before React confirms the crossing.
    // Globe travel can reuse a loaded neighbour and needs its server-chosen landing.
    if (sectorRef.current === sector) return;
    sectorRef.current = sector;
    originRef.current = undefined;
    animatedPositionRef.current = null;
    routeTargetRef.current = null;
    pendingCrossRef.current = null;
    pendingWorldTargetRef.current = null;
  }, [sector]);

  return {
    sectorRef,
    originRef,
    animatedPositionRef,
    routeTargetRef,
    pendingCrossRef,
    pendingWorldTargetRef,
  };
}
