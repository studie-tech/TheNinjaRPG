"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/libs/shadui";
import { getScrollBehavior } from "@/utils/dom";

/**
 * A row (or upright, a column) of buttons that scrolls without a scrollbar: an end fades
 * while more is hidden there, and in a row an arrow over it scrolls that way. The pressed
 * button or selected tab is scrolled into view whenever `active` changes, without moving
 * the page.
 */
export function ScrollStrip({
  active,
  isUpright = false,
  noun,
  className,
  children,
}: {
  /** Which button is pressed; a change brings it into view. */
  active: string;
  /** Beside a grid in wide containers the strip is a column. */
  isUpright?: boolean;
  /** What the row holds, for the arrows' names: "bags". */
  noun: string;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ before: false, more: false });

  useEffect(() => {
    const strip = ref.current;
    if (!strip) return;
    const measure = () => {
      const next = {
        before: strip.scrollLeft > 4 || strip.scrollTop > 4,
        more:
          strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 4 ||
          strip.scrollHeight - strip.clientHeight - strip.scrollTop > 4,
      };
      setEdges((old) =>
        old.before === next.before && old.more === next.more ? old : next,
      );
    };
    strip.addEventListener("scroll", measure, { passive: true });
    const sizes =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    sizes?.observe(strip);
    const watchButtons = () => {
      for (const child of strip.children) sizes?.observe(child);
      measure();
    };
    watchButtons();
    // Buttons come and go with what the row lists.
    const buttons = new MutationObserver(watchButtons);
    buttons.observe(strip, { childList: true });
    return () => {
      strip.removeEventListener("scroll", measure);
      sizes?.disconnect();
      buttons.disconnect();
    };
  }, []);

  // Not scrollIntoView, which would scroll the page as well.
  useEffect(() => {
    const strip = ref.current;
    const pressed = strip?.querySelector<HTMLElement>(
      '[aria-pressed="true"], [aria-selected="true"]',
    );
    if (!strip || !pressed) return;
    const outer = strip.getBoundingClientRect();
    const inner = pressed.getBoundingClientRect();
    if (inner.left < outer.left + PEEK)
      strip.scrollLeft += inner.left - outer.left - PEEK;
    else if (inner.right > outer.right - PEEK)
      strip.scrollLeft += inner.right - outer.right + PEEK;
    if (inner.top < outer.top) strip.scrollTop += inner.top - outer.top;
    else if (inner.bottom > outer.bottom - PEEK && strip.scrollHeight > outer.height)
      strip.scrollTop += inner.bottom - outer.bottom + PEEK;
  }, [active]);

  const arrow = (side: "left" | "right") => {
    const Icon = side === "left" ? ChevronLeft : ChevronRight;
    return (
      <button
        type="button"
        aria-label={`More ${noun} to the ${side}`}
        onClick={() =>
          ref.current?.scrollBy({
            left: ref.current.clientWidth * (side === "left" ? -0.7 : 0.7),
            behavior: getScrollBehavior(),
          })
        }
        className={cn(
          // Over the faded end, so the row keeps its width.
          "text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute inset-y-0 z-10 flex w-[32px] cursor-pointer items-center rounded-[8px] outline-none focus-visible:ring-2 focus-visible:ring-inset",
          side === "left" ? "left-0 justify-start" : "right-0 justify-end",
          isUpright && "@min-[600px]:hidden",
        )}
      >
        <Icon className="h-[18px] w-[18px]" aria-hidden />
      </button>
    );
  };

  return (
    <div
      className={cn(
        "relative flex min-w-0",
        isUpright && "@min-[600px]:min-h-0",
        className,
      )}
    >
      <div
        ref={ref}
        className={cn(
          "relative flex min-w-0 flex-1 [scrollbar-width:none] overflow-x-auto [&::-webkit-scrollbar]:hidden",
          "[mask-image:linear-gradient(var(--strip-to,90deg),transparent_var(--arrow-before,0px),black_var(--strip-before,0px),black_calc(100%_-_var(--strip-more,0px)),transparent_calc(100%_-_var(--arrow-more,0px)))]",
          edges.before && "[--arrow-before:18px] [--strip-before:40px]",
          edges.more && "[--arrow-more:18px] [--strip-more:40px]",
          isUpright &&
            "gap-[2px] @min-[600px]:flex-col @min-[600px]:gap-[4px] @min-[600px]:overflow-x-hidden @min-[600px]:overflow-y-auto @min-[600px]:[--arrow-before:0px] @min-[600px]:[--arrow-more:0px] @min-[600px]:[--strip-to:180deg]",
        )}
      >
        {children}
      </div>
      {edges.before && arrow("left")}
      {edges.more && arrow("right")}
    </div>
  );
}

/** How much of the next button stays in view beside the pressed one. */
const PEEK = 44;
