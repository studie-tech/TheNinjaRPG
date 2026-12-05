import { Flag, Info, Swords, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverAnchor,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { BattleAction } from "@/drizzle/schema";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import AvatarImage from "@/layout/Avatar";
import Image from "@/layout/Image";
import { actionPointsAfterAction } from "@/libs/combat/actions";
import { replayActionActor, replayActionDetails } from "@/libs/combat/replayView";
import type { ReturnedBattle } from "@/libs/combat/types";
import { cn } from "@/libs/shadui";
import { replaySideClass } from "@/screens/battlelog/ReplayFighters";
import { stripHtmlPreview } from "@/utils/string";

type TimelineEntry = Pick<
  BattleAction,
  "id" | "userId" | "actionId" | "description" | "replay" | "battleRound"
> & { actionImage?: string | null };

/** Public action icons retain their fighter color; selection seeks to an exact recorded frame. */
export const ReplayTimeline = ({
  entries,
  frames,
  position,
  onSelect,
  isActive = true,
}: {
  entries: TimelineEntry[];
  frames: ReturnedBattle[];
  position: number;
  onSelect: (index: number) => void;
  isActive?: boolean;
}) => {
  const [detailsId, setDetailsId] = useState<string>();
  const current = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (!isActive) setDetailsId(undefined);
  }, [isActive]);
  useEffect(() => {
    const item = current.current,
      strip = list.current;
    if (!item || !strip) return;
    if (item.offsetLeft < strip.scrollLeft) strip.scrollLeft = item.offsetLeft;
    else if (item.offsetLeft + item.offsetWidth > strip.scrollLeft + strip.clientWidth)
      strip.scrollLeft = item.offsetLeft + item.offsetWidth - strip.clientWidth;
  }, [position]);
  return (
    <section aria-label="Action timeline" className="min-w-0 flex-1">
      <ol ref={list} className="relative flex items-stretch gap-1 overflow-x-auto p-1">
        {entries.map((entry, index) => {
          const actor = replayActionActor(
            frames[index],
            frames[index - 1],
            entry.userId,
          );
          const action = replayActionDetails(entry, actor?.username);
          const label =
            index === 0
              ? "Battle start"
              : `Action ${index} by ${actor?.username ?? "Battlefield"}: ${action.name}, ${action.apCost === undefined ? "AP cost unavailable" : `${action.apCost} AP`}`;
          return (
            <li key={entry.id} className="shrink-0">
              <Popover
                open={isActive && index === position && detailsId === entry.id}
                onOpenChange={(open) => setDetailsId(open ? entry.id : undefined)}
              >
                <PopoverAnchor asChild>
                  <div
                    ref={index === position ? current : undefined}
                    className={cn(
                      "flex items-stretch rounded-md border-2",
                      actor ? replaySideClass(actor.direction) : "border-muted",
                      index === position
                        ? "bg-muted/50 ring-foreground ring-2 ring-offset-1"
                        : "opacity-75 hover:opacity-100",
                    )}
                  >
                    <button
                      type="button"
                      aria-label={label}
                      title={label}
                      aria-current={index === position ? "step" : undefined}
                      onClick={() => {
                        setDetailsId(undefined);
                        onSelect(index);
                      }}
                      onKeyDown={(event) => {
                        const next =
                          event.key === "ArrowLeft"
                            ? Math.max(0, index - 1)
                            : event.key === "ArrowRight"
                              ? Math.min(entries.length - 1, index + 1)
                              : event.key === "Home"
                                ? 0
                                : event.key === "End"
                                  ? entries.length - 1
                                  : undefined;
                        if (next === undefined) return;
                        event.preventDefault();
                        setDetailsId(undefined);
                        onSelect(next);
                        list.current?.children[next]?.querySelector("button")?.focus();
                      }}
                      className={cn(
                        "focus-visible:ring-ring flex min-h-14 w-11 flex-col items-center justify-center gap-0.5 rounded-sm px-1 py-1 text-xs focus-visible:ring-2",
                        index === position &&
                          index > 0 &&
                          "w-36 flex-row justify-start gap-2 px-2 text-left",
                      )}
                    >
                      {index === 0 ? (
                        <Flag aria-hidden className="size-5" />
                      ) : (
                        <ActionIcon image={action.image} />
                      )}
                      <span aria-hidden className="min-w-0">
                        {index === position && index > 0 ? (
                          <>
                            <span className="block truncate font-semibold">
                              {action.name}
                            </span>
                            <span className="text-muted-foreground block truncate tabular-nums">
                              {index} · Round {entry.battleRound}
                            </span>
                          </>
                        ) : (
                          <span className="tabular-nums">
                            {index === 0 ? "Start" : index}
                          </span>
                        )}
                      </span>
                    </button>
                    {index === position && index > 0 && (
                      <PopoverTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Details for action ${index}`}
                          title="Action details"
                          className="h-auto w-8 shrink-0 rounded-none rounded-r-sm px-1"
                          onClick={() => onSelect(index)}
                        >
                          <Info className="size-4" />
                        </Button>
                      </PopoverTrigger>
                    )}
                  </div>
                </PopoverAnchor>
                <PopoverContent
                  side="top"
                  align="start"
                  aria-label={
                    index === 0 ? "Battle start details" : `Action ${index} details`
                  }
                  className="max-h-[min(24rem,60dvh)] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain p-3"
                  onOpenAutoFocus={(event) => event.preventDefault()}
                  onEscapeKeyDown={(event) => event.stopPropagation()}
                >
                  <div className="flex items-center gap-2">
                    {index === 0 ? (
                      <Flag aria-hidden className="size-5" />
                    ) : (
                      <ActionIcon image={action.image} />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold break-words">
                        {index === 0 ? "Battle start" : action.name}
                      </p>
                      <p className="text-muted-foreground text-xs">
                        {index === 0
                          ? `Round ${entry.battleRound}`
                          : `${actor?.username ?? "Battlefield"} · Round ${entry.battleRound}`}
                      </p>
                    </div>
                    <PopoverClose asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 shrink-0 self-start"
                        aria-label="Close action details"
                      >
                        <X className="size-4" />
                      </Button>
                    </PopoverClose>
                  </div>
                  {index > 0 && (
                    <>
                      <p className="text-muted-foreground mt-2 text-xs">
                        {"type" in action && (
                          <span className="capitalize">{action.type} · </span>
                        )}
                        {action.apCost === undefined
                          ? "AP cost unavailable"
                          : `${action.apCost} AP`}
                      </p>
                      {stripHtmlPreview(entry.description) !== action.name && (
                        <p className="mt-2 text-sm break-words">
                          {stripHtmlPreview(entry.description)}
                        </p>
                      )}
                    </>
                  )}
                </PopoverContent>
              </Popover>
            </li>
          );
        })}
      </ol>
    </section>
  );
};

/** Brief cast information shares a quiet strip with the current turn, outside the battlefield. */
export const ReplayNotifications = ({
  battle,
  entry,
  playing,
  seek,
  isFinished = false,
  previousBattle,
}: {
  battle: ReturnedBattle;
  entry: TimelineEntry | undefined;
  playing: boolean;
  seek: number;
  isFinished?: boolean;
  previousBattle?: ReturnedBattle;
}) => {
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [notice, setNotice] = useState(false);
  const [turnNotice, setTurnNotice] = useState(false);
  const previous = useRef({
    id: entry?.id,
    seek,
    actor: battle.activeUserId,
    round: battle.round,
  });
  useEffect(() => {
    const changed = previous.current.id !== entry?.id && previous.current.seek === seek;
    const turnChanged =
      previous.current.seek === seek &&
      (previous.current.actor !== battle.activeUserId ||
        previous.current.round !== battle.round);
    previous.current = {
      id: entry?.id,
      seek,
      actor: battle.activeUserId,
      round: battle.round,
    };
    setNotice(changed && playing && !reducedMotion && !document.hidden);
    setTurnNotice(
      turnChanged && !isFinished && playing && !reducedMotion && !document.hidden,
    );
    if ((!changed && !turnChanged) || !playing || reducedMotion || document.hidden)
      return;
    const timer = setTimeout(() => {
      setNotice(false);
      setTurnNotice(false);
    }, 1600);
    return () => clearTimeout(timer);
  }, [
    entry?.id,
    playing,
    reducedMotion,
    seek,
    battle.activeUserId,
    battle.round,
    isFinished,
  ]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) {
        setNotice(false);
        setTurnNotice(false);
      }
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  const user = battle.usersState.find(
    (row) => row.userId === battle.activeUserId && !row.hidden,
  );
  const actor = replayActionActor(battle, previousBattle, entry?.userId);
  const action = entry && replayActionDetails(entry, actor?.username);
  return (
    <section
      aria-label="Turn and action notifications"
      className="bg-muted/30 flex min-h-14 min-w-0 items-center gap-2 rounded-md border px-2 py-1"
    >
      <div
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 border-l-2 pl-2",
          user && replaySideClass(user.direction),
        )}
      >
        {user && (
          <AvatarImage
            href={user.avatar ?? null}
            alt=""
            size={32}
            className="m-0 size-8 w-8 shrink-0 rounded-sm border-0"
          />
        )}
        <div className="min-w-0 text-xs">
          <p className="truncate font-semibold">
            {isFinished
              ? "Replay complete"
              : user
                ? turnNotice
                  ? `${user.username} begins their turn`
                  : `${user.username}'s turn`
                : "Battlefield"}
          </p>
          <p className="text-muted-foreground">
            Round {battle.round}
            {user
              ? ` · ${actionPointsAfterAction(user, battle).availableActionPoints.toLocaleString()} AP`
              : ""}
          </p>
        </div>
      </div>
      <div role="status" className="min-w-0 flex-1">
        {notice && action && (
          <div
            key={entry?.id}
            className={cn(
              "motion-safe:animate-in motion-safe:fade-in flex min-w-0 items-center gap-2 border-l-2 pl-2",
              actor && replaySideClass(actor.direction),
            )}
          >
            <ActionIcon image={action.image} />
            <div className="min-w-0 text-xs">
              <p className="truncate font-semibold" title={action.name}>
                {action.name}
              </p>
              <p className="text-muted-foreground truncate">
                {actor?.username ?? "Battlefield"} ·{" "}
                {action.apCost === undefined
                  ? "AP cost unavailable"
                  : `${action.apCost} AP`}
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

const ActionIcon = ({ image }: { image?: string }) =>
  image ? (
    <Image
      src={image}
      alt=""
      width={28}
      height={28}
      className="size-7 shrink-0 rounded-sm object-cover"
    />
  ) : (
    <Swords aria-hidden className="size-5 shrink-0" />
  );
