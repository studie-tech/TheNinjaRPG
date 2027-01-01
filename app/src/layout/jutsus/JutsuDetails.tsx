"use client";

import {
  ArrowLeftRight,
  Check,
  Clock,
  GraduationCap,
  Keyboard,
  Lock,
  TriangleAlert,
  X,
} from "lucide-react";
import type React from "react";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import {
  ELITE_JONIN_JUTSU_TRAIN_TIME_MULTIPLIER,
  JUTSU_LEVEL_CAP,
  MAX_JUTSU_TRAIN_TIME_MS,
} from "@/drizzle/constants";
import type { Jutsu, UserJutsuWithRelations } from "@/drizzle/schema";
import { useLocalStorage } from "@/hooks/localstorage";
import type { JutsuActions } from "@/hooks/useJutsuActions";
import type { JutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import type { JutsuTraining } from "@/hooks/useJutsuTraining";
import type { JutsuTrainingOffer } from "@/hooks/useJutsuTrainingOffer";
import Image from "@/layout/Image";
import ItemWithEffects from "@/layout/ItemWithEffects";
import { CardActionButton } from "@/layout/items/CardAction";
import { SHEET_END, THIN_SCROLL } from "@/layout/items/controls";
import type { JutsuDetailsAction } from "@/layout/jutsus/JutsuContextMenu";
import { JutsuEffects, JutsuUse } from "@/layout/jutsus/JutsuEffects";
import { JutsuEquipButton } from "@/layout/jutsus/JutsuEquipButton";
import { JutsuEvolveDialog } from "@/layout/jutsus/JutsuEvolveDialog";
import { JutsuForgetDialog } from "@/layout/jutsus/JutsuForgetDialog";
import { JutsuNotices } from "@/layout/jutsus/JutsuNotices";
import {
  JutsuRemoveReskinDialog,
  JutsuReskinDialog,
} from "@/layout/jutsus/JutsuReskinDialog";
import {
  JutsuTrainingBar,
  JutsuTrainingFoot,
} from "@/layout/jutsus/JutsuTrainingPanel";
import {
  JutsuTransferDialog,
  type JutsuTransferHistory,
} from "@/layout/jutsus/JutsuTransferDialog";
import Link from "@/layout/Link";
import { getPreferredDamageElement } from "@/libs/combat/elementalDamage";
import {
  getJutsuDetailRows,
  getJutsuEffectFacts,
  getJutsuKind,
  getJutsuTrainingGain,
} from "@/libs/jutsuDetails";
import { getJutsuMaxLevel, getJutsuXpToLevel } from "@/libs/jutsuProgression";
import type { JutsuRequirementFailure } from "@/libs/jutsuRequirements";
import { canGiveJutsuLevels } from "@/libs/jutsuTransfer";
import { cn } from "@/libs/shadui";
import type { UserWithRelations } from "@/routers/profile";
import { isFocusLost } from "@/utils/dom";
import { parseHtml } from "@/utils/parse";
import {
  canChangeContent,
  canTransferJutsu,
  getContentRole,
} from "@/utils/permissions";
import { formatAmount } from "@/utils/string";

/**
 * One jutsu in full, inside its dialog: what it is and does, and at the foot what can be done
 * with it. Lists for training offer that alone; elsewhere it opens over the other buttons,
 * and only then the values of the next level show. One that is not learned can only be
 * learned; once it is, the same details go on with the rest. Mount it with the jutsu's id as
 * its key, so an open dialog or draft never passes on to another.
 */
export function JutsuDetails({
  jutsu,
  userJutsu,
  offer,
  refusal,
  training,
  trainButtonId,
  userJutsus,
  userData,
  serverNow,
  lock,
  loadout,
  isLoadoutUnavailable,
  canMove,
  isTraining,
  hasLoadout,
  startsWith: askedAction,
  actions,
  usedReskins,
  hasReskinRecord,
  transferHistory,
  onAskPlace,
  onSetKey,
  hasStayed,
  headingRef,
}: JutsuDetailsProps) {
  const jutsuId = jutsu.id;
  const activeReskin = userJutsu?.activeReskin;
  const isOnlyTraining = isTraining || !userJutsu;
  const { data: evolutions } = api.jutsu.getEvolutions.useQuery(
    { jutsuId },
    { enabled: hasStayed },
  );
  const { level, from, to } = offer;
  // The dialogs read it as they mount; one that mounts later was not asked for.
  const [startsWith, setStartsWith] = useState(askedAction);
  useEffect(() => setStartsWith(undefined), []);
  // A reskin that is made or removed swaps the button its dialog came from for another.
  const hasReskin = !!activeReskin;
  const hadReskin = useRef(hasReskin);
  useEffect(() => {
    if (hadReskin.current === hasReskin) return;
    hadReskin.current = hasReskin;
    if (isFocusLost()) headingRef.current?.focus({ preventScroll: true });
  }, [hasReskin, headingRef]);

  const [isBarAsked, setIsBarAsked] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const trainRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const barId = useId();
  const canOpenBar = offer.isOffered && !isOnlyTraining;
  const isBarOpen = isBarAsked && canOpenBar;
  if (isBarAsked && !canOpenBar) setIsBarAsked(false);
  const toggleBar = () => {
    offer.setLevels(1);
    setHasStarted(false);
    setIsBarAsked(!isBarOpen);
    // What it changes stands at the top.
    if (!isBarOpen && bodyRef.current) bodyRef.current.scrollTop = 0;
  };
  // The bar takes the focus with it when it goes.
  const wasBarOpen = useRef(false);
  useEffect(() => {
    const hasClosed = wasBarOpen.current && !isBarOpen;
    wasBarOpen.current = isBarOpen;
    if (
      hasClosed &&
      (isFocusLost() || barRef.current?.contains(document.activeElement))
    )
      (trainRef.current ?? headingRef.current)?.focus({ preventScroll: true });
  }, [isBarOpen, headingRef]);

  // The first level is learned for what the jutsu does, every further one for more of it.
  const isTrainable = userJutsu
    ? level < JUTSU_LEVEL_CAP
    : offer.isOffered && (offer.toLevel ?? 0) > 1;
  const trainingGain = getJutsuTrainingGain(jutsu);
  const shownLevel = offer.isOffered && (isOnlyTraining || isBarOpen) ? to : null;
  const isBusy = loadout.isChanging;
  const { outcome } = training;
  const { feedback } = actions;
  const isLoadoutMissing = hasLoadout && isLoadoutUnavailable && !isBarOpen;
  const hasNotices = !!refusal || isLoadoutMissing || !!feedback;
  // One place at a time: the bar covers the foot.
  const notices = (
    <JutsuNotices
      messages={[
        refusal,
        isLoadoutMissing && "Your loadout could not be read. Reload the page.",
      ]}
      feedback={feedback}
      isOnDark={isBarOpen}
    />
  );
  return (
    <>
      <div
        ref={bodyRef}
        className={cn(
          "relative min-h-[130px] flex-1 overflow-y-auto px-[16px] sm:px-[20px]",
          THIN_SCROLL,
          "md:grid md:grid-cols-2 md:items-start md:gap-x-[28px]",
        )}
      >
        <div className="@container">
          <div className="mb-[12px] flex min-h-[calc(146px*var(--font-scale,1))] items-center gap-[16px] pt-[4px]">
            <Image
              src={jutsu.image}
              alt=""
              width={128}
              height={128}
              className={cn(
                "h-[104px] w-[104px] shrink-0 rounded-[15px] object-cover shadow-sm",
                lock && "grayscale",
              )}
            />
            <div className="min-w-0 flex-1">
              <DialogTitle
                ref={headingRef}
                tabIndex={-1}
                className="text-foreground text-scaled-20/23 font-bold tracking-normal break-words outline-none"
              >
                {jutsu.name}
              </DialogTitle>
              <p className="text-muted-foreground text-scaled-14/18 mt-[4px]">
                {getJutsuKind(jutsu)}
                {activeReskin && ", reskinned"}
              </p>
              <Progress
                jutsu={jutsu}
                userJutsu={userJutsu}
                level={level}
                training={training}
                isFresh={hasStarted}
              >
                {canOpenBar && (
                  <Button
                    ref={trainRef}
                    id={isBarOpen ? undefined : trainButtonId}
                    variant={isBarOpen ? "default" : "outline"}
                    aria-expanded={isBarOpen}
                    aria-controls={barId}
                    onClick={toggleBar}
                    className={cn(
                      "text-scaled-14 h-[44px] shrink-0 gap-[7px] rounded-[12px] px-[14px] font-bold",
                      isBarOpen ? "border-primary border" : "bg-card",
                    )}
                  >
                    {isBarOpen ? (
                      <X className="h-[17px] w-[17px]" aria-hidden />
                    ) : (
                      <GraduationCap className="h-[17px] w-[17px]" aria-hidden />
                    )}
                    Train
                  </Button>
                )}
              </Progress>
            </div>
          </div>

          {lock && (
            <Note icon={Lock} title="You cannot use it now">
              {lock.warning}
            </Note>
          )}
          {isTrainable && trainingGain !== "better" && (
            <Note icon={TriangleAlert} title="Training won't make it stronger">
              {trainingGain === "same"
                ? "It is the same at every level."
                : "Higher levels only make its drawback stronger."}
            </Note>
          )}

          <JutsuEffects jutsu={jutsu} from={from} to={shownLevel} isFresh={isBarOpen} />
          <JutsuUse jutsu={jutsu} from={from} to={shownLevel} isFresh={isBarOpen} />
        </div>
        <AllDetails
          jutsu={jutsu}
          userJutsu={userJutsu}
          level={from}
          userData={userData}
          evolutions={evolutions?.map(({ name }) => name) ?? []}
          canReskinAgain={!!userJutsu && hasReskinRecord && !activeReskin}
          hasStayed={hasStayed}
        />
      </div>

      {/* The window's own status line is hidden behind the dialog. */}
      <p role="status" className="sr-only">
        {outcome?.success && outcome.jutsuId === jutsuId
          ? outcome.message
          : loadout.done}
      </p>

      {isOnlyTraining ? (
        (offer.isOffered || hasNotices) && (
          <div className={FOOT}>
            {notices}
            {offer.isOffered && (
              <JutsuTrainingFoot
                id={trainButtonId}
                offer={offer}
                headingRef={headingRef}
              />
            )}
          </div>
        )
      ) : (
        <div className="grid shrink-0 overflow-hidden">
          <div
            inert={isBarOpen}
            aria-hidden={isBarOpen}
            className={cn(FOOT, "[grid-area:1/1]", isBarOpen && "invisible")}
          >
            {!isBarOpen && notices}
            {/* Read a moment later than the rest, they stand above it: the foot grows upward,
                so no button moves under a finger, unless the screen is so low that the whole
                dialog scrolls. The open bar needs no room for them. */}
            {!isBarOpen && !!evolutions?.length && (
              <fieldset aria-label="Evolutions" className={ACTION_ROW}>
                {evolutions.map((evolution) => (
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
            <fieldset aria-label="Actions" className={ACTION_ROW}>
              {hasLoadout && userJutsu.equipped && canMove && (
                <CardActionButton
                  icon={ArrowLeftRight}
                  label="Move"
                  disabled={!loadout.isReady || isBusy}
                  onClick={onAskPlace}
                />
              )}
              {/* Battle keys belong to the loadout, and need a mouse or keyboard to use. */}
              {hasLoadout && userJutsu.equipped && (
                <CardActionButton
                  icon={Keyboard}
                  label="Key"
                  onClick={onSetKey}
                  className="not-any-pointer-fine:hidden"
                />
              )}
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
              <JutsuForgetDialog
                userJutsu={userJutsu}
                forget={actions.forget}
                startsOpen={startsWith === "forget"}
                isDisabled={isBusy}
              />
            </fieldset>
            {hasLoadout && (
              <JutsuEquipButton
                userJutsu={userJutsu}
                lock={lock}
                loadout={loadout}
                onAskPlace={onAskPlace}
                headingRef={headingRef}
              />
            )}
          </div>
          {offer.isOffered && (
            <JutsuTrainingBar
              ref={barRef}
              htmlId={barId}
              id={trainButtonId}
              offer={offer}
              notices={isBarOpen && notices}
              headingRef={headingRef}
              isOpen={isBarOpen}
              onClose={toggleBar}
              onStarted={() => {
                setIsBarAsked(false);
                setHasStarted(true);
              }}
            />
          )}
        </div>
      )}
    </>
  );
}

/** The level reached, how far the next one is and when training brings more. */
function Progress({
  jutsu,
  userJutsu,
  level,
  training,
  isFresh,
  children,
}: {
  jutsu: Jutsu;
  userJutsu: UserJutsuWithRelations | undefined;
  level: number;
  training: JutsuTraining;
  /** A training of it has just been started here. */
  isFresh: boolean;
  /** Stands at the right. */
  children: React.ReactNode;
}) {
  const isMaxed = level >= getJutsuMaxLevel(jutsu);
  const { reached, needed } = getExperience(jutsu, userJutsu, level);
  // Its levels train one after another, so the last one says what all of them bring.
  const goal = [training.running, ...training.waiting]
    .filter((job) => job?.jutsuId === jutsu.id)
    .at(-1);
  if (!userJutsu && !goal) return null;
  return (
    // As high as with the line of a waiting level, so the name never moves for it.
    <div className="mt-[8px] flex min-h-[calc(56px*var(--font-scale,1))] items-center gap-[14px]">
      <div className="min-w-0 flex-1">
        {userJutsu && (
          <>
            <p className="flex flex-wrap items-center gap-x-[9px]">
              <b className="text-scaled-15/22">Level {level}</b>
              {isMaxed ? (
                <span className="text-scaled-13/20 rounded-full bg-linear-135 from-amber-200 to-amber-500 px-[10px] font-bold text-amber-950 ring-1 ring-amber-600 ring-inset">
                  Max
                </span>
              ) : (
                level >= JUTSU_LEVEL_CAP && (
                  <span className="text-success text-scaled-14/20 ml-auto flex items-center gap-[4px] font-bold">
                    <Check className="h-[16px] w-[16px]" aria-hidden />
                    Fully trained
                  </span>
                )
              )}
            </p>
            <div
              className="bg-muted-foreground/25 mt-[6px] h-[6px] overflow-hidden rounded-full"
              aria-hidden
            >
              <span
                className={cn(
                  "block h-full rounded-full",
                  isMaxed ? "bg-linear-to-r from-amber-200 to-amber-500" : "bg-link",
                )}
                style={{ width: `${isMaxed ? 100 : (reached / needed) * 100}%` }}
              />
            </div>
          </>
        )}
        {goal && (
          <p
            key={goal.level}
            className={cn(
              "text-muted-foreground text-scaled-13/16 mt-[6px] flex w-max max-w-full items-center gap-[5px] rounded-[4px] tabular-nums",
              isFresh && "motion-safe:animate-[jutsu-fresh_1.5s_ease-out]",
            )}
          >
            <Clock className="h-[14px] w-[14px] shrink-0" aria-hidden />
            <span>
              <span className="sr-only">
                {goal === training.running ? "In training" : "Waiting for training"},
                level{" "}
              </span>
              {goal.level} at {goal.doneAt}
            </span>
          </p>
        )}
      </div>
      {children}
    </div>
  );
}

/** A yellow box above the effects. */
function Note({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Lock;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <p className="border-warning/50 bg-warning/10 text-scaled-13/17 mb-[12px] flex items-center gap-[11px] rounded-[11px] border px-[12px] py-[9px]">
      <Icon className="text-warning h-[19px] w-[19px] shrink-0" aria-hidden />
      <span>
        <b className="text-scaled-14/18 block">{title}</b>
        {children}
      </span>
    </p>
  );
}

/**
 * What players who know the game look up: its description, the finer points of its effects,
 * its class and what it asks for. It stands after the plain words, never behind a press.
 */
function AllDetails({
  jutsu,
  userJutsu,
  level,
  userData,
  evolutions,
  canReskinAgain,
  hasStayed,
}: {
  jutsu: Jutsu;
  userJutsu: UserJutsuWithRelations | undefined;
  level: number;
  userData: NonNullable<UserWithRelations>;
  evolutions: string[];
  /** A reskin of it was made before and is not in use. */
  canReskinAgain: boolean;
  /** The player has stopped at it; names that only some jutsu need are read from then on. */
  hasStayed: boolean;
}) {
  const headingId = useId();
  const switchId = useId();
  const [isClassic, setIsClassic] = useLocalStorage("jutsuClassicDetails", false);
  const bloodlines = api.bloodline.getAllNames.useQuery(undefined, {
    enabled: hasStayed && !!jutsu.bloodlineId,
  });
  const skills = api.skillTree.getAllNames.useQuery(undefined, {
    enabled: hasStayed && !!jutsu.requiredSkillId,
  });
  const nameOf = (
    names: { data?: { id: string; name: string }[]; isPending: boolean },
    id: string | null,
  ) => (names.isPending ? "…" : names.data?.find((row) => row.id === id)?.name);
  const { reached, needed } = getExperience(jutsu, userJutsu, level);
  const rows = [
    ...getJutsuDetailRows(jutsu, {
      isOutlaw: userData.isOutlaw,
      bloodline: nameOf(bloodlines, jutsu.bloodlineId),
      skill: nameOf(skills, jutsu.requiredSkillId),
      evolutions,
    }),
  ];
  if (canChangeContent(getContentRole(userData)))
    rows.push({ label: "Hidden", value: jutsu.hidden ? "Yes" : "No" });
  const experience = userJutsu && (
    <DetailRow
      label="Experience"
      value={
        level >= getJutsuMaxLevel(jutsu)
          ? "Highest level"
          : `${formatAmount(reached)} of ${formatAmount(needed)} XP`
      }
    />
  );
  const eliteHours =
    (MAX_JUTSU_TRAIN_TIME_MS * ELITE_JONIN_JUTSU_TRAIN_TIME_MULTIPLIER) / 3_600_000;
  return (
    <section
      aria-labelledby={headingId}
      className="border-input/60 text-scaled-14/19 flex flex-col gap-[10px] border-t pb-[16px] md:border-t-0"
    >
      <div className="-mb-[6px] flex flex-wrap items-center gap-x-[16px]">
        <h3 id={headingId} className="mr-auto font-bold">
          All details
        </h3>
        <div className="text-muted-foreground -mr-[10px] flex items-center">
          <label htmlFor={switchId} className="cursor-pointer py-[12px]">
            Classic view
          </label>
          <Switch
            id={switchId}
            touchTarget
            checked={isClassic}
            onCheckedChange={setIsClassic}
          />
        </div>
        <Link
          href={`/manual/jutsu/statistics/${jutsu.id}`}
          className="text-link py-[12px] font-semibold underline underline-offset-2"
        >
          Statistics <span className="sr-only">of this jutsu</span>
        </Link>
      </div>
      {canReskinAgain && (
        <p>You have made a reskin for it before. You can create a new one for free.</p>
      )}
      {jutsu.requiredRank === "ELITE JONIN" && (
        <p className="text-muted-foreground">
          Elite Jonin jutsu take {ELITE_JONIN_JUTSU_TRAIN_TIME_MULTIPLIER}× as long to
          train, up to {eliteHours} hours per level. Training Grounds cap: level{" "}
          {JUTSU_LEVEL_CAP}.
        </p>
      )}
      {isClassic ? (
        <>
          {experience && <dl>{experience}</dl>}
          <ItemWithEffects item={jutsu} evolutions={evolutions} hideImage />
        </>
      ) : (
        <>
          <div data-reading-text className="italic">
            {parseHtml(jutsu.description)}
          </div>
          <ul className="flex flex-col gap-[8px] empty:hidden">
            {getJutsuEffectFacts(jutsu, level, getPreferredDamageElement(userData)).map(
              ({ key, title, text, flags }) => (
                <li key={key}>
                  <b className="block">{title}</b>
                  <span className="text-muted-foreground block empty:hidden">
                    {text}
                  </span>
                  <span className="text-muted-foreground flex flex-wrap gap-x-[12px]">
                    {flags.map(({ label, isOn }) => (
                      <span key={label}>
                        {label}:{" "}
                        <b className="text-foreground">{isOn ? "Yes" : "No"}</b>
                      </span>
                    ))}
                  </span>
                </li>
              ),
            )}
          </ul>
          <dl>
            {experience}
            {rows.map((row) => (
              <DetailRow key={row.label} {...row} />
            ))}
          </dl>
        </>
      )}
    </section>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-input/60 flex items-baseline justify-between gap-[8px] border-t py-[5px] md:py-[2px]">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-bold">{value}</dd>
    </div>
  );
}

/** The experience toward the next level and how much that takes. */
const getExperience = (
  jutsu: Jutsu,
  userJutsu: UserJutsuWithRelations | undefined,
  level: number,
) => {
  const needed = getJutsuXpToLevel(jutsu, level);
  return { needed, reached: Math.min(userJutsu?.experience ?? 0, needed) };
};

/** What stands at the foot: it keeps its place at the dialog's end and grows upward. */
const FOOT = cn(
  "border-input/60 bg-card flex shrink-0 flex-col justify-end gap-[9px] border-t px-[16px] pt-[10px]",
  SHEET_END,
);

/** The other actions in one row, icon over word, on a tint of the theme's own colour. */
const ACTION_ROW =
  "grid grid-cols-[repeat(auto-fit,minmax(calc(50px*var(--font-scale,1)),1fr))] gap-[7px] [&>button]:min-h-[54px] [&>button]:border-0 [&>button]:bg-primary/15 [&>button]:shadow-none [&>button:hover]:bg-primary/25 dark:[&>button]:bg-foreground/10 dark:[&>button:hover]:bg-foreground/20";

interface JutsuDetailsProps {
  jutsu: Jutsu;
  /** The owned one; undefined while it is not learned. */
  userJutsu: UserJutsuWithRelations | undefined;
  /** What training it further takes. */
  offer: JutsuTrainingOffer;
  /** Why the last action was refused, naming its jutsu if that is another one. */
  refusal: string | null;
  training: JutsuTraining;
  /** What the lesson points at. */
  trainButtonId: string | undefined;
  /** Every owned jutsu, whatever the list's filter. */
  userJutsus: UserJutsuWithRelations[];
  userData: NonNullable<UserWithRelations>;
  /** The server's clock in epoch ms. */
  serverNow: number;
  lock: JutsuRequirementFailure | undefined;
  loadout: JutsuLoadoutControl;
  /** The active loadout could not be read. */
  isLoadoutUnavailable: boolean;
  /** There is another place in the loadout to move it to. */
  canMove: boolean;
  /** Opened in a list for training, where that is the one thing to do. */
  isTraining: boolean;
  /** Whether it can be equipped here. */
  hasLoadout: boolean;
  /** A dialog it opens with. */
  startsWith: JutsuDetailsAction | undefined;
  actions: JutsuActions;
  usedReskins: number;
  hasReskinRecord: boolean;
  transferHistory: JutsuTransferHistory;
  /** Asks which place it takes, at the slots. */
  onAskPlace: () => void;
  /** Asks for the jutsu's battle key. */
  onSetKey: () => void;
  /** The player looks at it, and is not on the way past it to another one. */
  hasStayed: boolean;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}
