"use client";

import { useSetAtom } from "jotai";
import { ChevronRight, Eye, Layers, Swords } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { BattleTypeLabels } from "@/drizzle/constants";
import { ChunkErrorBoundary } from "@/layout/ChunkErrorBoundary";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { chatPanelAtom } from "@/libs/chatPanel";
import { cn } from "@/libs/shadui";
import { formatDateTime } from "@/utils/time";
import type { ChallengeMatch } from "@/validators/comments";

/**
 * The options load with the first panel opened. They bring the Kessen deck code (hub
 * data, the NPC catalog, the deck picker) that every conversation page would otherwise
 * download for a popover most players never open.
 */
const ChallengeOptions = dynamic(
  () => import("@/layout/ChallengeOptions").then((module) => module.ChallengeOptions),
  { loading: () => <Loader explanation="Loading challenges" /> },
);

/**
 * A swords icon that opens `ChallengePanel` for a player, so a spar or a duel is one
 * click away wherever players meet, such as their tavern messages.
 */
export function ChallengeButton({
  opponent,
  conversationId,
  className,
}: ChallengePanelProps & { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={className}
          aria-label={`Challenge ${opponent.username}`}
        >
          <Swords className="h-6 w-6 hover:text-orange-500" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        tabIndex={-1}
        align="end"
        collisionPadding={8}
        aria-label={`Challenge ${opponent.username}`}
        className="max-h-[var(--radix-popover-content-available-height)] w-[320px] overflow-y-auto p-[8px]"
        // Focus the panel, not its first Send button, so an extra Enter sends nothing.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
      >
        <ChallengePanel
          opponent={opponent}
          conversationId={conversationId}
          onNavigate={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}

/**
 * Every way to challenge a player straight away: a spar in the arena and a friendly
 * Kessen duel. Each option sends with one click and answers next to its button; the
 * challenged player accepts on the arena or Card Hall page as usual. Render it only while
 * shown, since the Kessen option reads the player's decks.
 */
export function ChallengePanel({
  opponent,
  conversationId,
  leading,
  onNavigate,
}: ChallengePanelProps &
  ChallengeNavigation & {
    /** A control before the title, such as a way back to the menu that opened it. */
    leading?: ReactNode;
  }) {
  const closeChat = useCloseChatPanel();
  return (
    <div className="flex flex-col gap-[8px]">
      <div className="flex items-center gap-[4px]">
        {leading}
        <p className="min-w-0 px-[2px] text-[13px] font-bold">
          Challenge <span className="break-all">{opponent.username}</span>
        </p>
      </div>
      <ChunkErrorBoundary
        fallback={() => (
          <p role="alert" className="text-destructive px-[2px] text-[12px]">
            The challenge options could not be loaded.{" "}
            <button
              type="button"
              className="font-semibold underline"
              onClick={() => window.location.reload()}
            >
              Reload
            </button>
          </p>
        )}
      >
        <ChallengeOptions
          opponent={opponent}
          conversationId={conversationId}
          onNavigate={() => {
            closeChat();
            onNavigate?.();
          }}
        />
      </ChunkErrorBoundary>
    </div>
  );
}

/**
 * A collapsed match announcement that keeps battles in the conversation without
 * crowding out messages. Expand it for the full details and watch link.
 */
export function ChallengeMatchNotice({
  challenger,
  match,
  createdAt,
  compact = false,
  action,
}: {
  challenger: string;
  match: ChallengeMatch;
  createdAt: Date;
  /** The chat panel's dense rows. */
  compact?: boolean;
  /** A moderation control shown after the watch link. */
  action?: ReactNode;
}) {
  const closeChat = useCloseChatPanel();
  const isBattle = match.type !== "KESSEN";
  const Icon = isBattle ? Swords : Layers;
  const challengerName = match.type === "BATTLE" ? match.challengerName : challenger;
  const matchLabel =
    match.type === "BATTLE"
      ? BattleTypeLabels[match.battleType]
      : isBattle
        ? "Spar"
        : "Kessen duel";
  return (
    <details
      className={cn(
        "group rounded-md border border-dashed text-[12px]",
        compact ? "mx-[8px]" : "bg-popover mb-1",
      )}
    >
      <summary className="hover:bg-accent focus-visible:outline-ring flex min-h-[28px] cursor-pointer list-none items-center gap-[6px] rounded-md px-[8px] py-[4px] focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
        <Icon className="h-[14px] w-[14px] shrink-0 text-orange-600" aria-hidden />
        <span className="min-w-0 flex-1 truncate">
          <b>{challengerName}</b> vs <b>{match.opponentName}</b>
          <span className="text-muted-foreground"> · {matchLabel}</span>
        </span>
        <ChevronRight
          className="h-[14px] w-[14px] shrink-0 transition-transform group-open:rotate-90"
          aria-hidden
        />
        <span className="sr-only">Match details</span>
      </summary>
      <div className="flex flex-wrap items-center gap-[8px] border-t border-dashed px-[8px] py-[6px]">
        <p className="min-w-0 flex-1 basis-full break-words">
          <b>{challengerName}</b> and <b>{match.opponentName}</b> started{" "}
          {match.type === "BATTLE" ? "a battle" : isBattle ? "a spar" : "a Kessen duel"}
          {match.type === "BATTLE" && (
            <span className="text-muted-foreground"> · {matchLabel}</span>
          )}
        </p>
        {/* Locale and timezone differ between server and browser. */}
        <time
          dateTime={createdAt.toISOString()}
          className="text-muted-foreground mr-auto"
          suppressHydrationWarning
        >
          {formatDateTime(createdAt)}
        </time>
        <Button
          asChild
          variant="outline"
          className="h-[28px] shrink-0 px-[10px] text-[12px]"
        >
          <Link
            href={
              isBattle
                ? `/battlelog/${match.matchId}`
                : `/kessen/watch/${match.matchId}`
            }
            onNavigate={closeChat}
          >
            <Eye className="mr-[4px] h-[14px] w-[14px]" aria-hidden /> Watch
          </Link>
        </Button>
        {action}
      </div>
    </details>
  );
}

/** Closes the chat panel as a challenge link in it opens another page. */
const useCloseChatPanel = () => {
  const setPanel = useSetAtom(chatPanelAtom);
  return () =>
    setPanel((current) => (current.owner ? { ...current, owner: null } : current));
};

/** Who a challenge goes to, and the public conversation it is sent from, if any. */
export interface ChallengePanelProps {
  opponent: ChallengeOpponent;
  /** Announces the match there when it starts. */
  conversationId?: string | null;
}

/** Lets the surface holding a challenge control close when one of its links opens a page. */
export interface ChallengeNavigation {
  /** Called as a link here opens another page, e.g. to close the popover holding it. */
  onNavigate?: () => void;
}

/** Where a challenge shortcut is offered: the public conversation that announces its match, if any. */
export interface ChallengeFrom {
  conversationId: string | null;
}

/** The player a challenge goes to. */
export interface ChallengeOpponent {
  userId: string;
  username: string;
}
