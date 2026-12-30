"use client";

import "./bloodright.css";
import { Check } from "lucide-react";
import type React from "react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import { MAX_BLOODRIGHT_OPTIONS } from "@/drizzle/constants";
import { useGameScene } from "@/hooks/game-scene";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useVisualEffects } from "@/hooks/visual-effects";
import Confirm from "@/layout/Confirm";
import Image from "@/layout/Image";
import { bloodrightArt } from "@/libs/bloodrightArt";
import {
  type BloodrightGain,
  bloodrightGains,
  isBloodrightCurrent,
} from "@/libs/bloodrightEffects";
import {
  BLOODRIGHT_EMBLEM_EDGE,
  BLOODRIGHT_LIGHT_TRAVEL_MS,
  BLOODRIGHT_PICTURES,
  type BloodrightFrame,
  type BloodrightRing,
  bloodrightFrame,
  bloodrightRing,
} from "@/libs/bloodrightLayout";
import type { BloodrightScene } from "@/libs/rendering/scenes/bloodright";
import { cn } from "@/libs/shadui";
import { groupBy } from "@/utils/grouping";

type BloodrightOption = RouterOutputs["bloodright"]["get"]["options"][number];

type PictureOption = BloodrightOption & { gains: BloodrightGain[] };

interface BloodrightPictureProps {
  bloodline: { id: string; name: string; image: string };
  options: BloodrightOption[];
  activeIds: string[];
  silver: number;
  isMutating: boolean;
  onActivate: (optionId: string) => void;
  onRefund: (optionId: string) => void;
}

/**
 * The player's Bloodright as a picture: the bloodline's emblem in a ring of its options.
 * Tapping an option shows what it adds; activating it sends light down its branch, which
 * lights the next part of the emblem. The page carries all names, gains and controls and
 * the renderer only adds the light, so the picture stays complete without it. It is a dark
 * scene in every color theme. Where the page has room, the chosen option and the active ones
 * stand beside the ring, and pointing at an option shows it before it is chosen.
 */
