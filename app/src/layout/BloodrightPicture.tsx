"use client";

import { Check } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef } from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import { MAX_BLOODRIGHT_OPTIONS } from "@/drizzle/constants";
import { useGameScene } from "@/hooks/game-scene";
import Image from "@/layout/Image";
import { bloodrightArt } from "@/libs/bloodrightArt";
import { bloodrightGains } from "@/libs/bloodrightEffects";
import {
  BLOODRIGHT_EMBLEM_SPACE,
  BLOODRIGHT_NODE_HEIGHT,
  bloodrightLayout,
  branchPath,
} from "@/libs/bloodrightLayout";
import type { BloodrightScene } from "@/libs/rendering/scenes/bloodright";
import { cn } from "@/libs/shadui";
import { getEffectiveColorTheme } from "@/libs/themePreference";
import { useActiveLayout } from "@/utils/LayoutContext";

export type BloodrightPlayerOption =
  RouterOutputs["bloodright"]["get"]["options"][number];

interface BloodrightPictureProps {
  bloodline: { id: string; name: string; image: string };
  options: BloodrightPlayerOption[];
  activeIds: string[];
  selectedId: string | null;
  onSelect: (optionId: string, isKeyboard: boolean) => void;
}

/**
 * The player's Bloodright as a picture: the bloodline's emblem with a branch to every jutsu
 * and its options. Activating an option lights its own branch and adds a part to the emblem.
 * The page carries all names, gains and controls; the renderer only adds the light, so the
 * picture stays complete without it.
 */
