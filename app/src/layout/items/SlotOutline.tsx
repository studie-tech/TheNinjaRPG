import type React from "react";
import type { ItemSlot } from "@/drizzle/constants";
import { cn } from "@/libs/shadui";

/**
 * A faint outline of the item an empty slot takes, in the theme's text colour, so the slot
 * reads as that piece of gear missing. The accessory's is also the small mark on a worn
 * one. Decorative: the slot's button carries its name.
 */
export function SlotOutline({
  slot,
  isAccessory = false,
  className,
}: {
  slot: ItemSlot;
  /** The ITEM slot that is shown as the accessory's. */
  isAccessory?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 48 48"
      aria-hidden
      data-slot-outline={slot}
      className={cn("fill-foreground/30 h-[72%] w-[72%]", className)}
    >
      {isAccessory ? ACCESSORY : slot.startsWith("ITEM_") ? POUCH_ITEM : OUTLINES[slot]}
    </svg>
  );
}

/** Details cut out of an outline, in the panel's own colour. */
const CUT = "fill-card";

/** A flask, for the battle pouch. */
const POUCH_ITEM = (
  <>
    <path d="M18 6h12v4h-2v9l10 17c2 3.5 0 6-3.5 6h-21C10 42 8 39.5 10 36l10-17v-9h-2z" />
    <path d="M17.5 29h13l3.5 6.5H14z" className={CUT} />
  </>
);

/** A ring with a stone, for the accessory. */
const ACCESSORY = (
  <>
    <path d="M17 3h14l5 6-7.5 8.74a14 14 0 0 0-9 0L12 9z" />
    <path
      fillRule="evenodd"
      d="M24 17a14 14 0 1 0 0 28 14 14 0 0 0 0-28zm0 5.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17z"
    />
  </>
);

const SWORD = (
  <>
    <path d="M42 4 22 24l4 4L46 8V4z" />
    <path d="m16 20 14 14-3 3-14-14z" />
    <path d="m17 29 4 4-9 9-4-4z" />
  </>
);

const OUTLINES: Partial<Record<ItemSlot, React.ReactNode>> = {
  HEAD: (
    <>
      <path d="M24 7C13.5 7 7 14 7 24v11c0 2 1 3 3 3h7v-9c0-2 1-3 3-3h8c2 0 3 1 3 3v9h7c2 0 3-1 3-3V24C41 14 34.5 7 24 7z" />
      <rect x="13" y="17" width="22" height="5" rx="1.5" className={CUT} />
    </>
  ),
  CHEST: (
    <>
      <path d="M16 7 5 12l3 12 5-2v19h22V22l5 2 3-12-11-5c-1 4-4 6-8 6s-7-2-8-6z" />
      <rect x="23" y="20" width="2" height="21" className={CUT} />
    </>
  ),
  WAIST: (
    <>
      <path d="M3 19c7 3 13 4 21 4s14-1 21-4v10c-7 3-13 4-21 4s-14-1-21-4z" />
      <rect x="17" y="18" width="14" height="19" rx="3" />
      <rect x="21" y="23" width="6" height="9" rx="1.5" className={CUT} />
    </>
  ),
  LEGS: (
    <>
      <path d="M13 7h22l4 34h-10l-5-21-5 21H9z" />
      <rect x="12" y="12" width="24" height="2" className={CUT} />
    </>
  ),
  FEET: (
    <>
      <path d="M14 7h13v18l10 5c3 1.5 4.5 4 4.5 7v4H14z" />
      <rect x="14" y="35" width="27.5" height="2" className={CUT} />
    </>
  ),
  HAND_1: SWORD,
  HAND_2: SWORD,
  THROWN: (
    <g transform="rotate(45 24 24)">
      <path d="m24 1 6 17-6 8-6-8z" />
      <rect x="22.5" y="25" width="3" height="11" />
      <circle cx="24" cy="40" r="5" />
      <circle cx="24" cy="40" r="2.3" className={CUT} />
    </g>
  ),
  KEYSTONE: (
    <>
      <path d="M9 8h30l-7 32H16z" />
      <path d="m24 15 6 8-6 9-6-9z" className={CUT} />
    </>
  ),
};