export const BloodrightPicture: React.FC<BloodrightPictureProps> = (props) => {
  const { bloodline } = props;
  const outer = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<BloodrightFrame | null>(null);
  useLayoutEffect(() => {
    const element = outer.current;
    if (!element) return;
    const measure = () => {
      const width = element.clientWidth;
      element.style.setProperty("--bloodright-width", `${width}px`);
      setFrame(bloodrightFrame(width));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={outer}>
      {frame && <FramedPicture key={bloodline.id} {...props} frame={frame} />}
    </div>
  );
};

const FramedPicture: React.FC<BloodrightPictureProps & { frame: BloodrightFrame }> = (
  props,
) => {
  const { bloodline, activeIds, frame } = props;
  const isWide = frame === BLOODRIGHT_PICTURES.wide;
  // The emblem's artwork is 256 px wide. Cap the design scale to keep it sharp.
  const maxWidth = isWide ? 780 : 480;
  const mount = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  // Options of one jutsu sit side by side.
  const options = useMemo(
    () =>
      [...groupBy(props.options, "jutsuId").values()]
        .flat()
        .map((option) => ({ ...option, gains: currentGains(option) })),
    [props.options],
  );
  const ring = useMemo(
    () => bloodrightRing(options.length, frame),
    [options.length, frame],
  );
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
  const optionIds = options.map(({ id }) => id);
  const { scene, isReady, error } = useGameScene<BloodrightScene>(
    "bloodright",
    mount,
    async (element, signal, onError) => {
      const { createBloodrightScene } = await loadScene();
      return createBloodrightScene({
        mount: element,
        signal,
        onError,
        optionIds,
        frame,
        art,
        active: activeIds,
      });
    },
    `${frame.width}:${art.color}:${optionIds.join()}`,
  );
  const activeKey = activeIds.join();
  useEffect(() => {
    if (isReady) scene.current?.setActive(activeKey ? activeKey.split(",") : []);
  }, [activeKey, isReady, scene]);
  useEffect(() => {
    if (isReady) scene.current?.setPreview(previewId);
  }, [previewId, isReady, scene]);
  const lit = useLitCount(activeIds.length);
  const shown = options.find(({ id }) => id === (previewId ?? selectedId));
  const free = MAX_BLOODRIGHT_OPTIONS - activeIds.length;
  const used = activeIds.flatMap((id) => options.filter((option) => option.id === id));
  const available = options.filter(
    (option) => option.gains.length && !activeIds.includes(option.id),
  );
  const picks = Math.min(free, available.length);
  const prompt = picks ? `PICK UP TO ${picks}` : free ? "REVIEW" : "COMPLETE";

  return (
    <div className="mx-auto w-full" style={{ maxWidth }}>
      <div
        className="bloodright-picture relative isolate overflow-hidden rounded-lg bg-(--bloodright-ground)"
        style={
          {
            aspectRatio: frame.width / frame.height,
            "--spacing": `calc(min(var(--bloodright-width), ${maxWidth}px) / ${frame.width})`,
            "--bloodright": art.color,
          } as React.CSSProperties
        }
      >
        <div ref={mount} className="pointer-events-none absolute inset-0" aria-hidden />
        {error && (
          <StillEmblem
            image={bloodline.image}
            frame={frame}
            ring={ring}
            active={activeIds.length}
          />
        )}
        <div
          className={cn(
            "pointer-events-none absolute inset-0",
            isWide ? "bloodright-shade-wide" : "bloodright-shade",
          )}
        />
        <h3
          title={bloodline.name}
          className="bloodright-title absolute top-18 left-14.75 line-clamp-2 w-205 -translate-y-1/2 text-balance wrap-anywhere"
          style={
            // A long name takes two smaller lines.
            bloodline.name.length > 18
              ? { fontSize: "max(12px, calc(15 * var(--spacing)))" }
              : fitText(bloodline.name, 25.3, 205)
          }
        >
          {bloodline.name}
        </h3>
        <div
          role="img"
          aria-label={`${activeIds.length} of ${MAX_BLOODRIGHT_OPTIONS} active`}
          className="absolute top-18 right-12 flex -translate-y-1/2 items-center gap-6.5"
        >
          <svg
            viewBox={`0 0 ${MAX_BLOODRIGHT_OPTIONS * 17.33} 18`}
            className="h-18"
            aria-hidden
          >
            {Array.from({ length: MAX_BLOODRIGHT_OPTIONS }, (_, index) => (
              <g key={index} transform={`translate(${(index + 0.5) * 17.33} 9)`}>
                <path
                  d="M0-7.33 7.33 0 0 7.33-7.33 0Z"
                  className="fill-[#12070a] stroke-(--bloodright-hot) stroke-[1.33px]"
                />
                <g
                  className={cn(
                    "motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-[cubic-bezier(.34,1.8,.6,1)]",
                    index >= lit && "scale-0",
                  )}
                >
                  <path d="M0-6.2 6.2 0 0 6.2-6.2 0Z" className="fill-(--bloodright)" />
                  <path d="M0-2.8 2.8 0 0 2.8-2.8 0Z" className="fill-[#ffe8dc]" />
                </g>
              </g>
            ))}
          </svg>
          <span
            key={lit}
            className="bloodright-count text-[calc(20*var(--spacing))] font-extrabold"
          >
            {lit}/{MAX_BLOODRIGHT_OPTIONS}
          </span>
        </div>
        {options.map((option, index) => {
          const place = ring.places[index];
          if (!place) return null;
          const isActive = activeIds.includes(option.id);
          const isSelected = option.id === selectedId;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={isSelected}
              aria-label={[
                option.name,
                option.jutsu?.name,
                isActive && purchaseStatus(option).toLowerCase(),
              ]
                .filter(Boolean)
                .join(", ")}
              onClick={() => setSelectedId(isSelected ? null : option.id)}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") setPreviewId(option.id);
              }}
              onPointerLeave={() => setPreviewId(null)}
              onFocus={(event) => {
                // Keep the selected action in the tab order while crossing the ring.
                if (event.currentTarget.matches(":focus-visible"))
                  setPreviewId(selectedId ? null : option.id);
              }}
              onBlur={() => setPreviewId(null)}
              className={cn(
                "absolute aspect-square -translate-1/2 rounded-full",
                // The touch target reaches past the circle.
                "before:absolute before:-inset-6 before:rounded-full",
                "focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-white",
              )}
              style={{
                left: `${(place.x / frame.width) * 100}%`,
                top: `${(place.y / frame.height) * 100}%`,
                width: `${((ring.radius * 2) / frame.width) * 100}%`,
              }}
            >
              <span
                className={cn(
                  "absolute inset-0 rounded-full motion-safe:transition-shadow motion-safe:duration-100",
                  isSelected && "bloodright-tapped",
                  isActive
                    ? "shadow-[0_0_0_calc(2.67*var(--spacing))_var(--bloodright-lit)]"
                    : isSelected
                      ? "shadow-[0_0_0_calc(2.67*var(--spacing))_#ffe8dc]"
                      : "shadow-[0_0_0_calc(2*var(--spacing))_var(--bloodright-idle)]",
                )}
              >
                <JutsuIcon option={option} />
                <span
                  className={cn(
                    "absolute inset-0 isolate rounded-full motion-safe:transition-opacity motion-safe:duration-150",
                    isActive
                      ? "opacity-0"
                      : (isSelected || option.id === previewId) && "opacity-45",
                  )}
                >
                  <JutsuIcon option={option} className="grayscale" />
                  <span className="absolute inset-0 rounded-full bg-(--bloodright-dim) mix-blend-multiply" />
                </span>
              </span>
            </button>
          );
        })}
        {shown ? (
          <OptionCard
            {...props}
            option={shown}
            isSelected={shown.id === selectedId}
            isActive={activeIds.includes(shown.id)}
            isWide={isWide}
          />
        ) : (
          (isWide || !activeIds.length) && (
            <div
              className={cn(
                "absolute text-center",
                isWide ? "top-108 right-12 w-224" : "inset-x-12 top-344.25",
              )}
            >
              <p
                className="bloodright-title"
                style={fitText(prompt, 39.3, isWide ? 190 : 336)}
              >
                {prompt}
              </p>
              <p className="mt-8 text-[calc(14.7*var(--spacing))] text-(--bloodright-muted)">
                Select an upgrade to see its effects
              </p>
            </div>
          )
        )}
        {(isWide || (!shown && !!activeIds.length)) && (
          <ActiveList
            options={used}
            picks={picks}
            isWide={isWide}
            silver={props.silver}
          />
        )}
      </div>
    </div>
  );
};

