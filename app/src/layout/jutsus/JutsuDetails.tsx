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
import { useId, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { JUTSU_LEVEL_CAP } from "@/drizzle/constants";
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
import { MAIN_ACTION, THIN_SCROLL } from "@/layout/items/controls";
import { StatTone } from "@/layout/items/StatTone";
import { JutsuEvolveDialog } from "@/layout/jutsus/JutsuEvolveDialog";
import { JutsuForgetDialog } from "@/layout/jutsus/JutsuForgetDialog";
import {
  JutsuRemoveReskinDialog,
  JutsuReskinDialog,
} from "@/layout/jutsus/JutsuReskinDialog";
import {
  JutsuLevelPicker,
  JutsuTrainButton,
  JutsuTrainingJobs,
  JutsuTrainingNotes,
} from "@/layout/jutsus/JutsuTrainingPanel";
import {
  canGiveJutsuLevels,
  JutsuTransferDialog,
} from "@/layout/jutsus/JutsuTransferDialog";
import Link from "@/layout/Link";
import { getPreferredDamageElement } from "@/libs/combat/elementalDamage";
import { getJutsuElements, type getJutsuTransferAllowance } from "@/libs/jutsu";
import {
  getJutsuDetailRows,
  getJutsuEffectTexts,
  getJutsuFacts,
  getJutsuKind,
} from "@/libs/jutsuDetails";
import { compareJutsuLevels } from "@/libs/jutsuDisplay";
import { getJutsuMaxLevel, getJutsuXpToLevel } from "@/libs/jutsuProgression";
import type { JutsuRequirementFailure } from "@/libs/jutsuRequirements";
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
  userJutsus,
  userData,
  serverNow,
  lock,
  favorites,
  loadout,
  isLoadoutUnavailable,
  choice,
  actions,
  usedReskins,
  hasReskinRecord,
  transferAllowance,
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
  const [element] = getJutsuElements(jutsu);
  const isFavorite = !!favorites.favoriteJutsuIds?.includes(jutsuId);
  const { isBusy } = loadout;
  const mustReplace = !equipped && loadout.room === "full";
  const isOverfull = !equipped && loadout.room === "over";
  const refusal =
    loadout.refusal?.change.jutsuId === jutsuId
      ? loadout.refusal.message
      : isLoadoutUnavailable && "Your loadout could not be read. Reload the page.";
  return (
    <section aria-label={jutsu.name} className={JUTSU_DETAILS_PANE}>
      <div className="bg-muted/50 flex min-h-full flex-col gap-[12px] p-[12px]">
        <div className="flex gap-[12px]">
          <span className="relative block h-[112px] w-[112px] shrink-0 overflow-hidden rounded-[10px] shadow-sm">
            <Image
              src={jutsu.image}
              alt=""
              width={128}
              height={128}
              className={cn("h-full w-full object-contain", lock && "grayscale")}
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
          <div className="min-w-0 flex-1">
            <div className="-mt-[8px] -mr-[8px] flex justify-end">
              {canFavoriteJutsu(jutsu) && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Favorite"
                  aria-pressed={isFavorite}
                  aria-busy={favorites.isSaving}
                  disabled={!favorites.favoriteJutsuIds}
                  onClick={() => favorites.toggleFavorite(jutsuId)}
                  className="text-foreground h-[36px] w-[36px] rounded-[10px] pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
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
                variant="ghost"
                size="icon"
                aria-label="Close"
                onClick={onClose}
                className="text-foreground h-[36px] w-[36px] rounded-[10px] pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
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
            <p className="text-muted-foreground text-scaled-13/17 mt-[4px]">
              {getJutsuKind(jutsu)}
              {activeReskin && ", reskinned"}
            </p>
          </div>
        </div>

        {userJutsu && (
          <LevelBar
            level={level}
            maxLevel={getJutsuMaxLevel(jutsu)}
            experience={userJutsu.experience}
            neededExperience={getJutsuXpToLevel(jutsu, level)}
          />
        )}

        {lock && (
          <p className="text-warning text-scaled-13/17 flex items-start gap-[6px] font-semibold">
            <Lock className="mt-[1px] h-[14px] w-[14px] shrink-0" aria-hidden />
            {lock.warning}
          </p>
        )}

        <JutsuTrainingJobs
          jutsu={jutsu}
          training={training}
          isBusy={loadout.isChanging}
          headingRef={headingRef}
        />

        {(userJutsu || offer.isOffered) && (
          <div className="flex flex-col gap-[6px]">
            <div className="flex gap-[8px]">
              {userJutsu && (
                <Button
                  variant={equipped || offer.isOffered ? "outline" : "default"}
                  className={cn(
                    MAIN_ACTION,
                    "h-auto min-h-[48px] flex-1 whitespace-normal pointer-coarse:h-auto",
                    (equipped || offer.isOffered) && "bg-card",
                  )}
                  loading={loadout.isPending}
                  disabled={!loadout.isReady || isBusy || isOverfull}
                  data-jutsu-choice-start={mustReplace ? "" : undefined}
                  aria-pressed={mustReplace ? !!choice.row : undefined}
                  onClick={() => {
                    if (choice.row && mustReplace) choice.cancel();
                    else if (mustReplace) choice.start();
                    else
                      void loadout.submit({
                        type: equipped ? "remove" : "place",
                        jutsuId,
                      });
                  }}
                >
                  {equipped ? "Unequip" : isOverfull ? "Unequip other first" : "Equip"}
                </Button>
              )}
              {offer.isOffered && (
                <JutsuTrainButton
                  id={trainButtonId}
                  jutsuId={jutsuId}
                  offer={offer}
                  training={training}
                />
              )}
            </div>
            {refusal && (
              <p
                role="alert"
                className="text-destructive text-scaled-13/17 font-semibold dark:text-red-400"
              >
                {refusal}
              </p>
            )}
            <JutsuTrainingNotes
              jutsu={jutsu}
              offer={offer}
              training={training}
              money={userData.money}
            />
          </div>
        )}
        {offer.isOffered && offer.maxLevels > 1 && <JutsuLevelPicker offer={offer} />}

        <LevelTable rows={compareJutsuLevels(jutsu, from, to)} from={from} to={to} />

        {/* Two in a row, with large text one. */}
        <dl className="text-scaled-13/17 grid grid-cols-[repeat(auto-fit,minmax(calc(124px*var(--font-scale,1)),1fr))] gap-x-[16px]">
          {getJutsuFacts(jutsu).map((fact) => (
            <DetailRow key={fact.label} {...fact} />
          ))}
        </dl>

        {actions.feedback && <FeedbackAlert feedback={actions.feedback} foreground />}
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
                allowance={transferAllowance}
                isFree={canTransferJutsu(userData)}
                transferLevel={actions.transferLevel}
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
                isDisabled={isBusy}
              />
            )}
            {equipped && choice.canAsk && (
              <CardActionButton
                icon={ArrowLeftRight}
                label="Change place"
                data-jutsu-choice-start=""
                aria-pressed={!!choice.row}
                disabled={!loadout.isReady || loadout.isChanging}
                onClick={choice.row ? choice.cancel : choice.start}
              />
            )}
            {/* Battle keys belong to the loadout, and need a mouse or keyboard to use. */}
            {equipped && (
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

        <div data-reading-text className="text-scaled-13/18">
          {parseHtml(jutsu.description)}
        </div>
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

/** How far the jutsu is of all its levels, with a mark where the Training Grounds end. */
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
  return (
    <div className="text-scaled-13/17">
      <div className="bg-muted-foreground/25 relative h-[8px] rounded-full" aria-hidden>
        <span
          className="bg-primary dark:bg-link block h-full rounded-full"
          style={{ width: `${Math.min(1, level / maxLevel) * 100}%` }}
        />
        <span
          className="bg-foreground absolute -top-[2px] h-[12px] w-[2px]"
          style={{ left: `${(JUTSU_LEVEL_CAP / maxLevel) * 100}%` }}
        />
      </div>
      <p className="mt-[5px] flex justify-between gap-[8px]">
        <b>Level {level}</b>
        <span className="text-muted-foreground tabular-nums">
          {level >= maxLevel
            ? "Highest level"
            : `${formatAmount(Math.min(experience, neededExperience))} of ${formatAmount(neededExperience)} XP`}
        </span>
      </p>
      <p className="text-muted-foreground mt-[2px]">
        Train to {JUTSU_LEVEL_CAP}, battle to {maxLevel}
      </p>
    </div>
  );
}

/** What the jutsu does and costs now and at the compared level, changes in their tone. */
function LevelTable({
  rows,
  from,
  to,
}: {
  rows: ReturnType<typeof compareJutsuLevels>;
  from: number;
  to: number | null;
}) {
  const cell = "border-input/60 border-t py-[4px] text-right pl-[12px] tabular-nums";
  return (
    <table className="text-scaled-13/17 w-full border-collapse">
      <thead>
        <tr>
          <th scope="col" className="py-[4px] text-left font-bold">
            What it does
          </th>
          <th scope="col" className="py-[4px] pl-[12px] text-right font-bold">
            Lv {from}
          </th>
          {to !== null && (
            <th scope="col" className="py-[4px] pl-[12px] text-right font-bold">
              Lv {to}
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key}>
            <th
              scope="row"
              className="border-input/60 border-t py-[4px] text-left font-normal"
            >
              {row.label}
            </th>
            <td className={cn(cell, "font-bold")}>{row.from}</td>
            {to !== null && (
              <td className={cn(cell, row.tone && "font-bold")}>
                <StatTone tone={row.tone}>{row.to}</StatTone>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Folded: each effect explained, then how the jutsu is classed and what it asks for. */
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
            {getJutsuEffectTexts(jutsu, level, getPreferredDamageElement(userData)).map(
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
  "bg-card border-input absolute inset-0 z-20 overflow-y-auto @min-[600px]:static @min-[600px]:w-[306px] @min-[600px]:shrink-0 @min-[600px]:border-l @min-[900px]:w-[380px]",
  THIN_SCROLL,
);

interface JutsuDetailsProps {
  jutsu: Jutsu;
  /** The owned one; undefined while it is not learned. */
  userJutsu: UserJutsuWithRelations | undefined;
  /** What training it further takes. */
  offer: JutsuTrainingOffer;
  training: JutsuTraining;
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
  actions: JutsuActions;
  usedReskins: number;
  hasReskinRecord: boolean;
  transferAllowance: ReturnType<typeof getJutsuTransferAllowance>;
  /** Asks for the jutsu's battle key. */
  onSetKey: () => void;
  onClose: () => void;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}
