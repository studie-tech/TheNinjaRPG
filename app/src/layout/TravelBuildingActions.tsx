"use client";

import { DoorOpen, Footprints } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { VillageStructure } from "@/drizzle/schema";
import { MapAnchored } from "@/layout/map/MapAnchored";
import type { MapAnchors } from "@/libs/mapAnchors";

/** Only this control subscribes to buildings passing into reach while walking. */
export const TravelBuildingControl = ({
  selection,
  structures,
  onGoTo,
  onClose,
  ...props
}: {
  selection: ReturnType<typeof createBuildingSelection>;
  structures: VillageStructure[];
  sector: number;
  anchors: MapAnchors;
  boundary: HTMLElement | null;
  onGoTo: (building: VillageStructure) => void;
  onEnter: (service: VillageStructure) => void;
  openingServiceId: string | null;
  onClose: () => void;
}) => {
  const { nearby, hovered, dismissed } = useSyncExternalStore(
    selection.subscribe,
    selection.get,
    selection.get,
  );
  if (dismissed) return null;
  const structure = structures.find((entry) => entry.id === (hovered ?? nearby));
  if (!structure) return null;
  const services = structures.filter(
    (service) =>
      (service.hasPage || service.id === nearby) &&
      service.route &&
      service.longitude === structure.longitude &&
      service.latitude === structure.latitude,
  );
  return (
    <TravelBuildingActions
      key={structure.id}
      structure={structure}
      services={services}
      onGoTo={() => onGoTo(structure)}
      onClose={() => {
        selection.dismiss();
        onClose();
      }}
      {...props}
    />
  );
};

/** A compact entrance control follows the building's upper-right corner through pan and zoom. */
export const TravelBuildingActions = ({
  structure,
  services,
  anchors,
  sector,
  boundary,
  onGoTo,
  onEnter,
  openingServiceId,
  onClose,
}: {
  structure: VillageStructure;
  /** Colocated destinations share one entrance control. */
  services: VillageStructure[];
  anchors: MapAnchors;
  sector: number;
  boundary: HTMLElement | null;
  onGoTo: () => void;
  onEnter: (service: VillageStructure) => void;
  openingServiceId?: string | null;
  onClose: () => void;
}) => {
  const [servicesOpen, setServicesOpen] = useState(false);
  const contentRef = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (servicesOpen) return;
    const dismiss = (event: Event) => {
      const target = event.target;
      // The map owns its taps and pans. The service menu owns its dismissal.
      if (
        target instanceof Node &&
        !boundary?.contains(target) &&
        !contentRef.current?.contains(target)
      )
        onClose();
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (contentRef.current?.parentElement?.style.display === "none") return;
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onEscape, true);
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("keydown", onEscape, true);
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [boundary, onClose, servicesOpen]);
  const service = services[0];
  const label =
    services.length > 1
      ? `Choose a service at ${structure.name}`
      : service
        ? `Enter ${service.name}`
        : `Go to ${structure.name}`;
  const action = (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label={label}
      title={label}
      disabled={!!openingServiceId}
      loading={!!openingServiceId}
      onClick={
        services.length > 1 ? undefined : service ? () => onEnter(service) : onGoTo
      }
      className="size-full rounded-full shadow-md [&_svg]:size-[55%]"
      style={{ borderWidth: "calc(var(--building-action-size) * 0.04)" }}
    >
      {!openingServiceId &&
        (service ? <DoorOpen aria-hidden /> : <Footprints aria-hidden />)}
    </Button>
  );
  return (
    <MapAnchored
      anchors={anchors}
      anchor={{ kind: "structure", sector, id: structure.id }}
      box="entrance"
      className="top-0 left-0 z-20"
    >
      <fieldset
        ref={contentRef}
        aria-label={`${structure.name} actions`}
        className="pointer-events-auto size-[var(--building-action-size)] min-w-0 pointer-coarse:size-[var(--building-touch-size)]"
      >
        {services.length > 1 ? (
          <Popover open={servicesOpen} onOpenChange={setServicesOpen}>
            <PopoverTrigger asChild>{action}</PopoverTrigger>
            <PopoverContent
              align="end"
              collisionBoundary={boundary}
              hideWhenDetached
              updatePositionStrategy="always"
              aria-label={`Services at ${structure.name}`}
              className="w-56 space-y-1 p-2"
            >
              {services.map((destination) => (
                <Button
                  key={destination.id}
                  variant="ghost"
                  aria-label={`Enter ${destination.name}`}
                  disabled={!!openingServiceId}
                  className="h-auto min-h-[44px] w-full justify-start text-left whitespace-normal"
                  onClick={() => {
                    setServicesOpen(false);
                    onEnter(destination);
                  }}
                >
                  {destination.name}
                </Button>
              ))}
            </PopoverContent>
          </Popover>
        ) : (
          action
        )}
      </fieldset>
    </MapAnchored>
  );
};

/** A tap holds the entrance across empty space between a roof and its control. */
export const createBuildingSelection = () => {
  const initial = { nearby: null, hovered: null, dismissed: false };
  let state: { nearby: string | null; hovered: string | null; dismissed: boolean } =
    initial;
  let pointer: string | null = null;
  let isPinned = false;
  const listeners = new Set<() => void>();
  const set = (next: typeof state) => {
    if (
      next.nearby === state.nearby &&
      next.hovered === state.hovered &&
      next.dismissed === state.dismissed
    )
      return;
    state = next;
    for (const listener of listeners) listener();
  };
  return {
    get: () => state,
    reset: () => {
      pointer = null;
      isPinned = false;
      set(initial);
    },
    approach: (nearby: string | null) => {
      if (nearby === state.nearby) return;
      if (nearby && isPinned) {
        isPinned = false;
        set({ nearby, hovered: null, dismissed: false });
      } else set({ ...state, nearby, dismissed: false });
    },
    pointAt: (hovered: string | null, tap = false) => {
      // The camera re-picks a stationary pointer. Only a new hover or tap reopens a dismissed door.
      if (!tap && pointer === hovered) return;
      pointer = hovered;
      if (!tap && isPinned && (!hovered || hovered === state.hovered)) return;
      isPinned = tap && !!hovered;
      set({ ...state, hovered, dismissed: false });
    },
    dismiss: () => {
      isPinned = false;
      set({ ...state, hovered: null, dismissed: !!state.nearby });
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};
