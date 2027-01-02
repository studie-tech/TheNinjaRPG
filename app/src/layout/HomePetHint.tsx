"use client";

import { Loader2, X } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { MAP_WAKE_ISLAND_SECTOR, PET_SANCTUARY_NAME } from "@/drizzle/constants";
import {
  BARE,
  PANEL_TEXT,
  PetPortrait,
  PLATE,
  useCloseOnEscape,
} from "@/layout/HomeHud";
import { LINE_BUTTON } from "@/layout/HomePetCard";
import Link from "@/layout/Link";
import { cn } from "@/libs/shadui";

/** Stands where the pets' portraits would be, and opens the hint about them. */
export const HomePetHintPortrait = ({
  isLoading,
  error,
  isOpen,
  onClick,
  ...props
}: Pick<PetHintState, "isLoading" | "error"> & {
  isOpen: boolean;
  onClick: () => void;
  "data-home-control": string;
}) =>
  isLoading && !isOpen ? (
    <p
      role="status"
      className={cn(
        PLATE,
        "flex h-[46px] w-[46px] items-center justify-center rounded-full",
      )}
    >
      <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden />
      <span className="sr-only">{LOADING}</span>
    </p>
  ) : (
    <PetPortrait
      {...props}
      name={hintTitle({ isLoading, error })}
      image={null}
      isActive={false}
      isOpen={isOpen}
      className="border-2 border-dashed"
      onClick={onClick}
    />
  );

/** The way to a first pet, or why none show. */
export const HomePetHint = ({
  isLoading,
  error,
  isOnWakeIsland,
  canTravel,
  onRetry,
  onClose,
}: PetHintState & { onClose: () => void }) => {
  const cardRef = useRef<HTMLElement>(null);
  useCloseOnEscape(cardRef, onClose);
  const title = hintTitle({ isLoading, error });
  return (
    <section
      ref={cardRef}
      data-home-sheet
      tabIndex={-1}
      aria-label={title}
      className={cn(
        PLATE,
        PANEL_TEXT,
        "relative w-[min(232px,calc(100cqw-142px))] rounded-[16px] p-[12px] focus-visible:ring-inset",
      )}
    >
      <button
        type="button"
        aria-label={`Close ${title}`}
        className={cn(
          BARE,
          "absolute top-[4px] right-[4px] flex h-[36px] w-[36px] items-center justify-center rounded-full pointer-coarse:h-[44px] pointer-coarse:w-[44px]",
        )}
        onClick={onClose}
      >
        <X className="h-[17px] w-[17px]" aria-hidden />
      </button>
      <h2 className="text-scaled-15/20 pr-[36px] font-bold">{title}</h2>
      {isLoading ? (
        <p role="status" className="mt-[6px] text-amber-100/85">
          {LOADING}
        </p>
      ) : error ? (
        <>
          <p role="alert" className="mt-[6px] text-red-200">
            {error}
          </p>
          <button
            type="button"
            className={cn(LINE_BUTTON, "mt-[10px] w-full")}
            onClick={() => {
              // The button leaves while the pets are read.
              cardRef.current?.focus({ preventScroll: true });
              onRetry();
            }}
          >
            Try again
          </button>
        </>
      ) : (
        <>
          <p className="mt-[6px] text-amber-100/85">
            Meet your first companion at the {PET_SANCTUARY_NAME} on Wake Island.
          </p>
          {isOnWakeIsland ? (
            <HintLink href="/pets">Open sanctuary</HintLink>
          ) : canTravel ? (
            <HintLink href={`/travel?sector=${MAP_WAKE_ISLAND_SECTOR}`}>
              Travel to Wake Island
            </HintLink>
          ) : (
            <p className="mt-[8px] text-amber-300">
              You must be awake and out of battle to travel.
            </p>
          )}
        </>
      )}
    </section>
  );
};

const LOADING = "Loading your pets";
const hintTitle = ({ isLoading, error }: Pick<PetHintState, "isLoading" | "error">) =>
  isLoading ? "Your pets" : error ? "Your pets could not be loaded" : "Get a pet";

const HintLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link
    href={href}
    className={cn(
      LINE_BUTTON,
      "mt-[10px] flex w-full items-center justify-center hover:border-amber-300 hover:bg-stone-700 hover:text-amber-200",
    )}
  >
    {children}
  </Link>
);

/** What the page knows about the missing pets; the scene owns whether the hint is open. */
export type PetHintState = {
  isLoading: boolean;
  error?: string;
  isOnWakeIsland: boolean;
  /** Awake, or woken by travelling, and out of battle. */
  canTravel: boolean;
  onRetry: () => void;
};