/** What the chosen option adds, and its one action. */
const OptionCard: React.FC<
  BloodrightPictureProps & {
    option: PictureOption;
    isSelected: boolean;
    isActive: boolean;
    isWide: boolean;
  }
> = (props) => {
  const { option, isSelected, isActive, isWide, activeIds, silver, isMutating } = props;
  const width = isWide ? 200 : 306;
  const { gains } = option;
  const [only] = gains;
  const cost = option.seichiSilverCost;
  const obstacle =
    activeIds.length >= MAX_BLOODRIGHT_OPTIONS
      ? `All ${MAX_BLOODRIGHT_OPTIONS} are active. Refund one first.`
      : silver < cost
        ? `Costs ${cost.toLocaleString()} Silver, you have ${silver.toLocaleString()}`
        : null;
  return (
    <section
      aria-label={option.name}
      aria-live="polite"
      className={cn(
        "absolute rounded-[calc(8.7*var(--spacing))] bg-(--bloodright-ground) text-center",
        isWide ? "top-38 right-12 h-192 w-224" : "inset-x-12 top-304.75 h-157",
        "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-9 motion-safe:duration-200",
        "border-[calc(1*var(--spacing))] border-(--bloodright-edge)",
        isActive &&
          "border-(--bloodright-lit) shadow-[inset_0_0_0_calc(.7*var(--spacing))_var(--bloodright-lit)]",
      )}
    >
      <h4
        title={option.name}
        className="absolute inset-x-14 top-22 -translate-y-1/2 truncate font-extrabold"
        style={fitText(option.name, 26, width, 16)}
      >
        {option.name}
      </h4>
      <p
        className="absolute inset-x-14 top-47.75 flex -translate-y-1/2 items-center justify-center gap-5 whitespace-nowrap text-(--bloodright-hot)"
        style={fitText(option.jutsu?.name ?? "", 15.3, width - 26, 13)}
      >
        <span className="relative h-20 w-20 shrink-0">
          <JutsuIcon option={option} />
        </span>
        <span className="truncate" title={option.jutsu?.name}>
          {option.jutsu?.name}
        </span>
      </p>
      {!gains.length ? (
        <p className="absolute inset-x-14 top-90 -translate-y-1/2 text-[calc(16*var(--spacing))]">
          Awaiting a content update
        </p>
      ) : gains.length === 1 && only ? (
        <>
          <p
            className="absolute inset-x-14 top-72 -translate-y-1/2 whitespace-nowrap"
            style={fitText(only.label, 19.3, width)}
          >
            {only.label}
          </p>
          <p
            className="absolute inset-x-14 top-100.5 -translate-y-1/2 font-extrabold whitespace-nowrap text-(--bloodright-gain)"
            style={fitText(only.amount, 39.3, width)}
          >
            {only.amount}
          </p>
        </>
      ) : (
        <ul className="absolute inset-x-14 top-61 flex h-59 flex-col gap-[.3em] overflow-y-auto text-[max(12px,calc(16*var(--spacing)))] leading-tight">
          {gains.map(({ label, amount }, index) => (
            <li key={index} className="shrink-0 first:mt-auto last:mb-auto">
              {label}{" "}
              <b className="font-extrabold text-(--bloodright-gain)">{amount}</b>
            </li>
          ))}
        </ul>
      )}
      {isWide && (
        <p className="absolute inset-x-12 top-124 line-clamp-2 text-[calc(11*var(--spacing))] leading-[1.25] wrap-anywhere text-(--bloodright-muted) italic">
          {option.description}
        </p>
      )}
      {isActive ? (
        <div
          className={cn(
            CARD_BAR,
            "border-[calc(1.33*var(--spacing))] border-(--bloodright) bg-(--bloodright-active)",
          )}
        >
          <Check
            className="h-14 w-14 text-(--bloodright-hot)"
            strokeWidth={3.5}
            aria-hidden
          />
          {purchaseStatus(option)}
          {isSelected && (
            <Confirm
              disabled={isMutating}
              confirmDisabled={isMutating}
              title="Refund Bloodright option"
              triggerClassName="absolute inset-y-0 right-0 px-9 text-[calc(12*var(--spacing))] text-(--bloodright-muted) underline before:absolute before:inset-x-0 before:top-0 before:-bottom-10"
              button="Refund"
              onAccept={() => props.onRefund(option.id)}
            >
              Remove this option and refund its original Seichi Silver cost?
            </Confirm>
          )}
        </div>
      ) : obstacle || !isSelected || !gains.length ? (
        <p
          className={cn(
            CARD_BAR,
            "border-[calc(1.33*var(--spacing))] border-(--bloodright-edge) text-[calc(13*var(--spacing))] text-(--bloodright-muted)",
          )}
        >
          {obstacle ?? `${cost.toLocaleString()} Silver`}
        </p>
      ) : (
        <button
          type="button"
          disabled={isMutating}
          onClick={() => props.onActivate(option.id)}
          className={cn(
            CARD_BAR,
            "bg-(--bloodright) text-(--bloodright-ink) motion-safe:transition-transform motion-safe:duration-75",
            "before:absolute before:inset-x-0 before:top-0 before:-bottom-9",
            "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white",
            "active:brightness-85 disabled:brightness-85 motion-safe:active:scale-[.985] motion-safe:disabled:scale-[.985]",
          )}
        >
          Activate for {cost.toLocaleString()} Silver
        </button>
      )}
    </section>
  );
};

