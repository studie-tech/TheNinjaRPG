"use client";

import { Layers, Loader2, Swords } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { KESSEN_CHALLENGE_EXPIRY_SECONDS, MAX_PLAYER_LEVEL } from "@/drizzle/constants";
import { errorText } from "@/hooks/kessen/settle";
import { useKessenHub } from "@/hooks/kessen/useKessenHub";
import { useKessenPvpLobby } from "@/hooks/kessen/useKessenPvpLobby";
import { useCreateSparChallenge } from "@/hooks/useSparChallenge";
import { OptionCheckbox } from "@/layout/battlearena/OptionCheckbox";
import type {
  ChallengeNavigation,
  ChallengeOpponent,
  ChallengePanelProps,
} from "@/layout/ChallengePlayer";
import type { MutationFeedback } from "@/layout/FeedbackAlert";
import { type DeckChoice, useDeckChoice } from "@/layout/kessen/hub/DeckPicker";
import {
  catalogLookup,
  defaultDeck,
  type KessenDeckSummary,
  summarizeDeck,
} from "@/layout/kessen/hub/hubData";
import Link from "@/layout/Link";
import { SPAR_EXPIRY_SECONDS } from "@/libs/combat/constants";
import { type DeckFaction, KESSEN_DECK_FACTIONS } from "@/libs/kessen/deck";
import { KESSEN_FACTION_NAMES } from "@/libs/kessen/packs";
import { cn } from "@/libs/shadui";

/**
 * The challenge panel's options: a spar in the arena and a friendly Kessen duel. Each
 * sends with one click and answers next to its button; the challenged player accepts on
 * the arena or Card Hall page as usual.
 */
export function ChallengeOptions(props: ChallengePanelProps & ChallengeNavigation) {
  return (
    <>
      <SparOption {...props} />
      <KessenOption {...props} />
    </>
  );
}

/** A spar with the arena's challenge options. */
function SparOption({
  opponent,
  conversationId,
  onNavigate,
}: ChallengePanelProps & ChallengeNavigation) {
  const { mutate, isPending } = useCreateSparChallenge();
  const [useRankedRules, setUseRankedRules] = useState(false);
  // A spar challenged from a conversation is announced there only when it can be watched.
  const [spectatable, setSpectatable] = useState(!!conversationId);
  const [feedback, setFeedback] = useState<MutationFeedback | null>(null);
  const send = () => {
    setFeedback(null);
    mutate(
      {
        targetId: opponent.userId,
        useRankedRules,
        spectatable,
        conversationId: conversationId ?? undefined,
      },
      {
        onSuccess: (data) => setFeedback(data),
        // A lost response may still have created the challenge.
        onError: (error) =>
          setFeedback({
            success: false,
            message: errorText(
              error,
              "The challenge could not be confirmed. Check the arena before sending it again.",
            ),
          }),
      },
    );
  };
  return (
    <ChallengeOption
      icon={<Swords className="h-[18px] w-[18px]" aria-hidden />}
      title="Spar"
      description={`Arena battle, no rewards or losses. Expires in ${SPAR_EXPIRY_SECONDS / 60} min.`}
      sendLabel={`Send ${opponent.username} a sparring challenge`}
      isSending={isPending}
      onSend={send}
      feedback={feedback}
      followUp={{ href: "/battlearena#Sparring", label: "Open the arena" }}
      onNavigate={onNavigate}
    >
      <div className="flex flex-col gap-[6px]">
        <OptionCheckbox
          checked={useRankedRules}
          onChange={setUseRankedRules}
          label="Ranked rules"
          hint={`Ranked loadouts, level ${MAX_PLAYER_LEVEL} stats, no LP rewards`}
          textClassName={OPTION_TEXT}
        />
        <OptionCheckbox
          checked={spectatable}
          onChange={setSpectatable}
          label="Allow spectators"
          hint="Announces the battle in Global tavern"
          textClassName={OPTION_TEXT}
        />
      </div>
    </ChallengeOption>
  );
}

