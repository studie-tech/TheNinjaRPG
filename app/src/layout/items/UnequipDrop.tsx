"use client";

import { PackageOpen } from "lucide-react";
import { useItemDrag } from "@/hooks/useItemDrag";
import { cn } from "@/libs/shadui";

/**
 * Over the backpack while a worn item is dragged: dropping anywhere on it unequips. The bag
 * steps back evenly behind a green frame, with one label on a surface of its own.
 */
export function UnequipDrop({ onDrop }: { onDrop: () => void }) {
  const isOver = useItemDrag((drag) => drag.place === "backpack");
  return (
    <section
      aria-label="Drop here to unequip"
      data-unequip-drop
      onDragOver={(event) => {
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      }}
      onDrop={(event) => {
        event.preventDefault();
        onDrop();
      }}
      className={cn(
        "bg-card/75 border-success absolute inset-0 z-40 flex items-center justify-center rounded-[15px] border-[3px] transition-shadow motion-reduce:transition-none",
        isOver && "shadow-[inset_0_0_0_3px_hsl(var(--success)/0.45)]",
      )}
    >
      <span
        className={cn(
          "border-success text-scaled-15/20 pointer-events-none flex items-center gap-[8px] rounded-[12px] border-2 px-[16px] py-[10px] font-bold shadow-lg",
          isOver ? "bg-success text-background" : "bg-card text-foreground",
        )}
      >
        <PackageOpen className="h-[20px] w-[20px]" aria-hidden />
        Drop here to unequip
      </span>
    </section>
  );
}