/** The options in use: always beside a wide ring, and below a tall one until one is chosen. */
const ActiveList: React.FC<{
  options: PictureOption[];
  picks: number;
  isWide: boolean;
  silver: number;
}> = ({ options, picks, isWide, silver }) => {
  return (
    <ul
      className={cn(
        "absolute",
        isWide
          ? "top-234 right-12 w-224 px-4 text-[calc(12*var(--spacing))]"
          : "inset-x-16 top-306 text-[calc(16*var(--spacing))]",
      )}
    >
      {options.map((option) => {
        const [gain] = option.gains;
        return (
          <li
            key={option.id}
            className={cn(
              "flex items-center gap-6 whitespace-nowrap",
              isWide ? "h-19" : "h-29.25",
            )}
          >
            <span className="mr-auto min-w-0 truncate font-bold" title={option.name}>
              {option.name}
            </span>
            {gain ? (
              <>
                {!isWide && (
                  <span
                    className="min-w-0 truncate text-[calc(12.7*var(--spacing))] text-(--bloodright-muted)"
                    title={gain.label}
                  >
                    {gain.label}
                  </span>
                )}
                <span
                  className="shrink-0 font-extrabold text-(--bloodright-gain)"
                  style={fitText(gain.amount, isWide ? 12 : 18.7, isWide ? 150 : 226)}
                >
                  {gain.amount}
                </span>
              </>
            ) : (
              <span className="shrink-0 text-(--bloodright-muted)">
                Awaiting a content update
              </span>
            )}
          </li>
        );
      })}
      {isWide
        ? Array.from({ length: picks }, (_, index) => (
            <li key={index} className="flex h-19 items-center">
              <span className="w-full border-t border-dashed border-(--bloodright-edge)" />
              <span className="sr-only">Free slot</span>
            </li>
          ))
        : !!picks && (
            <li className="flex h-29.25 items-center justify-center text-[calc(14.7*var(--spacing))] text-(--bloodright-muted)">
              Pick up to {picks} more
            </li>
          )}
      {isWide && (
        <li className="pt-4 text-right text-(--bloodright-muted)">
          {silver.toLocaleString()} Silver available
        </li>
      )}
    </ul>
  );
};

