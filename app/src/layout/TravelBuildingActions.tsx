"use client";

import { DoorOpen, Footprints, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { VillageStructure } from "@/drizzle/schema";

/** Building entry stays in the map HUD so player and battle markers remain clickable. */
export const TravelBuildingActions = ({
  structure,
  services,
  boundary,
  onGoTo,
  onEnter,
  openingServiceId,
  onClose,
}: {
  structure: VillageStructure;
  /** Colocated destinations share one entrance control. */
  services: VillageStructure[];
  boundary: HTMLElement | null;
  onGoTo: () => void;
  onEnter: (service: VillageStructure) => void;
  openingServiceId?: string | null;
  onClose: () => void;
}) => {
  const [servicesOpen, setServicesOpen] = useState(false);
  useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      // Open overlays own Escape; otherwise dismiss this selection before the expanded map.
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !servicesOpen &&
        !document.querySelector(
          '[data-state="open"]:is([role="dialog"], [role="menu"], [role="listbox"])',
        )
      ) {
        event.preventDefault();
        if (!openingServiceId) onClose();
      }
    };
    document.addEventListener("keydown", onEscape, true);
    return () => document.removeEventListener("keydown", onEscape, true);
  }, [onClose, servicesOpen, openingServiceId]);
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
      size="sm"
      aria-label={label}
      title={label}
      disabled={!!openingServiceId}
      loading={!!openingServiceId}
      onClick={
        services.length > 1 ? undefined : service ? () => onEnter(service) : onGoTo
      }
      className="h-auto min-h-[44px] w-full break-words whitespace-normal [&>svg]:shrink-0"
    >
      {!openingServiceId &&
        (service ? <DoorOpen aria-hidden /> : <Footprints aria-hidden />)}
      {label}
    </Button>
  );
  return (
    <fieldset
      aria-label={`${structure.name} actions`}
      className="pointer-events-auto flex w-full min-w-0 items-center gap-1 rounded-lg bg-black/80 p-2 text-white shadow-lg"
    >
      {services.length > 1 ? (
        <Popover open={servicesOpen} onOpenChange={setServicesOpen}>
          <PopoverTrigger asChild>{action}</PopoverTrigger>
          <PopoverContent
            align="end"
            collisionBoundary={boundary}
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
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-[44px] shrink-0"
        aria-label={`Dismiss ${structure.name} actions`}
        disabled={!!openingServiceId}
        onClick={onClose}
      >
        <X className="size-4" aria-hidden />
      </Button>
    </fieldset>
  );
};