/**
 * A friendly Kessen duel with a deck from the player's Card Hall. Until the first
 * Academy lesson is done the option explains where Kessen is learned instead.
 */
function KessenOption({
  opponent,
  conversationId,
  onNavigate,
}: ChallengePanelProps & ChallengeNavigation) {
  const { hub, catalog } = useKessenHub();
  const props = {
    icon: <Layers className="h-[18px] w-[18px]" aria-hidden />,
    title: "Kessen duel",
    description: `Friendly card duel, no rating or rewards. Expires in ${KESSEN_CHALLENGE_EXPIRY_SECONDS / 60} min.`,
    sendLabel: `Send ${opponent.username} a Kessen challenge`,
  };
  // The lesson comes from the hub alone, so it is explained whatever the catalog's state.
  if (hub.data?.needsLesson) {
    return (
      <ChallengeOption {...props} disabled>
        <p className="text-[12px]">
          Finish Lemu&apos;s first Academy lesson to duel players.{" "}
          <Link
            href="/kessen"
            className="font-semibold text-orange-600 hover:underline"
            onNavigate={onNavigate}
          >
            Open the Card Hall
          </Link>
        </p>
      </ChallengeOption>
    );
  }
  // A failed background refetch keeps the loaded decks usable.
  if ((!hub.data && hub.isError) || (!catalog.data && catalog.isError)) {
    return (
      <ChallengeOption {...props} disabled>
        <p className="text-destructive text-[12px]">
          Your decks could not be loaded.{" "}
          <button
            type="button"
            className="font-semibold underline"
            onClick={() => void Promise.all([hub.refetch(), catalog.refetch()])}
          >
            Try again
          </button>
        </p>
      </ChallengeOption>
    );
  }
  if (!hub.data || !catalog.data) {
    return (
      <ChallengeOption {...props} disabled isSending>
        <p className="text-muted-foreground text-[12px]">Loading your decks…</p>
      </ChallengeOption>
    );
  }
  const lookup = catalogLookup(catalog.data.cards);
  const decks = hub.data.decks.map((deck) =>
    summarizeDeck(deck, lookup, hub.data.owned),
  );
  return (
    <KessenChallenge
      {...props}
      opponent={opponent}
      conversationId={conversationId}
      decks={decks}
      defaultDeckId={defaultDeck(decks)?.id ?? null}
      loanerFaction={hub.data.loanerFaction}
      onNavigate={onNavigate}
    />
  );
}

/** The Kessen option once the decks are known: a deck choice and the send button. */
function KessenChallenge({
  opponent,
  conversationId,
  decks,
  defaultDeckId,
  loanerFaction,
  ...props
}: Pick<
  ChallengeOptionProps,
  "icon" | "title" | "description" | "sendLabel" | "onNavigate"
> & {
  opponent: ChallengeOpponent;
  conversationId?: string | null;
  decks: readonly KessenDeckSummary[];
  defaultDeckId: string | null;
  loanerFaction: DeckFaction;
}) {
  // The lobby itself is not read here; a confirmed challenge refreshes it if loaded.
  const { createChallenge, isChallenging } = useKessenPvpLobby(false);
  const choice = useDeckChoice(decks, defaultDeckId, loanerFaction);
  const [feedback, setFeedback] = useState<MutationFeedback | null>(null);
  const send = async () => {
    setFeedback(null);
    const outcome = await createChallenge({
      targetId: opponent.userId,
      deck: choice.source,
      conversationId: conversationId ?? undefined,
    });
    setFeedback({ success: outcome.ok, message: outcome.message });
  };
  return (
    <ChallengeOption
      {...props}
      isSending={isChallenging}
      onSend={() => void send()}
      feedback={feedback}
      followUp={{ href: "/kessen?tab=duels", label: "Open your duels" }}
    >
      <DeckSelect decks={decks} choice={choice} />
    </ChallengeOption>
  );
}

