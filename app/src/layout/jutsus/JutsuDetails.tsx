"use client";

import {
  ArrowLeftRight,
  ChevronDown,
  Info,
  Keyboard,
  Lock,
  Star,
  X,
} from "lucide-react";
import type React from "react";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import type { Jutsu, UserJutsuWithRelations } from "@/drizzle/schema";
import { canFavoriteJutsu, type useFavoriteJutsu } from "@/hooks/useFavoriteJutsu";
import type { JutsuActions } from "@/hooks/useJutsuActions";
import type { JutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import type { JutsuPlaceChoice } from "@/hooks/useJutsuPlaceChoice";
import type { JutsuTraining } from "@/hooks/useJutsuTraining";
import type { JutsuTrainingOffer } from "@/hooks/useJutsuTrainingOffer";
import ElementImage from "@/layout/ElementImage";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import Image from "@/layout/Image";
import { CardActionButton } from "@/layout/items/CardAction";
import { THIN_SCROLL } from "@/layout/items/controls";
import type { JutsuDetailsAction } from "@/layout/jutsus/JutsuContextMenu";
import { JutsuEffects, JutsuUse } from "@/layout/jutsus/JutsuEffects";
import { JutsuEquipButton } from "@/layout/jutsus/JutsuEquipButton";
import { JutsuEvolveDialog } from "@/layout/jutsus/JutsuEvolveDialog";
import { JutsuForgetDialog } from "@/layout/jutsus/JutsuForgetDialog";
import {
  JutsuRemoveReskinDialog,
  JutsuReskinDialog,
} from "@/layout/jutsus/JutsuReskinDialog";
import {
  JutsuTrainButton,
  JutsuTrainingJobs,
  JutsuTrainingNotes,
} from "@/layout/jutsus/JutsuTrainingPanel";
import {
  JutsuTransferDialog,
  type JutsuTransferHistory,
} from "@/layout/jutsus/JutsuTransferDialog";
import Link from "@/layout/Link";
import { getPreferredDamageElement } from "@/libs/combat/elementalDamage";
import { getJutsuElements } from "@/libs/jutsu";
import {
  getJutsuDetailRows,
  getJutsuEffectFacts,
  getJutsuKind,
} from "@/libs/jutsuDetails";
import { getJutsuMaxLevel, getJutsuXpToLevel } from "@/libs/jutsuProgression";
import type { JutsuRequirementFailure } from "@/libs/jutsuRequirements";
import { canGiveJutsuLevels } from "@/libs/jutsuTransfer";
import { cn } from "@/libs/shadui";
import type { UserWithRelations } from "@/routers/profile";
import { parseHtml } from "@/utils/parse";
import {
  canChangeContent,
  canTransferJutsu,
  getContentRole,
} from "@/utils/permissions";
import { formatAmount } from "@/utils/string";

/**
 * One jutsu in full, beside the list or over it in narrow windows: what it is and does now
 * and at the next level, its training, then everything that can be done with it. One that is
 * not learned can only be learned; once it is, the same details go on with the rest. Mount
 * it with the jutsu's id as its key, so an open dialog or draft never passes on to another.
 */
export function JutsuDetails({
  jutsu,
  userJutsu,
  offer,
  training,
  trainButtonId,
  closeButtonId,
  userJutsus,
  userData,
  serverNow,
  lock,
  favorites,
  loadout,
  isLoadoutUnavailable,
  choice,
  isTraining,
  hasLoadout,
  startsWith: askedAction,
  actions,
  usedReskins,
  hasReskinRecord,
  transferHistory,
  onSetKey,
  onClose,
  headingRef,
}: JutsuDetailsProps) {
  const jutsuId = jutsu.id;
  const equipped = !!userJutsu?.equipped;
  const activeReskin = userJutsu?.activeReskin;
  const { data: evolutions } = api.jutsu.getEvolutions.useQuery({ jutsuId });
  const {
    level,
    compared: { from, to },
  } = offer;
  // The dialogs read it as they mount; one that mounts later was not asked for.
  const [startsWith, setStartsWith] = useState(askedAction);
  useEffect(() => setStartsWith(undefined), []);
  // A reskin that is made or removed swaps the button its dialog came from for another.
  const hasReskin = !!activeReskin;
  const hadReskin = useRef(hasReskin);
  useEffect(() => {
    if (hadReskin.current === hasReskin) return;
    hadReskin.current = hasReskin;
    if (document.activeElement === document.body)
      headingRef.current?.focus({ preventScroll: true });
  }, [hasReskin, headingRef]);
  const maxLevel = getJutsuMaxLevel(jutsu);
  const [isMaxShown, setIsMaxShown] = useState(false);
  // Learning ends at the first level, so only the highest one is above it.
  const comparableLevels = [...new Set([to ?? maxLevel, maxLevel])].filter(
    (entry) => entry > from,
  );
  const shownLevel =
    (isMaxShown ? comparableLevels.at(-1) : comparableLevels[0]) ?? null;
  const [element] = getJutsuElements(jutsu);
  const isFavorite = !!favorites.favoriteJutsuIds?.includes(jutsuId);
  // Another change of the loadout or a jutsu is being saved.
  const isBusy = loadout.isChanging;
  const refusal =
    // While a place is chosen the bar says it, where the player looks.
    loadout.refusal?.change.jutsuId === jutsuId && !choice.row
      ? loadout.refusal.message
      : hasLoadout &&
        isLoadoutUnavailable &&
        "Your loadout could not be read. Reload the page.";
  const feedback = actions.evolved ?? actions.feedback;
  const { outcome } = training;
  const trainingRefusal =
    outcome && !outcome.success && outcome.jutsuId === jutsuId && outcome.message;
  const hasActions = (!!userJutsu && hasLoadout) || offer.isOffered;
  return (
    <section aria-label={jutsu.name} data-jutsu-details className={JUTSU_DETAILS_PANE}>
      <div className="bg-muted/50 flex min-h-full flex-col gap-[12px] p-[12px]">
        <div className="flex gap-[12px]">
          <span className="relative block h-[112px] w-[112px] shrink-0 overflow-hidden rounded-[12px] shadow-sm @min-[760px]:h-[124px] @min-[760px]:w-[124px]">
            <Image
              src={jutsu.image}
              alt=""
              width={128}
              height={128}
              className={cn("h-full w-full object-cover", lock && "grayscale")}
            />
            {element && (
              <span className="absolute top-[4px] left-[4px] drop-shadow">
                <ElementImage
                  element={element}
                  decorative
                  className="h-[24px] w-[24px]"
                />
              </span>
            )}
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="-mt-[8px] -mr-[8px] flex justify-end">
              {canFavoriteJutsu(jutsu) && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Favorite"
                  aria-pressed={isFavorite}
                  aria-busy={favorites.isSaving}
                  aria-disabled={favorites.isSaving}
                  disabled={!favorites.favoriteJutsuIds}
                  onClick={() => favorites.toggleFavorite(jutsuId)}
                  className="text-foreground h-[32px] w-[36px] rounded-[10px] aria-disabled:cursor-default aria-disabled:opacity-50 pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
                >
                  <Star
                    className={cn(
                      "h-[19px] w-[19px]",
                      isFavorite && "fill-amber-400 text-amber-700 dark:text-amber-400",
                    )}
                    aria-hidden
                  />
                </Button>
              )}
              <Button
                id={closeButtonId}
                variant="ghost"
                size="icon"
                aria-label="Close"
                onClick={onClose}
                className="text-foreground h-[32px] w-[36px] rounded-[10px] pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
              >
                <X className="h-[20px] w-[20px]" aria-hidden />
              </Button>
            </div>
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="text-foreground text-scaled-17/20 font-bold break-words outline-none"
            >
              {jutsu.name}
            </h2>
            <p className="text-muted-foreground text-scaled-13/17 mt-[2px]">
              {getJutsuKind(jutsu)}
              {activeReskin && ", reskinned"}
            </p>
            {userJutsu && (
              <LevelBar
                level={level}
                maxLevel={maxLevel}
                experience={userJutsu.experience}
                neededExperience={getJutsuXpToLevel(jutsu, level)}
              />
            )}
          </div>
        </div>

        {lock && (
          <p className="border-warning/50 bg-warning/10 text-scaled-13/17 flex items-start gap-[8px] rounded-[11px] border px-[10px] py-[8px]">
            <Lock
              className="text-warning mt-[1px] h-[15px] w-[15px] shrink-0"
              aria-hidden
            />
            <span>
              <b className="text-warning block">You cannot use it now</b>
              {lock.warning}
            </span>
          </p>
        )}

        <JutsuTrainingJobs
          jutsu={jutsu}
          training={training}
          isBusy={isBusy}
          headingRef={headingRef}
        />

        {(hasActions || trainingRefusal) && (
          <div className="flex flex-col gap-[6px]">
            <div className="flex gap-[8px] empty:hidden">
              {userJutsu && hasLoadout && (
                <JutsuEquipButton
                  userJutsu={userJutsu}
                  lock={lock}
                  loadout={loadout}
                  choice={choice}
                  isMain={!isTraining}
                  headingRef={headingRef}
                />
              )}
              {offer.isOffered && (
                <JutsuTrainButton
                  id={trainButtonId}
                  jutsuId={jutsuId}
                  offer={offer}
                  training={training}
                  isMain={isTraining || !userJutsu}
                  headingRef={headingRef}
                />
              )}
            </div>
            {[refusal, trainingRefusal].map(
              (message) =>
                message && (
                  <p
                    key={message}
                    role="alert"
                    className="text-destructive text-scaled-13/17 font-semibold dark:text-red-400"
                  >
                    {message}
                  </p>
                ),
            )}
            {offer.isOffered && <JutsuTrainingNotes jutsu={jutsu} offer={offer} />}
          </div>
        )}

        <JutsuEffects
          jutsu={jutsu}
          from={from}
          to={shownLevel}
          levels={comparableLevels}
          onCompare={(next) => setIsMaxShown(next === maxLevel)}
        />
        <JutsuUse jutsu={jutsu} from={from} to={shownLevel} />

        <div
          data-reading-text
          className="border-input/60 text-muted-foreground text-scaled-13/18 border-l-[3px] pl-[10px] italic"
        >
          {parseHtml(jutsu.description)}
        </div>

        {feedback && <FeedbackAlert feedback={feedback} foreground />}
        {userJutsu && hasReskinRecord && !activeReskin && (
          <p className="text-muted-foreground text-scaled-12/16 flex items-start gap-[6px]">
            <Info className="mt-[1px] h-[14px] w-[14px] shrink-0" aria-hidden />
            This jutsu has been previously reskinned. You can create a new reskin for
            free.
          </p>
        )}
        {userJutsu && (
          <fieldset
            aria-label="Actions"
            className="grid grid-cols-[repeat(auto-fit,minmax(calc(64px*var(--font-scale,1)),1fr))] gap-[6px]"
          >
            {canGiveJutsuLevels(userJutsu) && (
              <JutsuTransferDialog
                userJutsu={userJutsu}
                userJutsus={userJutsus}
                serverNow={serverNow}
                queuedJutsuIds={new Set(training.waiting.map((job) => job.jutsuId))}
                history={transferHistory}
                headingRef={headingRef}
                reputation={userData.reputationPoints}
                isFree={canTransferJutsu(userData)}
                transferLevel={actions.transferLevel}
                startsOpen={startsWith === "transfer"}
                isDisabled={isBusy}
              />
            )}
            {activeReskin ? (
              <JutsuRemoveReskinDialog
                userJutsuId={userJutsu.id}
                removeReskin={actions.removeReskin}
                isDisabled={isBusy}
              />
            ) : (
              <JutsuReskinDialog
                userJutsu={userJutsu}
                userData={userData}
                usedReskins={usedReskins}
                hasRecord={hasReskinRecord}
                reskin={actions.reskin}
                startsOpen={startsWith === "reskin"}
                isDisabled={isBusy}
              />
            )}
            {hasLoadout && equipped && choice.canAsk && (
              <CardActionButton
                icon={ArrowLeftRight}
                label="Change place"
                data-jutsu-choice-start=""
                aria-pressed={!!choice.row}
                disabled={!loadout.isReady || isBusy}
                onClick={() => (choice.row ? choice.cancel() : choice.start())}
              />
            )}
            {/* Battle keys belong to the loadout, and need a mouse or keyboard to use. */}
            {hasLoadout && equipped && (
              <CardActionButton
                icon={Keyboard}
                label="Set key"
                onClick={onSetKey}
                className="not-any-pointer-fine:hidden"
              />
            )}
            <JutsuForgetDialog
              userJutsu={userJutsu}
              forget={actions.forget}
              startsOpen={startsWith === "forget"}
              isDisabled={isBusy}
            />
            {evolutions?.map((evolution) => (
              <JutsuEvolveDialog
                key={evolution.id}
                userJutsu={userJutsu}
                level={level}
                evolution={evolution}
                userData={userData}
                evolve={actions.evolve}
                isDisabled={isBusy}
              />
            ))}
          </fieldset>
        )}

        <MoreAboutJutsu
          jutsu={jutsu}
          level={from}
          userData={userData}
          evolutions={evolutions?.map(({ name }) => name) ?? []}
        />
      </div>
    </section>
  );
}

