"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { MapLocation } from "@/validators/mapLocation";

/**
 * Keep arrival actions accessible while another destination is selected.
 * Public visitors can Inspect; only an available personal objective offers quest continuation.
 */
export const MapLocationActions = ({
  arrived,
  hovered,
  onInspect,
  onQuest,
  onGoTo,
}: {
  arrived: MapLocation[];
  hovered?: MapLocation;
  onInspect: (location: MapLocation, trigger: HTMLButtonElement) => void;
  onQuest: (questId: string) => void;
  onGoTo: (location: MapLocation) => void;
}) => {
  const arrivedIds = new Set(arrived.map((location) => location.id));
  const locations = [
    // Inspect opens every description on this tile. Shared sites need just one
    // entry for visitors, but each active assignment keeps its own action.
    ...arrived.filter(
      (site, index) =>
        site.active ||
        !arrived.some(
          (other, i) =>
            (other.active || i < index) &&
            other.assetId === site.assetId &&
            other.name === site.name,
        ),
    ),
    ...(hovered && !arrivedIds.has(hovered.id) ? [hovered] : []),
  ];
  if (!locations.length) return null;
  return (
    <div
      className="pointer-events-auto max-h-64 w-full space-y-2 overflow-y-auto rounded-lg bg-black/80 p-3 text-white shadow-lg"
      data-testid="map-location-card"
    >
      {locations.map((location) => (
        <div key={location.id}>
          <p className="truncate font-semibold" title={location.name}>
            {location.name}
          </p>
          {arrivedIds.has(location.id) ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                size="sm"
                className="min-h-10"
                onClick={(event) => onInspect(location, event.currentTarget)}
              >
                Inspect
              </Button>
              {location.active && location.npcPlacementId && (
                <p className="w-full text-sm">Speak with the NPC here to continue.</p>
              )}
              {location.active && location.questId && !location.npcPlacementId && (
                <Button
                  size="sm"
                  className="min-h-10"
                  variant="secondary"
                  onClick={() => onQuest(location.questId as string)}
                >
                  Quest
                </Button>
              )}
            </div>
          ) : (
            <Button
              size="sm"
              className="mt-2 h-auto min-h-10 w-full whitespace-normal break-words"
              onClick={() => onGoTo(location)}
            >
              Go to {location.name}
            </Button>
          )}
        </div>
      ))}
    </div>
  );
};

/** Keep the destination selected on touch release and across the gap to its “Go to” button. */
export const useMapLocationSelection = (
  sector: number,
  locations: MapLocation[],
  arrived: MapLocation[],
) => {
  const [selection, setSelection] = useState<{ id: string; pinned: boolean } | null>(
    null,
  );
  const location = locations.find(
    (entry) => entry.id === selection?.id && entry.sector === sector,
  );
  useEffect(() => setSelection(null), [sector]);
  useEffect(() => {
    if (
      selection?.pinned &&
      (!location || arrived.some((entry) => entry.id === selection.id))
    )
      setSelection(null);
  }, [selection, location, arrived]);
  return {
    location,
    pinLocation: (id: string | null) => setSelection(id ? { id, pinned: true } : null),
    onHover: (id: string | null, pointerType: string | null) => {
      if (pointerType === "touch") return;
      setSelection((current) => {
        if (current?.pinned || current?.id === id) return current;
        return id ? { id, pinned: false } : null;
      });
    },
  };
};