/** The duel deck as one select: playable saved decks, then a borrowed deck per faction. */
function DeckSelect({
  decks,
  choice,
}: {
  decks: readonly KessenDeckSummary[];
  choice: DeckChoice;
}) {
  const value = choice.deck ? choice.deck.id : `${BORROWED}${choice.borrowFaction}`;
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        if (next.startsWith(BORROWED))
          choice.borrow(next.slice(BORROWED.length) as DeckFaction);
        else choice.setValue(next);
      }}
    >
      <SelectTrigger className="h-[32px] text-[12px]" aria-label="Deck for the duel">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {decks.length > 0 && (
          <SelectGroup>
            <SelectLabel>Your decks</SelectLabel>
            {decks.map((deck) => (
              <SelectItem
                key={deck.id}
                value={deck.id}
                disabled={!deck.ready && !deck.fillable}
              >
                {deck.name}
                {deck.ready
                  ? ""
                  : deck.fillable
                    ? " + borrowed copies"
                    : " (not legal)"}
              </SelectItem>
            ))}
          </SelectGroup>
        )}
        <SelectGroup>
          <SelectLabel>Borrow a deck for today</SelectLabel>
          {KESSEN_DECK_FACTIONS.map((faction) => (
            <SelectItem key={faction} value={`${BORROWED}${faction}`}>
              Borrowed {KESSEN_FACTION_NAMES[faction]} deck
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

/**
 * One kind of challenge: icon, name, terms and its send button, the option's own
 * controls below, and the server's answer with a link to where the challenge is answered.
 */
function ChallengeOption({
  icon,
  title,
  description,
  sendLabel,
  isSending = false,
  disabled = false,
  onSend,
  feedback,
  followUp,
  onNavigate,
  children,
}: ChallengeOptionProps) {
  // A sent challenge stays sent: another tap would only duplicate or refuse it.
  const isSent = !!feedback?.success;
  return (
    <section
      aria-label={title}
      className="bg-card flex flex-col gap-[8px] rounded-lg border p-[8px]"
    >
      <div className="flex items-start gap-[8px]">
        <span className="bg-muted grid h-[32px] w-[32px] shrink-0 place-items-center rounded-md">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] leading-tight font-bold">{title}</p>
          <p className="text-muted-foreground text-[12px] leading-snug">
            {description}
          </p>
        </div>
        <Button
          className="h-[32px] shrink-0 px-[12px] text-[12px]"
          disabled={disabled || isSending || isSent}
          aria-label={isSent ? `${title} challenge sent` : sendLabel}
          onClick={onSend}
        >
          {isSending ? (
            <Loader2 className="h-[14px] w-[14px] animate-spin" aria-hidden />
          ) : isSent ? (
            "Sent"
          ) : (
            "Send"
          )}
        </Button>
      </div>
      {children}
      {feedback && (
        <p
          role={feedback.success ? "status" : "alert"}
          className={cn(
            "text-[12px]",
            feedback.success
              ? "text-green-700 dark:text-green-400"
              : "text-destructive",
          )}
        >
          {feedback.message}{" "}
          {feedback.success && followUp && (
            <Link
              href={followUp.href}
              className="font-semibold text-orange-600 hover:underline"
              onNavigate={onNavigate}
            >
              {followUp.label}
            </Link>
          )}
        </p>
      )}
    </section>
  );
}

/** The spar settings' type, matching an option's description line. */
const OPTION_TEXT = "text-[12px] leading-snug";

/** Select values of the borrowed decks, followed by the faction. */
const BORROWED = "borrowed:";

interface ChallengeOptionProps extends ChallengeNavigation {
  icon: ReactNode;
  title: string;
  description: string;
  sendLabel: string;
  isSending?: boolean;
  disabled?: boolean;
  onSend?: () => void;
  feedback?: MutationFeedback | null;
  followUp?: { href: string; label: string };
  children?: ReactNode;
}
