"use client";

import { ArrowRight, ArrowRightLeft, Lock, Minus, Plus, X } from "lucide-react";
import type React from "react";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { JUTSU_TRANSFER_MAX_LEVEL } from "@/drizzle/constants";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import type { JutsuActions } from "@/hooks/useJutsuActions";
import Image from "@/layout/Image";
import { CardActionButton } from "@/layout/items/CardAction";
import {
  GROUP_TITLE,
  TRAY,
  WINDOW,
  WINDOW_BODY,
  WINDOW_FOOT,
} from "@/layout/items/controls";
import type { getJutsuTransferAllowance } from "@/libs/jutsu";
import {
  getJutsuTransferBlock,
  getJutsuTransferCost,
  getJutsuTransferTargets,
  getMaxTransferLevels,
} from "@/libs/jutsuTransfer";
import { cn } from "@/libs/shadui";
import { formatAmount, formatEnumLabel } from "@/utils/string";

/**
 * Moves levels of the opened jutsu to another one of its type and rank. One window shows
 * both with their levels before and after, and below them who can receive. Closing it
 * forgets the choice.
 */
export function JutsuTransferDialog(props: JutsuTransferProps) {
  const [isOpen, setIsOpen] = useState(!!props.startsOpen);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <CardActionButton
        ref={triggerRef}
        icon={ArrowRightLeft}
        label="Transfer"
        aria-label="Transfer levels"
        aria-haspopup="dialog"
        disabled={props.isDisabled}
        onClick={() => setIsOpen(true)}
      />
      {isOpen && (
        <TransferWindow
          {...props}
          onClose={() => setIsOpen(false)}
          triggerRef={triggerRef}
        />
      )}
    </>
  );
}

