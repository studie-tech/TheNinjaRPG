"use client";

import { type LucideIcon, X } from "lucide-react";
import { type ReactNode, useCallback } from "react";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

/** Secondary controls float over the scene without changing the camera's viewport. */
export function ScenePanel({
  label,
  icon: Icon,
  children,
  trigger,
  triggerId,
  iconOnly,
  onInspect,
}: {
  label: string;
  icon: LucideIcon;
  children: ReactNode;
  trigger?: ReactNode;
  triggerId?: string;
  iconOnly?: boolean;
  /** Hold a solo simulation only while its reference panel is mounted. */
  onInspect?: (reading: boolean) => void;
}) {
  const hold = useCallback(
    (element: HTMLDivElement | null) => {
      if (!element || !onInspect) return;
      onInspect(true);
      return () => onInspect(false);
    },
    [onInspect],
  );
  return (
    <Popover>
      <PopoverTrigger
        id={triggerId}
        title={label}
        aria-label={label}
        className={
          trigger
            ? "scene-loadout world-glass"
            : "world-glass flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-full px-3 text-sm font-bold text-[#ffdb96] hover:brightness-125 data-[state=open]:border-amber-300"
        }
      >
        {trigger ?? (
          <>
            <Icon className="size-5" aria-hidden />
            {!iconOnly && label}
          </>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        aria-label={label}
        className="scene-details world-preview world-glass z-[110] max-h-[var(--radix-popover-content-available-height)] w-[min(94vw,34rem)] [scrollbar-width:thin] space-y-3 overflow-y-auto overscroll-contain rounded-xl p-3 text-[#fff6e6]"
      >
        <div
          ref={hold}
          className="flex items-center justify-between border-b border-amber-200/20 pb-2 font-serif text-xl font-bold text-[#f3ce8e]"
        >
          <span className="flex items-center gap-2">
            <Icon className="size-5" aria-hidden />
            {label}
          </span>
          {onInspect && (
            <span className="mr-3 ml-auto font-sans text-sm font-medium text-amber-100">
              Paused
            </span>
          )}
          <PopoverClose
            className="grid size-9 place-items-center rounded-full hover:bg-white/10"
            aria-label="Close"
          >
            <X className="size-5" />
          </PopoverClose>
        </div>
        {children}
      </PopoverContent>
    </Popover>
  );
}
