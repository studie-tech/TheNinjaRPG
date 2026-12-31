"use client";

import { ChevronLeft, ChevronRight, Star, X } from "lucide-react";
import type React from "react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { Jutsu, UserItemWithItem } from "@/drizzle/schema";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { canFavoriteJutsu, type useFavoriteJutsu } from "@/hooks/useFavoriteJutsu";
import type { JutsuLesson } from "@/hooks/useJutsuLesson";
import type { JutsuSteps } from "@/hooks/useJutsuSteps";
import {
  type JutsuTrainingPlace,
  useJutsuTrainingOffer,
} from "@/hooks/useJutsuTrainingOffer";
import type { OpenedJutsu } from "@/hooks/useOpenedJutsu";
import { isAtBottomEdge, START_PX, useSheetPull } from "@/hooks/useSheetPull";
import { WINDOW } from "@/layout/items/controls";
import type { JutsuDetailsAction } from "@/layout/jutsus/JutsuContextMenu";
import { JutsuDetails } from "@/layout/jutsus/JutsuDetails";
import { JutsuNotices } from "@/layout/jutsus/JutsuNotices";
import Loader from "@/layout/Loader";
import { QueryError } from "@/layout/QueryError";
import { SheetHandle } from "@/layout/SheetHandle";
import { findJutsuRequirementFailure } from "@/libs/jutsuRequirements";
import type { JutsuTrainingAccess } from "@/libs/jutsuTraining";
import { cn } from "@/libs/shadui";
import type { UserWithRelations } from "@/routers/profile";
import { isFocusLost, openOverlays } from "@/utils/dom";

/**
 * The opened jutsu in a dialog over the window, at the bottom edge on phones. It has the same
 * height for every jutsu, and the row at its top stays as the player goes from one to the
 * next: with its buttons, the arrow keys or a sideways swipe. On phones a pull down closes it.
 * Also in place while the jutsu is still being read, or could not be.
 */