export const BloodrightPicture: React.FC<BloodrightPictureProps> = (props) => {
  const { bloodline, options, activeIds, selectedId, onSelect } = props;
  const theme = getEffectiveColorTheme(useActiveLayout());
  const mount = useRef<HTMLDivElement>(null);
  const emblem = useRef<HTMLDivElement>(null);
  const shownActive = useRef<string[] | null>(null);
  const byId = useMemo(
    () => new Map(options.map((option) => [option.id, option])),
    [options],
  );
  const jutsus = useMemo(() => {
    const found = new Map<
      string,
      { id: string; name: string; image: string; optionIds: string[] }
    >();
    for (const { id, jutsu } of options) {
      if (!jutsu) continue;
      const entry = found.get(jutsu.id);
      if (entry) entry.optionIds.push(id);
      else
        found.set(jutsu.id, {
          id: jutsu.id,
          name: jutsu.name,
          image: jutsu.image,
          optionIds: [id],
        });
    }
    return found;
  }, [options]);
  const layout = useMemo(() => bloodrightLayout([...jutsus.values()]), [jutsus]);
  const art = useMemo(
    () =>
      bloodrightArt(
        bloodline.id,
        options.flatMap(({ jutsu }) =>
          (jutsu?.effects ?? []).flatMap((effect) =>
            "elements" in effect ? (effect.elements ?? []) : [],
          ),
        ),
      ),
    [bloodline.id, options],
  );
  const { scene, isReady, error } = useGameScene<BloodrightScene>(
    "bloodright",
    mount,
    async (element, signal, onError) => {
      const { createBloodrightScene } = await import(
        "@/libs/rendering/scenes/bloodright"
      );
      return createBloodrightScene({
        mount: element,
        signal,
        onError,
        layout,
        art,
        theme,
        active: activeIds,
      });
    },
    // Positions follow from which options belong to which jutsu.
    `${bloodline.id}:${theme}:${JSON.stringify([...jutsus.values()])}`,
  );
  const activeKey = activeIds.join();
  useEffect(() => {
    const ids = activeKey ? activeKey.split(",") : [];
    if (isReady) scene.current?.setActive(ids);
    const added =
      shownActive.current && ids.find((id) => !shownActive.current?.includes(id));
    shownActive.current = ids;
    const node = layout.nodes.find(({ optionId }) => optionId === added);
    // Follow the light into the emblem when that keeps the chosen box in view too.
    if (node && Math.abs(node.y - layout.centerY) < FOLLOW_DISTANCE)
      emblem.current?.scrollIntoView({
        block: "nearest",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
  }, [activeKey, isReady, layout, scene]);

  const isFull = activeIds.length >= MAX_BLOODRIGHT_OPTIONS;
  return (
    <div
      className="relative isolate mx-auto w-full max-w-[560px] overflow-hidden rounded-lg border bg-[color-mix(in_oklab,var(--bloodright)_9%,#fffaf0)] dark:bg-[color-mix(in_oklab,var(--bloodright)_9%,#08060a)]"
      style={
        { height: layout.height, "--bloodright": art.color } as React.CSSProperties
      }
    >
      <div ref={mount} className="pointer-events-none absolute inset-0" aria-hidden />
      <svg
        className="pointer-events-none absolute inset-0 h-full w-full fill-none"
        viewBox={`0 0 100 ${layout.height}`}
        preserveAspectRatio="none"
        aria-hidden
      >
        {layout.branches.map((branch) => {
          const isActive = activeIds.includes(branch.optionId);
          // The renderer draws lit branches itself.
          if (isActive && isReady) return null;
          return (
            <path
              key={branch.optionId}
              d={branchPath(branch)}
              vectorEffect="non-scaling-stroke"
              strokeWidth={isActive ? 4 : 2}
              className={
                isActive
                  ? "stroke-[var(--bloodright)]"
                  : "stroke-[color-mix(in_oklab,var(--bloodright)_45%,var(--color-card))]"
              }
            />
          );
        })}
      </svg>
      <div
        ref={emblem}
        role="img"
        aria-label={`${bloodline.name} emblem, ${activeIds.length} of ${MAX_BLOODRIGHT_OPTIONS} parts lit`}
        className="absolute left-1/2 flex w-[240px] -translate-x-1/2 scroll-mt-4 scroll-mb-[230px] items-center justify-center"
        style={{
          top: layout.centerY - BLOODRIGHT_EMBLEM_SPACE / 2,
          height: BLOODRIGHT_EMBLEM_SPACE,
        }}
      >
        {error && (
          <div
            className="rounded-full p-[7px]"
            style={{
              background: `conic-gradient(var(--bloodright) ${
                (activeIds.length / MAX_BLOODRIGHT_OPTIONS) * 360
              }deg, color-mix(in oklab, var(--bloodright) 25%, #18121a) 0)`,
            }}
          >
            <Image
              src={bloodline.image}
              alt=""
              width={128}
              height={128}
              className={cn(
                "h-[128px] w-[128px] rounded-full object-cover",
                !activeIds.length && "grayscale",
              )}
            />
          </div>
        )}
      </div>
      {layout.hubs.map((hub) => {
        const jutsu = jutsus.get(hub.jutsuId);
        const isLit = hub.optionIds.some((id) => activeIds.includes(id));
        return (
          <div
            key={hub.jutsuId}
            className="pointer-events-none absolute flex w-[45%] -translate-x-1/2 flex-col items-center"
            style={{ left: `${hub.x}%`, top: hub.y, height: layout.hubHeight }}
          >
            {jutsu && (
              <>
                <Image
                  src={jutsu.image}
                  alt=""
                  width={92}
                  height={92}
                  className={cn(
                    "h-[46px] w-[46px] rounded-full border-[3px] object-cover transition duration-500",
                    isLit
                      ? "border-[var(--bloodright)] shadow-[0_0_18px_1px_var(--bloodright)]"
                      : "border-[color-mix(in_oklab,var(--bloodright)_45%,var(--color-card))] brightness-75 grayscale-[.8]",
                  )}
                />
                <h4
                  className={cn(
                    "bg-card z-10 -mt-[6px] max-w-full rounded-full border px-[8px] py-[3px] text-center text-[13px] leading-tight font-bold text-balance",
                    isLit && "border-[var(--bloodright)]",
                  )}
                >
                  {jutsu.name}
                </h4>
              </>
            )}
          </div>
        );
      })}
      {layout.nodes.map(({ optionId, x, y }) => {
        const option = byId.get(optionId);
        if (!option) return null;
        const isActive = activeIds.includes(optionId);
        const gains = bloodrightGains(option.changes);
        const [first] = gains;
        return (
          <button
            key={optionId}
            type="button"
            aria-pressed={selectedId === optionId}
            onClick={(event) => {
              event.currentTarget.scrollIntoView({ block: "nearest" });
              onSelect(optionId, event.detail === 0);
            }}
            data-bloodright-option={optionId}
            className={cn(
              "absolute flex w-[45%] -translate-x-1/2 scroll-mt-4 scroll-mb-[230px] flex-col items-center justify-center gap-px rounded-[10px] border-[1.5px] px-[4px] text-center transition duration-300",
              "focus-visible:outline-foreground focus-visible:outline-3 focus-visible:outline-offset-2",
              isActive
                ? "border-[var(--bloodright)] bg-[color-mix(in_oklab,var(--bloodright)_24%,var(--color-card))] shadow-[0_0_16px_-2px_var(--bloodright)]"
                : "bg-card border-[color-mix(in_oklab,var(--bloodright)_45%,var(--color-card))]",
              isFull && !isActive && "text-muted-foreground",
              selectedId === optionId &&
                "outline-foreground outline-3 outline-offset-1",
            )}
            style={{ left: `${x}%`, top: y, height: BLOODRIGHT_NODE_HEIGHT }}
          >
            <b className="line-clamp-2 text-[13.5px] leading-tight">{option.name}</b>
            {first && (
              <>
                <span className="text-muted-foreground line-clamp-1 text-[12px] leading-tight">
                  {first.label}
                </span>
                <span className="text-[14px] leading-tight font-bold text-teal-700 dark:text-teal-300">
                  {first.amount}
                  {gains.length > 1 && ` and ${gains.length - 1} more`}
                </span>
              </>
            )}
            {isActive && (
              <span className="border-card absolute -top-[10px] -right-[4px] grid h-[22px] w-[22px] place-items-center rounded-full border-2 bg-[var(--bloodright)] text-black">
                <Check className="h-[13px] w-[13px]" strokeWidth={4} aria-hidden />
                <span className="sr-only">Active</span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};

/** Farthest box, in pixels from the emblem, that shares a phone's screen with it. */
const FOLLOW_DISTANCE = 330;
