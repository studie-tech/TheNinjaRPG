"use client";

import { Minus, Plus } from "lucide-react";
import type React from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/libs/shadui";

/** A number of levels between one and the most there can be, a step at a time. */
export function JutsuStepper({
  label,
  value,
  max,
  isDisabled = false,
  isFramed = false,
  onChange,
  children,
}: {
  label: string;
  value: number;
  /** Below one there is nothing to choose. */
  max: number;
  /** What was chosen is being saved. */
  isDisabled?: boolean;
  /** Framed buttons in the colour of what they stand on, whose text says what they count. */
  isFramed?: boolean;
  onChange: (value: number) => void;
  /** Stands after the buttons. */
  children?: React.ReactNode;
}) {
  const step = (by: 1 | -1) => ({
    // Kept focusable at either end and while saving, so the keyboard does not lose its
    // place there.
    "aria-disabled": isDisabled || (by === 1 ? value >= max : value <= 1),
    onClick: () =>
      !isDisabled && max > 0 && onChange(Math.min(max, Math.max(1, value + by))),
    className: cn(
      "aria-disabled:cursor-default aria-disabled:opacity-40",
      isFramed
        ? "h-[44px] w-[44px] rounded-[12px] border border-current/40 bg-current/10 text-current hover:bg-current/20 hover:text-current focus-visible:ring-2 focus-visible:ring-current"
        : "text-foreground h-[36px] w-[36px] rounded-[10px] pointer-coarse:h-[44px] pointer-coarse:w-[44px]",
    ),
  });
  return (
    <fieldset
      aria-label={label}
      data-jutsu-stepper=""
      className={cn(
        "text-scaled-13/17 flex shrink-0 items-center justify-between",
        !isFramed && "text-foreground",
      )}
    >
      {!isFramed && <span aria-hidden>{label}</span>}
      <span className="flex items-center gap-[4px]">
        <Button variant="ghost" size="icon" aria-label="One level less" {...step(-1)}>
          <Minus className="h-[17px] w-[17px]" aria-hidden />
        </Button>
        <b
          aria-live="polite"
          className="text-scaled-15/18 min-w-[24px] text-center tabular-nums"
        >
          {value}
        </b>
        <Button variant="ghost" size="icon" aria-label="One level more" {...step(1)}>
          <Plus className="h-[17px] w-[17px]" aria-hidden />
        </Button>
        {children}
      </span>
    </fieldset>
  );
}
