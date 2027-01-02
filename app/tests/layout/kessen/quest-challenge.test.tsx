import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { KessenQuestChallenge } from "@/layout/KessenQuestChallenge";
import type { KessenDeckSummary } from "@/layout/kessen/hub/hubData";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";

const DECK: KessenDeckSummary = {
  id: "deck-1",
  name: "Frost Wall",
  faction: "HYORIN",
  leaderName: "Hisame",
  provision: 150,
  budget: 160,
  cards: 25,
  ready: true,
  fillable: true,
  problem: null,
};

const CHALLENGE = {
  quest: { id: "q1", name: "Cards at Dusk" },
  objective: {
    id: "duel",
    task: "win_kessen_challenge",
    npcKey: "kazehiko",
    tier: "standard",
    description: "",
    sector: 724,
    longitude: 10,
    latitude: 7,
    hideLocation: false,
  },
  done: false,
  available: true,
  atLocation: true,
} as unknown as NonNullable<ComponentProps<typeof KessenQuestChallenge>["challenge"]>;

const renderBriefing = (
  patch: Partial<ComponentProps<typeof KessenQuestChallenge>> = {},
) => {
  const onStart = vi.fn();
  render(
    <KessenQuestChallenge
      challenge={CHALLENGE}
      opponent={undefined}
      decks={[DECK]}
      defaultDeckId={DECK.id}
      loanerFaction="HYORIN"
      isStarting={false}
      error={null}
      onStart={onStart}
      {...patch}
    />,
  );
  return { onStart };
};

beforeEach(() => {
  installBrowserGlobals({ scrollIntoView: true, resizeObserver: true });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

describe("KessenQuestChallenge", () => {
  it("offers the deck picker and a seat when nothing is unfinished", () => {
    const { onStart } = renderBriefing();
    fireEvent.click(screen.getByRole("button", { name: /Take a seat/ }));
    expect(onStart).toHaveBeenCalledWith({ source: "saved", deckId: DECK.id });
  });

  it("leads back to an unfinished duel and says why the seat is closed", () => {
    const onOpen = vi.fn();
    const { onStart } = renderBriefing({
      resume: {
        label: "Resume your duel vs Rival",
        unfinished: "Your duel against Rival",
        isThisDuel: false,
        isPlayerDuel: true,
        onOpen,
      },
    });
    expect(
      screen.getByText(
        "Your duel against Rival is unfinished. Finish or concede it before you take a seat.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Take a seat/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Concede/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Resume your duel vs Rival/ }));
    expect(onOpen).toHaveBeenCalled();
    expect(onStart).not.toHaveBeenCalled();
  });

  it("offers to concede another NPC match and take the seat in its place", () => {
    const onOpen = vi.fn();
    const { onStart } = renderBriefing({
      resume: {
        label: "Resume vs Lemu",
        unfinished: "Your match against Lemu",
        isThisDuel: false,
        isPlayerDuel: false,
        onOpen,
      },
    });
    expect(
      screen.getByText(
        "Your match against Lemu is unfinished. Resume it, or concede it to take a seat.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Take a seat/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Resume vs Lemu/ }));
    expect(onOpen).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Concede it and take a seat/ }));
    expect(screen.getByText("Concede your match against Lemu?")).toBeTruthy();
    expect(onStart).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Concede and challenge/ }));
    expect(onStart).toHaveBeenCalledWith({ source: "saved", deckId: DECK.id }, true);
  });

  it("leads back to its own duel left for the hall without asking to concede it", () => {
    const onOpen = vi.fn();
    renderBriefing({
      resume: {
        label: "Resume vs Kazehiko",
        unfinished: "Your match against Kazehiko",
        isThisDuel: true,
        isPlayerDuel: false,
        onOpen,
      },
    });
    expect(screen.getByText("This duel is under way.")).toBeTruthy();
    expect(screen.queryByText(/Finish or concede/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Take a seat/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Concede/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Return to the table/ }));
    expect(onOpen).toHaveBeenCalled();
  });

  it("points a player still in the Academy to Lemu's lessons", () => {
    renderBriefing({ academy: { completed: 2, total: 6 } });
    expect(screen.getByText(/rest of the game: 2 of 6 lessons done/)).toBeTruthy();
    const link = screen.getByRole("link", { name: "Open the Academy" });
    expect(link.getAttribute("href")).toBe("/kessen?tab=play");
  });

  it("greets newcomers and leaves the Academy out for graduates and once the duel is won", () => {
    renderBriefing({ academy: { completed: 0, total: 6 } });
    expect(screen.getByText(/New to Kessen\?/)).toBeTruthy();
    cleanup();
    renderBriefing({ academy: null });
    expect(screen.queryByRole("link", { name: "Open the Academy" })).toBeNull();
    cleanup();
    renderBriefing({
      academy: { completed: 0, total: 6 },
      challenge: { ...CHALLENGE, done: true } as typeof CHALLENGE,
    });
    expect(screen.queryByRole("link", { name: "Open the Academy" })).toBeNull();
    expect(
      screen.getByText("The duel is done. Continue the quest in your logbook."),
    ).toBeTruthy();
  });

  it("keeps the briefing compact across inactive, singular and active mercy states", () => {
    renderBriefing();
    expect(screen.getByText("Opponent deck")).toBeTruthy();
    expect(screen.getByText("90% of yours")).toBeTruthy();
    expect(
      screen.getByText(
        /After 3 full matches without a win today, finish another with at least one round won\./,
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Mercy rule active today/)).toBeNull();
    cleanup();

    renderBriefing({ lossesToday: 0 });
    expect(
      screen.getByText(
        /After 3 full matches without a win today, finish another with at least one round won\./,
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/0 of 3/)).toBeNull();
    cleanup();

    renderBriefing({ lossesToday: 2 });
    expect(
      screen.getByText(
        /After 3 full matches without a win today \(2 of 3\), finish another with at least one round won\./,
      ),
    ).toBeTruthy();
    cleanup();

    renderBriefing({
      challenge: {
        ...CHALLENGE,
        objective: { ...CHALLENGE.objective, deckShare: 0, mercyLosses: 1 },
      } as typeof CHALLENGE,
      lossesToday: 0,
    });
    expect(screen.getByText("Signature deck")).toBeTruthy();
    expect(
      screen.getByText(
        /After 1 full match without a win today, finish another with at least one round won\./,
      ),
    ).toBeTruthy();
    cleanup();

    renderBriefing({ lossesToday: 3 });
    expect(
      screen.getByText(
        "Mercy rule active today: finish a match with at least one round won to complete the duel.",
      ),
    ).toBeTruthy();
    expect(screen.getByText(/^Face Kazehiko, who builds a deck/)).toBeTruthy();
    expect(screen.queryByText(/Win a best-of-three match/)).toBeNull();
  });
});
