import { Flag, Swords } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { BattleAction } from "@/drizzle/schema";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import AvatarImage from "@/layout/Avatar";
import Image from "@/layout/Image";
import { actionPointsAfterAction } from "@/libs/combat/actions";
import { replayActionActor, replayActionDetails } from "@/libs/combat/replayView";
import type { ReturnedBattle } from "@/libs/combat/types";
import { cn } from "@/libs/shadui";
import { replaySideClass } from "@/screens/battlelog/ReplayFighters";

type TimelineEntry = Pick<
  BattleAction,
  "id" | "userId" | "actionId" | "description" | "replay"
>;

/** Public action icons retain their fighter color; selection seeks to an exact recorded frame. */
export const ReplayTimeline = ({
  entries,
  frames,
  position,
  onSelect,
}: {
  entries: TimelineEntry[];
  frames: ReturnedBattle[];
  position: number;
  onSelect: (index: number) => void;
}) => {
  const current = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const item = current.current,
      strip = list.current;
    if (!item || !strip) return;
    if (item.offsetLeft < strip.scrollLeft) strip.scrollLeft = item.offsetLeft;
    else if (item.offsetLeft + item.offsetWidth > strip.scrollLeft + strip.clientWidth)
      strip.scrollLeft = item.offsetLeft + item.offsetWidth - strip.clientWidth;
  }, [position]);
  return (
    <section aria-label="Action timeline" className="min-w-0">
      <ol ref={list} className="relative flex gap-1 overflow-x-auto pb-2">
        {entries.map((entry, index) => {
          const actor = replayActionActor(
            frames[index],
            frames[index - 1],
            entry.userId,
          );
          const action = replayActionDetails(entry);
          const label =
            index === 0
              ? "Battle start"
              : `Action ${index} by ${actor?.username ?? "Battlefield"}: ${action.name}, ${action.apCost === undefined ? "AP cost unavailable" : `${action.apCost} AP`}`;
          return (
            <li key={entry.id} className="shrink-0">
              <button
                type="button"
                ref={index === position ? current : undefined}
                aria-label={label}
                title={label}
                aria-current={index === position ? "step" : undefined}
                onClick={() => onSelect(index)}
                className={cn(
                  "focus-visible:ring-ring flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-md border-2 px-2 py-1 text-xs focus-visible:ring-2",
                  actor ? replaySideClass(actor.direction) : "border-muted",
                  index === position
                    ? "ring-foreground ring-2 ring-offset-1"
                    : "opacity-65 hover:opacity-100",
                )}
              >
                {index === 0 ? (
                  <Flag aria-hidden className="size-5" />
                ) : (
                  <ActionIcon image={action.image} />
                )}
                <span aria-hidden>{index === 0 ? "Start" : index}</span>
                {index > 0 && <span className="sr-only">{actor?.username}</span>}
              </button>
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
  const action = entry && replayActionDetails(entry);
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
