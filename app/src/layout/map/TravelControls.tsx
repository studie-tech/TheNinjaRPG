import { Footprints, Map as MapIcon, Navigation } from "lucide-react";
import type { PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import type { Footing } from "@/libs/sector-map/footing";

export const TravelViewButton = ({
  thirdPerson,
  toggle,
}: {
  thirdPerson: boolean;
  toggle: () => void;
}) => {
  const label = thirdPerson ? "Return to overhead map" : "Walk in third person";
  const Icon = thirdPerson ? MapIcon : Footprints;
  return (
    <Button
      data-map-hud=""
      type="button"
      size="icon"
      variant="outline"
      aria-pressed={thirdPerson}
      aria-label={label}
      title={label}
      onClick={toggle}
      className="bg-background/90 shadow-md"
    >
      <Icon className="h-5 w-5" />
    </Button>
  );
};

export const TravelStick = ({ steer }: { steer: (input: Footing) => void }) => {
  const update = (event: PointerEvent<HTMLButtonElement>) => {
    const pad = event.currentTarget;
    if (!pad.hasPointerCapture(event.pointerId)) return;
    const box = pad.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5,
      z = (event.clientY - box.top) / box.height - 0.5;
    const scale = Math.max(0.31, Math.hypot(x, z));
    const direction =
      Math.hypot(x, z) < 0.06 ? { x: 0, z: 0 } : { x: x / scale, z: z / scale };
    pad.style.setProperty("--stick-x", `${direction.x * 72}%`);
    pad.style.setProperty("--stick-y", `${direction.z * 72}%`);
    steer(direction);
  };
  return (
    <div
      data-map-hud=""
      className="pointer-events-none absolute bottom-4 left-4 z-10 flex items-end gap-3"
    >
      <button
        type="button"
        aria-label="Drag to walk"
        className="pointer-events-auto grid size-24 touch-none place-items-center rounded-full border border-white/50 bg-black/30 shadow-md select-none"
        onPointerDown={(event) => {
          if (!event.isPrimary) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          update(event);
        }}
        onPointerMove={update}
        onLostPointerCapture={(event) => {
          event.currentTarget.style.removeProperty("--stick-x");
          event.currentTarget.style.removeProperty("--stick-y");
          steer({ x: 0, z: 0 });
        }}
      >
        <span
          className="grid size-10 place-items-center rounded-full border border-white/60 bg-black/50 text-white"
          style={{ transform: "translate(var(--stick-x,0%),var(--stick-y,0%))" }}
        >
          <Navigation className="size-5 -rotate-45" />
        </span>
      </button>
      <span className="hidden rounded-md bg-black/60 px-3 py-1 text-xs text-white md:block">
        WASD to walk · Drag to look
      </span>
    </div>
  );
};
