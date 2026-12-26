"use client";

import type { LucideIcon } from "lucide-react";
import { useId } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { KeyHint } from "@/layout/items/ItemShortcuts";
import Link from "@/layout/Link";
import { cn } from "@/libs/shadui";

/**
 * One action of the item card: an icon over its word in the row of common actions, or, as
 * a row under More, the icon beside the name and a short hint. It passes every other prop
 * and its ref to the button, so it can be a dialog's trigger.
 */
export function CardActionButton({
  icon,
  label,
  hint,
  isRow = false,
  keyHint,
  href,
  className,
  ...props
}: CardActionButtonProps) {
  const hintId = useId();
  const Icon = icon;
  const content = isRow ? (
    <>
      <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-scaled-13/17 font-bold">{label}</span>
        {hint && (
          <span
            id={hintId}
            className="text-muted-foreground text-scaled-11.5/15 font-normal"
          >
            {hint}
          </span>
        )}
      </span>
      {keyHint && <KeyHint>{keyHint}</KeyHint>}
    </>
  ) : (
    <>
      <Icon className="h-[17px] w-[17px] shrink-0" aria-hidden />
      <span className="max-w-full wrap-break-word">{label}</span>
      {keyHint && (
        <span className="[&>kbd]:text-scaled-10 [&>kbd]:leading-scaled-14 absolute top-[4px] right-[4px] flex [&>kbd]:min-w-[16px] [&>kbd]:px-[3px]">
          <KeyHint>{keyHint}</KeyHint>
        </span>
      )}
    </>
  );
  return (
    <Button
      variant={isRow ? "ghost" : "outline"}
      aria-label={isRow ? label : undefined}
      aria-describedby={isRow && hint ? hintId : undefined}
      asChild={!!href}
      className={cn(
        "h-full w-full whitespace-normal",
        isRow
          ? "border-input min-h-[46px] justify-start gap-[10px] rounded-none border-b px-[2px] py-[5px] text-left"
          : "border-input bg-card text-scaled-12/14 min-h-[48px] flex-col gap-[3px] rounded-[12px] px-[4px] py-[6px] text-center font-bold",
        className,
      )}
      {...props}
    >
      {href ? <Link href={href}>{content}</Link> : content}
    </Button>
  );
}

/** What an action needs to draw itself in either place. */
export interface CardActionLook {
  /** Under More: icon beside the name and hint, instead of icon over word. */
  isRow?: boolean;
}

interface CardActionButtonProps
  extends CardActionLook,
    Omit<ButtonProps, "children" | "variant" | "size" | "asChild"> {
  icon: LucideIcon;
  label: string;
  /** What the action does or needs, in a few words; shown under More. */
  hint?: string;
  /** The key that starts it, shown on devices with a keyboard. */
  keyHint?: string;
  /** Makes the action a link. */
  href?: string;
}
