"use client";

import { DoorOpen, Footprints } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { VillageStructure } from "@/drizzle/schema";

/** A compact entrance control follows the building's upper-right corner through pan and zoom. */
export const TravelBuildingActions = ({
  structure,
  services,
  getBounds,
  boundary,
  onGoTo,
  onEnter,
  openingServiceId,
  onClose,
}: {
  structure: VillageStructure;
  /** Colocated destinations share one entrance control. */
  services: VillageStructure[];
  getBounds: () => DOMRect | null;
  boundary: HTMLElement | null;
  onGoTo: () => void;
  onEnter: (service: VillageStructure) => void;
  openingServiceId?: string | null;
  onClose: () => void;
}) => {
  const [servicesOpen, setServicesOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  // Rebind the virtual anchor when the building changes map hosts.
  const anchorRef = useMemo(
    () => ({
      current: {
        getBoundingClientRect: () => {
          const bounds = getBounds();
          const clip = boundary?.getBoundingClientRect();
          if (!bounds) return DOMRect.fromRect({ x: -10000, y: -10000 });
          // Scale the hit target too: a fixed-size button would still cover nearby map actors.
          contentRef.current?.style.setProperty(
            "--building-action-size",
            `${bounds.width * 0.18}px`,
          );
          // On touch screens use up to half the roof, keeping nearby actors tappable.
          contentRef.current?.style.setProperty(
            "--building-touch-size",
            `${Math.max(bounds.width * 0.18, Math.min(44, bounds.width / 2, bounds.height / 2))}px`,
          );
          const right = Math.min(bounds.right, clip ? clip.right - 8 : bounds.right);
          const left = Math.max(bounds.left, clip ? clip.left + 8 : bounds.left);
          const top = Math.max(
            bounds.top + bounds.height * 0.2,
            clip ? clip.top + 80 : bounds.top,
          );
          const bottom = Math.min(
            bounds.bottom,
            clip ? clip.bottom - 8 : bounds.bottom,
          );
          // Partly visible buildings keep an entrance on their visible corner; offscreen ones hide it.
          return right > left && bottom > top
            ? DOMRect.fromRect({ x: right - 1, y: top + 1, width: 1, height: 1 })
            : DOMRect.fromRect({ x: -10000, y: -10000 });
        },
      },
    }),
    [getBounds, boundary],
  );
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
    <Popover open onOpenChange={(open) => !open && onClose()}>
      <PopoverAnchor virtualRef={anchorRef} />
      <PopoverContent
        ref={contentRef}
        role="group"
        aria-label={`${structure.name} actions`}
        side="bottom"
        align="end"
        sideOffset={0}
        collisionBoundary={boundary}
        collisionPadding={{ top: 80, right: 8, bottom: 8, left: 8 }}
        hideWhenDetached
        updatePositionStrategy="always"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => {
          // Map taps own selection; a pointer-down may instead begin a pan.
          if (event.target instanceof Node && boundary?.contains(event.target))
            event.preventDefault();
        }}
        className="size-[var(--building-action-size)] rounded-none border-0 bg-transparent p-0 shadow-none pointer-coarse:size-[var(--building-touch-size)]"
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
      </PopoverContent>
    </Popover>
  );
};