/** The bloodline's picture with a ring that fills up, for devices without the renderer. */
const StillEmblem: React.FC<{
  image: string;
  frame: BloodrightFrame;
  ring: BloodrightRing;
  active: number;
}> = ({ image, frame, ring, active }) => {
  const { width, height, centerX, centerY } = frame;
  return (
    <>
      <svg viewBox={`0 0 ${width} ${height}`} className="absolute inset-0" aria-hidden>
        {ring.places.map(({ angle }) => (
          <line
            key={angle}
            y1={-ring.branchStart}
            y2={-BLOODRIGHT_EMBLEM_EDGE}
            transform={`translate(${centerX} ${centerY}) rotate(${(angle * 180) / Math.PI})`}
            className="stroke-(--bloodright-edge) stroke-2"
          />
        ))}
      </svg>
      <div
        className="absolute h-144 w-144 -translate-1/2 rounded-full p-7"
        style={{
          left: `${(centerX / width) * 100}%`,
          top: `${(centerY / height) * 100}%`,
          background: `conic-gradient(var(--bloodright) ${(active / MAX_BLOODRIGHT_OPTIONS) * 360}deg, var(--bloodright-active) 0)`,
        }}
      >
        <Image
          src={image}
          alt=""
          width={256}
          height={256}
          className={cn(
            "h-full w-full rounded-full object-cover",
            !active && "grayscale",
          )}
        />
      </div>
    </>
  );
};

const JutsuIcon: React.FC<{ option: BloodrightOption; className?: string }> = (
  props,
) => (
  <span className="absolute inset-0 overflow-hidden rounded-full">
    {props.option.jutsu && (
      <Image
        src={props.option.jutsu.image}
        alt=""
        width={128}
        height={128}
        // Jutsu icons carry a frame at their edge.
        className={cn("h-full w-full scale-[1.163] object-cover", props.className)}
      />
    )}
  </span>
);

/** A stale tag still occupies its slot but grants no combat benefit. */
const currentGains = (option: BloodrightOption) =>
  option.jutsu && isBloodrightCurrent(option.changes, option.jutsu.effects)
    ? bloodrightGains(option.changes)
    : [];

const purchaseStatus = (option: PictureOption) =>
  option.gains.length ? "Active" : "Owned";

const loadScene = () => import("@/libs/rendering/scenes/bloodright");

/** The count beside the name grows when the light reaches the emblem, not before. */
const useLitCount = (count: number) => {
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const { visualEffects } = useVisualEffects();
  const [lit, setLit] = useState(count);
  const isInstant = reducedMotion || !visualEffects.spriteAnimations || lit > count;
  useEffect(() => {
    if (lit === count) return;
    const timer = setTimeout(
      () => setLit(count),
      isInstant ? 0 : BLOODRIGHT_LIGHT_TRAVEL_MS,
    );
    return () => clearTimeout(timer);
  }, [count, lit, isInstant]);
  return isInstant ? count : lit;
};

/** Names truncate at a readable minimum. Gains scale to show the full value. */
const fitText = (text: string, size: number, width: number, minimum?: number) => {
  const fitted = Math.min(size, width / (Math.max(1, text.length) * 0.6));
  const scaled = `calc(${Math.max(minimum ?? 0, fitted).toFixed(1)} * var(--spacing))`;
  return { fontSize: minimum ? `max(12px, ${scaled})` : scaled };
};

const CARD_BAR =
  "absolute inset-x-8 bottom-4 flex h-28 items-center justify-center gap-6 rounded-[calc(6*var(--spacing))] text-[calc(14.7*var(--spacing))] font-bold";