/** The level reached and how far the next one is. */
function LevelBar({
  level,
  maxLevel,
  experience,
  neededExperience,
}: {
  level: number;
  maxLevel: number;
  experience: number;
  neededExperience: number;
}) {
  const isMaxed = level >= maxLevel;
  const reached = Math.min(experience, neededExperience);
  return (
    <div className="text-scaled-12/16 mt-auto pt-[6px]">
      <p className="flex flex-wrap items-baseline justify-between gap-x-[8px] tabular-nums">
        <span>
          <b className="text-scaled-14/18">Level {level}</b>
          <span className="text-muted-foreground"> of {maxLevel}</span>
        </span>
        <span className="text-muted-foreground">
          {isMaxed
            ? "Highest level"
            : `${formatAmount(reached)} of ${formatAmount(neededExperience)} XP`}
        </span>
      </p>
      <div
        className="bg-muted-foreground/25 mt-[4px] h-[7px] overflow-hidden rounded-full"
        aria-hidden
      >
        <span
          className={cn(
            "block h-full rounded-full",
            isMaxed ? "bg-success" : "bg-link",
          )}
          style={{ width: `${isMaxed ? 100 : (reached / neededExperience) * 100}%` }}
        />
      </div>
    </div>
  );
}

/** Folded: the finer points of its effects, how the jutsu is classed and what it asks for. */
function MoreAboutJutsu({
  jutsu,
  level,
  userData,
  evolutions,
}: {
  jutsu: Jutsu;
  level: number;
  userData: NonNullable<UserWithRelations>;
  evolutions: string[];
}) {
  const [isOpen, setIsOpen] = useState(false);
  const contentId = useId();
  const { data: bloodlines } = api.bloodline.getAllNames.useQuery(undefined, {
    enabled: isOpen && !!jutsu.bloodlineId,
  });
  const { data: skills } = api.skillTree.getAllNames.useQuery(undefined, {
    enabled: isOpen && !!jutsu.requiredSkillId,
  });
  const nameOf = (
    rows: { id: string; name: string }[] | undefined,
    id: string | null,
  ) => rows?.find((row) => row.id === id)?.name;
  const rows = getJutsuDetailRows(jutsu, {
    isOutlaw: userData.isOutlaw,
    bloodline: nameOf(bloodlines, jutsu.bloodlineId),
    skill: nameOf(skills, jutsu.requiredSkillId),
    evolutions,
  });
  if (canChangeContent(getContentRole(userData)))
    rows.push({ label: "Hidden", value: jutsu.hidden ? "Yes" : "No" });
  return (
    <div className="border-input/60 border-t">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={contentId}
        onClick={() => setIsOpen((open) => !open)}
        className="focus-visible:ring-ring text-scaled-13 flex h-[40px] w-full cursor-pointer items-center justify-between gap-[8px] rounded-[8px] font-bold outline-none focus-visible:ring-2 pointer-coarse:h-[44px]"
      >
        More about it
        <ChevronDown
          className={cn(
            "h-[16px] w-[16px] transition-transform motion-reduce:transition-none",
            isOpen && "rotate-180",
          )}
          aria-hidden
        />
      </button>
      {isOpen && (
        <div id={contentId} className="text-scaled-13/17 flex flex-col gap-[10px]">
          <ul className="flex flex-col gap-[8px]">
            {getJutsuEffectFacts(jutsu, level, getPreferredDamageElement(userData)).map(
              ({ key, title, text }) => (
                <li key={key}>
                  <b className="block">{title}</b>
                  <span className="text-muted-foreground">{text}</span>
                </li>
              ),
            )}
          </ul>
          <dl>
            {rows.map((row) => (
              <DetailRow key={row.label} {...row} />
            ))}
          </dl>
          <Link
            href={`/manual/jutsu/statistics/${jutsu.id}`}
            className="text-link self-start font-semibold underline underline-offset-2"
          >
            Statistics of this jutsu
          </Link>
        </div>
      )}
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-input/60 flex items-baseline justify-between gap-[8px] border-t py-[5px]">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-bold">{value}</dd>
    </div>
  );
}

