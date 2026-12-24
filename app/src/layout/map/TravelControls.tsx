import { ChevronsUp, Navigation } from "lucide-react";
import { type PointerEvent, useRef } from "react";
import type { Footing } from "@/libs/sector-map/footing";

/** Capture one pointer for continuous movement and clear steering when the gesture ends. */
export const TravelStick = ({
  northRef,
  hint,
  steer,
  jump,
}: {
  northRef?: (marker: HTMLSpanElement | null) => void;
  steer: (input: Footing) => void;
  jump?: () => void;
  hint?: string;
}) => {
  const activePointer = useRef<number | null>(null);
  const update = (event: PointerEvent<HTMLButtonElement>) => {
    const pad = event.currentTarget;
    if (
      event.pointerId !== activePointer.current ||
      !pad.hasPointerCapture(event.pointerId)
    )
      return;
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
      data-sector-touch-controls={jump ? "" : undefined}
      className="pointer-events-none absolute inset-x-4 bottom-4 z-10 flex items-end gap-3"
    >
      <button
        type="button"
        data-travel-stick=""
        aria-label="Drag to walk"
        className="pointer-events-auto relative grid size-24 touch-none place-items-center rounded-full border border-white/50 bg-black/30 shadow-md select-none"
        onPointerDown={(event) => {
          // The camera or jump button may already have the primary touch.
          if (activePointer.current !== null) return;
          // The scene stops movement on focusin, so focus before steering.
          event.currentTarget.focus({ preventScroll: true });
          event.currentTarget.setPointerCapture(event.pointerId);
          activePointer.current = event.pointerId;
          update(event);
        }}
        onPointerMove={update}
        onLostPointerCapture={(event) => {
          if (event.pointerId !== activePointer.current) return;
          activePointer.current = null;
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
        {northRef && (
          <span
            ref={northRef}
            aria-hidden="true"
            className="pointer-events-none invisible absolute top-1/2 left-1/2 grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-amber-200/70 bg-black/80 text-sm font-bold text-amber-200"
            style={{
              // Orbit the stick rim while keeping the letter upright.
              transform:
                "rotate(var(--north)) translateY(-200%) rotate(calc(-1 * var(--north)))",
            }}
          >
            N
          </span>
        )}
      </button>
      <span className="hidden rounded-md bg-black/60 px-3 py-1 text-xs text-white md:block">
        {hint ??
          "WASD move · Shift sprint · Space jump ×2 · Left-drag or Q/E turn · Click to move when zoomed out"}
      </span>
      {jump && (
        <button
          type="button"
          aria-label="Jump or double jump"
          className="pointer-events-auto ml-auto hidden size-16 touch-none place-items-center rounded-full border border-white/50 bg-black/50 text-white shadow-md select-none active:bg-black/70 any-pointer-coarse:grid"
          onPointerDown={(event) => {
            // Keep the stick captured while the other thumb jumps.
            event.preventDefault();
            jump();
          }}
          onClick={(event) => {
            if (event.detail === 0) jump();
          }}
        >
          <ChevronsUp className="size-8" />
        </button>
      )}
    </div>
  );
};
