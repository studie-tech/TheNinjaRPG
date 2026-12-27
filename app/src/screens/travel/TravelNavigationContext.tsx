"use client";

import { createContext, useContext, useMemo, useState } from "react";
import type { UserData, Village, VillageStructure } from "@/drizzle/schema";
import { useNavigationRouter } from "@/hooks/navigation";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { usePublicPathname } from "@/utils/routing";

/** The retained sector owns movement and publishes its current, accessible services to the HUD. */
export function useTravelNavigation(
  canVisitVillage: boolean,
  user: Pick<UserData, "status" | "autoWakeUp"> | null | undefined,
) {
  const canWalk = canAttemptAwakeAction(user);
  const isHospitalized = user?.status === "HOSPITALIZED";
  const pathname = usePublicPathname();
  const router = useNavigationRouter();
  const [controls, setControls] = useState<HTMLElement | null>(null);
  const [view, setView] = useState<HTMLElement | null>(null);
  const [minimapGlobe, setMinimapGlobe] = useState<HTMLSpanElement | null>(null);
  const [returnToSector, setReturnToSector] = useState<() => void>();
  const [visiting, setVisiting] = useState<Pick<Village, "id" | "name">>();
  const [localBuildings, setBuildings] = useState<VillageStructure[]>();
  // A building can welcome allies even when the player is neutral or hostile.
  const buildings = canVisitVillage ? localBuildings : undefined;
  const [destination, setDestination] = useState<string | null>(null);
  return useMemo(
    () => ({
      controls,
      view,
      setControls,
      setView,
      minimapGlobe,
      setMinimapGlobe,
      returnToSector,
      setReturnToSector,
      visiting,
      setVisiting,
      buildings,
      setBuildings,
      destination,
      setDestination,
      canWalkTo(href: string) {
        // A hospital visit must allow manual checkout even when automatic checkout is possible.
        return canWalk && !(isHospitalized && href === "/hospital");
      },
      visit(id: string) {
        setDestination(id);
        if (pathname !== "/travel") router.push("/travel");
      },
    }),
    [
      controls,
      view,
      minimapGlobe,
      returnToSector,
      visiting,
      buildings,
      destination,
      canWalk,
      isHospitalized,
      pathname,
      router,
    ],
  );
}

export const TravelNavigationContext = createContext<ReturnType<
  typeof useTravelNavigation
> | null>(null);

/** Keep normal links, modified clicks and off-map services intact. Only the active sector can accept a walk. */
export function useBuildingLink() {
  const navigation = useContext(TravelNavigationContext);
  return (href: string, structure?: VillageStructure) => {
    if (!navigation?.canWalkTo(href)) return { href };
    // Opposing villages can link to the same route from different buildings.
    const building = navigation.buildings?.find(
      (s) => s.route === href && (!structure || s.id === structure.id),
    );
    if (!building || building.longitude < 0 || building.latitude < 0) return { href };
    return {
      href,
      onNavigate(event: { preventDefault: () => void }) {
        event.preventDefault();
        navigation.visit(building.id);
      },
    };
  };
}