function TransferWindow({
  userJutsu: giver,
  userJutsus,
  serverNow,
  queuedJutsuIds,
  allowance,
  reputation,
  isFree,
  transferLevel,
  onClose,
  triggerRef,
}: JutsuTransferProps & {
  onClose: () => void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const id = useId();
  const [receiverId, setReceiverId] = useState<string | null>(null);
  const [wantedLevels, setWantedLevels] = useState(1);
  const { isPending } = transferLevel;

  const training = { serverNow, queuedJutsuIds };
  const giverBlock = getJutsuTransferBlock(giver, training);
  const targets = getJutsuTransferTargets(giver, userJutsus, training);
  // One that starts training or fills up meanwhile can no longer receive.
  const receiver = targets.find(
    ({ userJutsu, block }) => userJutsu.jutsuId === receiverId && !block,
  )?.userJutsu;
  const maxLevels = receiver ? getMaxTransferLevels(giver, receiver) : 0;
  const levels = Math.min(wantedLevels, maxLevels);
  const cost = getJutsuTransferCost(allowance, isFree);
  const missing = Math.max(0, cost - reputation);
  const kind = `${formatEnumLabel(giver.jutsu.jutsuType).toLowerCase()} jutsu of rank ${giver.jutsu.jutsuRank}`;

  return (
    <Dialog open onOpenChange={(open) => !open && !isPending && onClose()}>
      <DialogContent
        className={cn(WINDOW, "sm:max-w-[500px] md:max-w-[500px]")}
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          triggerRef.current?.focus();
        }}
        // The window itself takes the focus, so no choice opens with a focus ring.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
      >
        <div className="flex h-[32px] shrink-0 items-center">
          <DialogTitle className="text-scaled-18/22 font-bold tracking-normal">
            Transfer levels
          </DialogTitle>
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close"
              className="text-foreground -mr-[12px] ml-auto h-[44px] w-[44px] rounded-[12px]"
            >
              <X className="h-[20px] w-[20px]" aria-hidden />
            </Button>
          </DialogClose>
        </div>
        <DialogDescription className="sr-only">
          Choose a jutsu that receives levels of {giver.jutsu.name}.
        </DialogDescription>

        <div
          className={cn(
            TRAY,
            "mt-[10px] flex shrink-0 items-stretch gap-[4px] p-[8px]",
          )}
        >
          <Side
            title="Gives"
            userJutsu={giver}
            level={giver.level - levels}
            tone="worse"
          />
          <ArrowRight
            className="text-muted-foreground h-[20px] w-[20px] shrink-0 self-center"
            aria-hidden
          />
          <Side
            title="Receives"
            userJutsu={receiver}
            level={(receiver?.level ?? 0) + levels}
            tone="better"
          />
        </div>
        {!giverBlock && targets.length > 0 && (
          // Also before the choice, so that choosing moves nothing.
          <LevelStepper
            levels={levels}
            maxLevels={maxLevels}
            onChange={setWantedLevels}
          />
        )}

        {giverBlock ? (
          <Notice>
            {giver.jutsu.name} is{" "}
            {giverBlock === "In training" ? "in training" : "in the training queue"}.
            Finish or cancel that before you move its levels.
          </Notice>
        ) : targets.length === 0 ? (
          <Notice>
            None of your jutsu can receive these levels. It has to be another {kind},
            below level {JUTSU_TRANSFER_MAX_LEVEL} and not evolved.
          </Notice>
        ) : (
          <>
            <h3 id={`${id}-targets`} className={cn(GROUP_TITLE, "mb-[2px] shrink-0")}>
              Who receives them?
            </h3>
            <p className="text-muted-foreground text-scaled-12/16 mb-[4px] shrink-0">
              Only {kind}, up to level {JUTSU_TRANSFER_MAX_LEVEL}.
            </p>
            <div className={cn(WINDOW_BODY, "pb-[14px]")}>
              <ul
                aria-labelledby={`${id}-targets`}
                className="grid grid-cols-[repeat(auto-fill,minmax(calc(76px*var(--font-scale,1)),1fr))] gap-x-[9px] gap-y-[10px] pt-[5px]"
              >
                {targets.map(({ userJutsu, block }) => (
                  <li key={userJutsu.jutsuId} className="min-w-0">
                    <Target
                      userJutsu={userJutsu}
                      block={block}
                      isChosen={userJutsu.jutsuId === receiver?.jutsuId}
                      onChoose={() => setReceiverId(userJutsu.jutsuId)}
                    />
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}

        <div className={cn(WINDOW_FOOT, "items-center")}>
          <p className="text-scaled-13/17 min-w-0 flex-1" aria-live="polite">
            {cost === 0 ? (
              <>
                <b>Free</b>
                {!isFree && (
                  <span className="text-muted-foreground block">
                    {allowance.free - allowance.used} of {allowance.free} free left
                  </span>
                )}
              </>
            ) : (
              <>
                <b>{cost} reputation</b>
                <span
                  className={cn(
                    "block",
                    missing > 0
                      ? "text-destructive font-semibold dark:text-red-400"
                      : "text-muted-foreground",
                  )}
                >
                  {missing > 0
                    ? `You need ${formatAmount(missing)} more`
                    : `You have ${formatAmount(reputation)}`}
                </span>
              </>
            )}
          </p>
          <Button
            loading={isPending}
            disabled={!receiver || levels < 1 || missing > 0 || !!giverBlock}
            onClick={() =>
              receiver &&
              transferLevel.mutate(
                {
                  fromJutsuId: giver.jutsuId,
                  toJutsuId: receiver.jutsuId,
                  transferLevels: levels,
                },
                // The outcome is reported beside the jutsu.
                { onSettled: onClose },
              )
            }
          >
            {receiver
              ? `Transfer ${levels} ${levels === 1 ? "level" : "levels"}`
              : "Choose a jutsu"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** One of the two jutsu with its level now and after the transfer. */
function Side({
  title,
  userJutsu,
  level,
  tone,
}: {
  title: string;
  /** Undefined until one is chosen. */
  userJutsu: UserJutsuWithRelations | undefined;
  /** After the transfer. */
  level: number;
  tone: "better" | "worse";
}) {
  const isChanged = !!userJutsu && level !== userJutsu.level;
  return (
    <section
      aria-label={title}
      className="bg-card flex min-w-0 flex-1 items-center gap-[10px] rounded-[10px] p-[8px]"
    >
      {userJutsu ? (
        <Image
          src={userJutsu.jutsu.image}
          alt=""
          width={128}
          height={128}
          className="h-[60px] w-[60px] shrink-0 rounded-[9px] object-cover"
        />
      ) : (
        <span
          aria-hidden
          className="border-muted-foreground/50 h-[60px] w-[60px] shrink-0 rounded-[9px] border border-dashed"
        />
      )}
      <p className="min-w-0 flex-1">
        <span className="text-muted-foreground text-scaled-11.5/14 block">{title}</span>
        <b className="text-scaled-13/16 line-clamp-2 break-words">
          {userJutsu ? userJutsu.jutsu.name : "Choose below"}
        </b>
        {userJutsu && (
          <span className="text-scaled-13/17 mt-[2px] block tabular-nums">
            Lv {userJutsu.level}
            {isChanged && (
              <>
                <span aria-hidden> → </span>
                <span className="sr-only"> becomes </span>
                <b
                  className={
                    tone === "better"
                      ? "text-success"
                      : "text-destructive dark:text-red-400"
                  }
                >
                  {level}
                </b>
              </>
            )}
          </span>
        )}
      </p>
    </section>
  );
}

/** How many levels move, one at a time or all that can. */
function LevelStepper({
  levels,
  maxLevels,
  onChange,
}: {
  levels: number;
  maxLevels: number;
  onChange: (levels: number) => void;
}) {
  const step = (by: 1 | -1) => ({
    // Kept focusable at either end, so the keyboard does not lose its place there.
    "aria-disabled": by === 1 ? levels >= maxLevels : levels <= 1,
    onClick: () =>
      maxLevels > 0 && onChange(Math.min(maxLevels, Math.max(1, levels + by))),
    className:
      "text-foreground h-[36px] w-[36px] rounded-[10px] aria-disabled:cursor-default aria-disabled:opacity-40 pointer-coarse:h-[44px] pointer-coarse:w-[44px]",
  });
  return (
    <fieldset
      aria-label="Levels to move"
      className="text-scaled-13/17 mt-[8px] flex shrink-0 items-center justify-between"
    >
      <span aria-hidden>Levels to move</span>
      <span className="flex items-center gap-[4px]">
        <Button variant="ghost" size="icon" aria-label="One level less" {...step(-1)}>
          <Minus className="h-[17px] w-[17px]" aria-hidden />
        </Button>
        <b
          aria-live="polite"
          className="text-scaled-15/18 min-w-[24px] text-center tabular-nums"
        >
          {levels}
        </b>
        <Button variant="ghost" size="icon" aria-label="One level more" {...step(1)}>
          <Plus className="h-[17px] w-[17px]" aria-hidden />
        </Button>
        <Button
          variant="outline"
          aria-disabled={levels >= maxLevels}
          onClick={() => maxLevels > 0 && onChange(maxLevels)}
          className="bg-card text-scaled-13 ml-[4px] h-[36px] rounded-[10px] px-[12px] font-bold aria-disabled:cursor-default aria-disabled:opacity-40 pointer-coarse:h-[44px]"
        >
          {maxLevels > 0 ? `Max ${maxLevels}` : "Max"}
        </Button>
      </span>
    </fieldset>
  );
}

/** One that can receive levels, or has to wait until its training is over. */
function Target({
  userJutsu: { jutsu, level, equipped },
  block,
  isChosen,
  onChoose,
}: {
  userJutsu: UserJutsuWithRelations;
  block: string | undefined;
  isChosen: boolean;
  onChoose: () => void;
}) {
  const name = [jutsu.name, `level ${level}`, equipped && "equipped", block];
  return (
    <button
      type="button"
      aria-label={name.filter(Boolean).join(", ")}
      aria-pressed={isChosen}
      disabled={!!block}
      onClick={onChoose}
      className="group flex w-full min-w-0 cursor-pointer flex-col text-left outline-none disabled:cursor-default"
    >
      <span
        className={cn(
          "bg-muted group-focus-visible:ring-ring relative block aspect-square w-full overflow-hidden rounded-[10px] shadow-sm group-focus-visible:ring-4",
          !block && "group-hover:ring-ring group-hover:ring-2",
          isChosen && "ring-ring ring-4",
        )}
      >
        <Image
          src={jutsu.image}
          alt=""
          width={128}
          height={128}
          className={cn("h-full w-full object-cover", block && "grayscale")}
        />
        {block && (
          <span className="absolute inset-0 grid place-items-center bg-black/45 text-white">
            <Lock className="h-[20px] w-[20px]" aria-hidden />
          </span>
        )}
        <span className="text-scaled-12/15 absolute right-0 bottom-0 rounded-tl-[8px] bg-black/75 px-[6px] py-[2px] font-bold text-white tabular-nums">
          {level}
        </span>
      </span>
      <span className="text-scaled-12/15 mt-[4px] line-clamp-2 font-bold break-words">
        {jutsu.name}
      </span>
      {(block || equipped) && (
        <span className="text-muted-foreground text-scaled-11.5/14 truncate">
          {block ?? "Equipped"}
        </span>
      )}
    </button>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-muted-foreground text-scaled-13/18 px-[6px] py-[24px] text-center">
      {children}
    </p>
  );
}

interface JutsuTransferProps {
  /** It was asked for before its button was there. */
  startsOpen?: boolean;
  /** The jutsu that gives its levels. */
  userJutsu: UserJutsuWithRelations;
  /** Every owned jutsu, among them those that can receive. */
  userJutsus: UserJutsuWithRelations[];
  serverNow: number;
  /** Jutsu with levels waiting to be trained. */
  queuedJutsuIds: ReadonlySet<string>;
  allowance: ReturnType<typeof getJutsuTransferAllowance>;
  /** The player's reputation points. */
  reputation: number;
  /** The player pays no reputation, whatever is left of the free transfers. */
  isFree: boolean;
  transferLevel: JutsuActions["transferLevel"];
  isDisabled: boolean;
}