export function JutsuOpenDetails({
  opened,
  steps,
  favorites,
  asked,
  isTraining,
  ...details
}: Omit<ContentProps, "jutsu" | "userJutsu" | "startsWith" | SharedProps> & {
  opened: OpenedJutsu;
  steps: JutsuSteps;
  favorites: Pick<
    ReturnType<typeof useFavoriteJutsu>,
    "favoriteJutsuIds" | "toggleFavorite" | "isSaving"
  >;
  /** A dialog asked for from a menu. */
  asked: { action: JutsuDetailsAction } | null;
}) {
  const { openId, jutsu, close } = opened;
  const stayedId = useDebouncedValue(openId, STAY_MS);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [isMoreOpen, setIsMoreOpen] = useState(false);

  /** Where a finger went down on the text, unless it set out up or down since. */
  const swipeRef = useRef<{ x: number; y: number; isSideways: boolean } | null>(null);
  const { sheet, ...pull } = useSheetPull({ canPull: isAtBottomEdge, onClose: close });

  // The name of another jutsu, or of one that is read at last, unless a button at the top
  // has the focus and goes on with it.
  const jutsuId = jutsu?.id;
  useEffect(() => {
    if (jutsuId && isFocusLost()) headingRef.current?.focus({ preventScroll: true });
  }, [jutsuId]);

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key] as -1 | 1 | undefined;
    if (!by || event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const isInStepper = !!document.activeElement?.closest("[data-jutsu-stepper]");
    const isCovered = openOverlays().some((overlay) => overlay !== sheet);
    if (isInStepper || isCovered) return;
    event.preventDefault();
    steps.go(by);
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, []);

  const isFavorite = !!openId && !!favorites.favoriteJutsuIds?.includes(openId);
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        {...pull}
        data-jutsu-details=""
        aria-describedby={undefined}
        showCloseButton={false}
        overlayClassName="bg-black/65"
        className={cn(
          WINDOW,
          // Phones held sideways scroll all of it, as they are lower than its parts.
          "h-[calc(600px*var(--font-scale,1))] overflow-x-hidden overflow-y-auto p-0 pt-0 max-sm:h-[calc(620px*var(--font-scale,1))] max-sm:pb-0 sm:max-w-[500px] md:max-w-[500px]",
        )}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const dialog = event.currentTarget as HTMLElement | null;
          (headingRef.current ?? dialog)?.focus({ preventScroll: true });
        }}
        // The focus goes back to the jutsu, which may stand elsewhere by then.
        onCloseAutoFocus={(event) => event.preventDefault()}
        onTouchStart={(event) => {
          pull.onTouchStart?.(event);
          const { touches, target, currentTarget } = event;
          const touch = touches[0];
          swipeRef.current =
            touch && touches.length === 1 && currentTarget.contains(target as Node)
              ? { x: touch.clientX, y: touch.clientY, isSideways: false }
              : null;
        }}
        // Up and down belong to scrolling and pulling, however the finger goes on.
        onTouchMove={({ touches }) => {
          const [touch, start] = [touches[0], swipeRef.current];
          if (!touch || !start || start.isSideways) return;
          const x = Math.abs(touch.clientX - start.x);
          const y = Math.abs(touch.clientY - start.y);
          if (Math.max(x, y) < START_PX) return;
          swipeRef.current = x > y ? { ...start, isSideways: true } : null;
        }}
        onTouchEnd={(event) => {
          pull.onTouchEnd?.(event);
          const touch = event.changedTouches[0];
          const start = swipeRef.current;
          swipeRef.current = null;
          if (!start || !touch) return;
          const [x, y] = [touch.clientX - start.x, touch.clientY - start.y];
          if (Math.abs(x) < SWIPE_PX || Math.abs(x) < 2 * Math.abs(y)) return;
          steps.go(x > 0 ? -1 : 1);
        }}
        onTouchCancel={(event) => {
          pull.onTouchCancel?.(event);
          swipeRef.current = null;
        }}
      >
        <SheetHandle className="sm:hidden" />
        {/* Both sides keep their width, so the place between them never moves. */}
        <div className="grid shrink-0 grid-cols-[88px_minmax(0,1fr)_88px] items-center px-[8px] pt-[8px]">
          <div className="flex">
            {steps.isOffered && (
              <>
                <TopButton aria-label="Previous jutsu" onClick={() => steps.go(-1)}>
                  <ChevronLeft className="h-[24px] w-[24px]" aria-hidden />
                </TopButton>
                <TopButton aria-label="Next jutsu" onClick={() => steps.go(1)}>
                  <ChevronRight className="h-[24px] w-[24px]" aria-hidden />
                </TopButton>
              </>
            )}
          </div>
          <p
            aria-live="polite"
            className="text-muted-foreground text-scaled-13/17 text-center tabular-nums"
          >
            {steps.isOffered && (
              <>
                <span className="sr-only">{jutsu?.name}, </span>
                {steps.place} of {steps.count}
                {steps.isOpenEnded && "+"}
              </>
            )}
          </p>
          <div className="flex justify-end">
            {jutsu && canFavoriteJutsu(jutsu) && (
              <TopButton
                aria-label="Favorite"
                aria-pressed={isFavorite}
                aria-busy={favorites.isSaving}
                aria-disabled={favorites.isSaving}
                disabled={!favorites.favoriteJutsuIds}
                onClick={() => favorites.toggleFavorite(jutsu.id)}
                className="aria-disabled:cursor-default aria-disabled:opacity-50"
              >
                <Star
                  className={cn(
                    "h-[20px] w-[20px]",
                    isFavorite && "fill-amber-400 text-amber-700 dark:text-amber-400",
                  )}
                  aria-hidden
                />
              </TopButton>
            )}
            <TopButton
              id={getCloseButtonId(details.lesson, openId)}
              aria-label="Close"
              onClick={close}
            >
              <X className="h-[24px] w-[24px]" aria-hidden />
            </TopButton>
          </div>
        </div>
        {jutsu ? (
          <OpenJutsu
            {...details}
            key={jutsu.id}
            jutsu={jutsu}
            userJutsu={opened.row}
            startsWith={asked?.action}
            // What a menu asks for belongs to the other buttons, also in lists for training.
            isTraining={isTraining && !asked}
            hasStayed={stayedId === jutsu.id}
            isMoreOpen={isMoreOpen}
            onMoreChange={setIsMoreOpen}
            headingRef={headingRef}
          />
        ) : (
          <div className="grid flex-1 place-items-center gap-[16px] p-[16px]">
            <DialogTitle className="sr-only">Jutsu details</DialogTitle>
            {opened.isFailed ? (
              <QueryError
                message="This jutsu could not be loaded."
                layout="stacked"
                className="text-scaled-13/18 text-center"
                messageClassName="mb-[10px]"
                onRetry={opened.retry}
                isRetrying={opened.isRetrying}
              />
            ) : (
              <Loader explanation="Loading jutsu" />
            )}
            <JutsuNotices messages={[details.refusal]} feedback={null} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The details with what training costs, whose chosen number of levels ends with them. */
function OpenJutsu({ trainingAccess, access, lesson, ...details }: ContentProps) {
  const { jutsu, userJutsu, training, loadout } = details;
  const offer = useJutsuTrainingOffer({
    jutsu,
    userJutsu,
    training,
    access,
    lesson,
    trainingAccess,
    isBusy: loadout.isChanging,
  });
  return (
    <JutsuDetails
      {...details}
      offer={offer}
      // The lesson points at this button only for the jutsu it teaches.
      trainButtonId={
        lesson.isOn && jutsu.id === lesson.jutsuId
          ? "tutorial-traininggrounds-trainJutsu-proceed"
          : undefined
      }
    />
  );
}

function TopButton({ className, ...props }: ButtonProps) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn(
        "text-foreground h-[44px] w-[44px] shrink-0 rounded-[12px]",
        className,
      )}
      {...props}
    />
  );
}

/** The details of another jutsu cover the one the lesson teaches. */
const getCloseButtonId = (
  { isOn, jutsuId }: Pick<JutsuLesson, "isOn" | "jutsuId">,
  openId: string | null,
) => (isOn && openId !== jutsuId ? "tutorial-jutsu-close" : undefined);

/** Why the opened jutsu cannot be used now, also one that is in no list. */
export const getJutsuLock = (
  jutsu: Jutsu,
  userData: NonNullable<UserWithRelations>,
  userItems: UserItemWithItem[],
) =>
  findJutsuRequirementFailure(jutsu, userData, {
    userItems,
    // The profile also holds hidden activated skills, which still satisfy use gates.
    userSkills: userData.userSkills,
  });

/** How far a finger has to go sideways. */
const SWIPE_PX = 70;

/** From when on what only one jutsu has is read, as steps can follow each other quickly. */
const STAY_MS = 300;

/** What the dialog itself gives the details. */
type SharedProps = "hasStayed" | "isMoreOpen" | "onMoreChange" | "headingRef";

type ContentProps = Omit<
  React.ComponentProps<typeof JutsuDetails>,
  "offer" | "trainButtonId"
> & {
  trainingAccess: JutsuTrainingPlace;
  access: JutsuTrainingAccess | undefined;
  lesson: JutsuLesson;
};
