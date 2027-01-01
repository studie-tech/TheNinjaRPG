"use client";

import { ArrowRight, Lock, TrendingUp } from "lucide-react";
import type React from "react";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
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
import { WindowHead } from "@/layout/items/WindowHead";
import { JutsuStepper } from "@/layout/jutsus/JutsuStepper";
import { QueryError } from "@/layout/QueryError";
import type { getJutsuTransferAllowance } from "@/libs/jutsu";
import { getTrainedJutsuLevel } from "@/libs/jutsuTraining";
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
        icon={TrendingUp}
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

function TransferWindow(
  props: JutsuTransferProps & {
    onClose: () => void;
    triggerRef: React.RefObject<HTMLButtonElement | null>;
  },
) {
  const { transferLevel, onClose, triggerRef, headingRef } = props;
  const { isPending } = transferLevel;
  // The jutsu, the price and the log change before the window closes, which would show the
  // next transfer instead of this one.
  const [sent, setSent] = useState<JutsuTransferProps | null>(null);
  const {
    userJutsu: giver,
    userJutsus,
    serverNow,
    queuedJutsuIds,
    history,
    reputation,
    isFree,
  } = isPending && sent ? sent : props;
  const id = useId();
  const { allowance } = history;
  const [receiverId, setReceiverId] = useState<string | null>(null);
  const [wantedLevels, setWantedLevels] = useState(1);
  const reached = (row: UserJutsuWithRelations) => getTrainedJutsuLevel(row, serverNow);

  const training = { serverNow, queuedJutsuIds };
  const giverBlock = getJutsuTransferBlock(giver, training);
  const targets = getJutsuTransferTargets(giver, userJutsus, training);
  // One that starts training or fills up meanwhile can no longer receive.
  const receiver = targets.find(
    ({ userJutsu, block }) => userJutsu.jutsuId === receiverId && !block,
  )?.userJutsu;
  const maxLevels = receiver ? getMaxTransferLevels(giver, receiver) : 0;
  const levels = Math.min(wantedLevels, maxLevels);
  const cost = isFree ? 0 : allowance && getJutsuTransferCost(allowance);
  const missing = Math.max(0, (cost ?? 0) - reputation);
  const kind = `${formatEnumLabel(giver.jutsu.jutsuType).toLowerCase()} jutsu of rank ${giver.jutsu.jutsuRank}`;

  return (
    <Dialog open onOpenChange={(open) => !open && !isPending && onClose()}>
      <DialogContent
        className={cn(WINDOW, "sm:max-w-[500px] md:max-w-[500px]")}
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // A transfer can take its button away, or leave it disabled for a moment.
          const trigger = triggerRef.current;
          (trigger && !trigger.disabled ? trigger : headingRef.current)?.focus({
            preventScroll: true,
          });
        }}
        // The window itself takes the focus, so no choice opens with a focus ring.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
      >
        <WindowHead
          title="Transfer levels"
          description={`Choose a jutsu that receives levels of ${giver.jutsu.name}.`}
        />

        {/* On the lowest screens, such as a phone held sideways, all of it scrolls together:
            the button at the foot always stays in view. */}
        <div className="flex min-h-0 flex-1 flex-col [@media(max-height:500px)]:-mx-[16px] [@media(max-height:500px)]:block [@media(max-height:500px)]:overflow-y-auto [@media(max-height:500px)]:px-[16px]">
          <div
            className={cn(
              TRAY,
              "mt-[10px] flex shrink-0 items-stretch gap-[4px] p-[8px]",
            )}
          >
            <Side
              title="Gives"
              userJutsu={giver}
              from={reached(giver)}
              to={reached(giver) - levels}
              tone="worse"
            />
            <ArrowRight
              className="text-muted-foreground h-[20px] w-[20px] shrink-0 self-center"
              aria-hidden
            />
            <Side
              title="Receives"
              userJutsu={receiver}
              from={receiver ? reached(receiver) : 0}
              to={(receiver ? reached(receiver) : 0) + levels}
              tone="better"
            />
          </div>
          {!giverBlock && targets.length > 0 && (
            // Also before the choice, so that choosing moves nothing.
            <div className="mt-[8px] shrink-0">
              <JutsuStepper
                label="Levels to move"
                value={levels}
                max={maxLevels}
                isDisabled={isPending}
                onChange={setWantedLevels}
              >
                <Button
                  variant="outline"
                  aria-disabled={isPending || levels >= maxLevels}
                  onClick={() =>
                    !isPending && maxLevels > 0 && setWantedLevels(maxLevels)
                  }
                  className="bg-card text-scaled-13 ml-[4px] h-[36px] rounded-[10px] px-[12px] font-bold aria-disabled:cursor-default aria-disabled:opacity-40 pointer-coarse:h-[44px]"
                >
                  {maxLevels > 0 ? `Max ${maxLevels}` : "Max"}
                </Button>
              </JutsuStepper>
            </div>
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
                Which jutsu receives the levels?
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
                        level={reached(userJutsu)}
                        block={block}
                        isChosen={userJutsu.jutsuId === receiver?.jutsuId}
                        isSaving={isPending}
                        onChoose={() => setReceiverId(userJutsu.jutsuId)}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>

        <div className={cn(WINDOW_FOOT, "items-center")}>
          <div className="text-scaled-13/17 min-w-0 flex-1" aria-live="polite">
            {cost === undefined ? (
              history.isError ? (
                <QueryError
                  message="The price could not be loaded."
                  layout="stacked"
                  onRetry={history.retry}
                  isRetrying={history.isRetrying}
                />
              ) : (
                <span className="text-muted-foreground">Loading the price</span>
              )
            ) : cost === 0 ? (
              <>
                <b>Free</b>
                {!isFree && allowance && (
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
          </div>
          <Button
            loading={isPending}
            disabled={
              !receiver ||
              levels < 1 ||
              cost === undefined ||
              missing > 0 ||
              !!giverBlock
            }
            onClick={() => {
              if (!receiver || cost === undefined) return;
              setSent(props);
              transferLevel.mutate(
                {
                  fromJutsuId: giver.jutsuId,
                  toJutsuId: receiver.jutsuId,
                  transferLevels: levels,
                  expectedCost: cost,
                },
                // The outcome is reported beside the jutsu.
                { onSettled: onClose },
              );
            }}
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
  from,
  to,
  tone,
}: {
  title: string;
  /** Undefined until one is chosen. */
  userJutsu: UserJutsuWithRelations | undefined;
  /** The level now and after the transfer. */
  from: number;
  to: number;
  tone: "better" | "worse";
}) {
  const isChanged = to !== from;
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
            Lv {from}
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
                  {to}
                </b>
              </>
            )}
          </span>
        )}
      </p>
    </section>
  );
}