/** Beside the list; in narrow windows over it, and so opaque. */
export const JUTSU_DETAILS_PANE = cn(
  "bg-card border-input absolute inset-0 z-20 overflow-y-auto @min-[600px]:static @min-[600px]:w-[318px] @min-[600px]:shrink-0 @min-[600px]:border-l @min-[760px]:w-[348px] @min-[900px]:w-[400px]",
  THIN_SCROLL,
);

interface JutsuDetailsProps {
  jutsu: Jutsu;
  /** The owned one; undefined while it is not learned. */
  userJutsu: UserJutsuWithRelations | undefined;
  /** What training it further takes. */
  offer: JutsuTrainingOffer;
  training: JutsuTraining;
  /** Where the lesson leads back to its own jutsu. */
  closeButtonId: string | undefined;
  /** What the lesson points at. */
  trainButtonId: string | undefined;
  /** Every owned jutsu, whatever the list's filter. */
  userJutsus: UserJutsuWithRelations[];
  userData: NonNullable<UserWithRelations>;
  /** The server's clock in epoch ms. */
  serverNow: number;
  lock: JutsuRequirementFailure | undefined;
  favorites: Pick<
    ReturnType<typeof useFavoriteJutsu>,
    "favoriteJutsuIds" | "toggleFavorite" | "isSaving"
  >;
  loadout: JutsuLoadoutControl;
  /** The active loadout could not be read. */
  isLoadoutUnavailable: boolean;
  /** Which place the jutsu takes, asked in the action bar. */
  choice: JutsuPlaceChoice;
  /** Opened in a list for training, where that is the main thing to do. */
  isTraining: boolean;
  /** Whether it can be equipped here. */
  hasLoadout: boolean;
  /** A dialog it opens with. */
  startsWith: JutsuDetailsAction | undefined;
  actions: JutsuActions;
  usedReskins: number;
  hasReskinRecord: boolean;
  transferHistory: JutsuTransferHistory;
  /** Asks for the jutsu's battle key. */
  onSetKey: () => void;
  onClose: () => void;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}