/** One that can receive levels, or has to wait until its training is over. */
function Target({
  userJutsu: { jutsu, equipped },
  level,
  block,
  isChosen,
  isSaving,
  onChoose,
}: {
  userJutsu: UserJutsuWithRelations;
  /** The level reached, without one still in training. */
  level: number;
  block: string | undefined;
  isChosen: boolean;
  /** The choice was sent, so another one waits. */
  isSaving: boolean;
  onChoose: () => void;
}) {
  const name = [jutsu.name, `level ${level}`, equipped && "equipped", block];
  return (
    <button
      type="button"
      aria-label={name.filter(Boolean).join(", ")}
      aria-pressed={isChosen}
      disabled={!!block}
      // Kept focusable, so the keyboard does not lose its place while saving.
      aria-disabled={isSaving}
      onClick={() => !isSaving && onChoose()}
      className="group flex w-full min-w-0 cursor-pointer flex-col text-left outline-none disabled:cursor-default aria-disabled:cursor-default"
    >
      <span
        className={cn(
          "bg-muted group-focus-visible:ring-ring relative block aspect-square w-full overflow-hidden rounded-[10px] shadow-sm group-focus-visible:ring-4",
          !block && !isSaving && "group-hover:ring-ring group-hover:ring-2",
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

/** The free transfers of the last days, which decide what the next one costs. */
export type JutsuTransferHistory = {
  /** Undefined until it is read. */
  allowance: ReturnType<typeof getJutsuTransferAllowance> | undefined;
  isError: boolean;
  isRetrying: boolean;
  retry: () => void;
};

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
  history: JutsuTransferHistory;
  /** The player's reputation points. */
  reputation: number;
  /** The player pays no reputation, whatever is left of the free transfers. */
  isFree: boolean;
  transferLevel: JutsuActions["transferLevel"];
  isDisabled: boolean;
  /** Has the focus when the button is gone. */
  headingRef: React.RefObject<HTMLElement | null>;
}
