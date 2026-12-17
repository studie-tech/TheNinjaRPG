import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as navigation from "next/navigation";
import { api } from "@/app/_trpc/client";
import * as Collection from "@/hooks/kessen/useKessenCollection";
import * as Duel from "@/hooks/kessen/useKessenDuel";
import * as Hub from "@/hooks/kessen/useKessenHub";
import * as Match from "@/hooks/kessen/useKessenMatch";
import * as Lobby from "@/hooks/kessen/useKessenPvpLobby";
import * as QuestDuelLosses from "@/hooks/kessen/useQuestDuelLosses";
import * as screenNavigation from "@/hooks/navigation";
import * as ContentBox from "@/layout/ContentBox";
import * as CircuitMap from "@/layout/kessen/hub/CircuitMap";
import * as DuelsPanel from "@/layout/kessen/hub/DuelsPanel";
import * as Motion from "@/layout/kessen/useKessenMotion";
import * as Link from "@/layout/Link";
import { academyProgress } from "@/libs/kessen/academy";
import { actingSeats, createMatch, viewFor } from "@/libs/kessen/engine";
import { KessenScreen } from "@/screens/kessen/KessenScreen";
import type { KessenHub, KessenPvpMatchPayload } from "@/validators/kessen";
import { KESSEN_SEED_CATALOG } from "../libs/kessen/fixtures/catalog";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { mockUserContextValue } from "../setup/userContext";

const hub: KessenHub = {
  progress: {
    lessonCompleted: true,
    starterGranted: true,
    starterFaction: null,
    seenKeywords: [],
  },
  owned: {},
  listed: {},
  packs: [],
  decks: [],
  circuit: [],
  today: { rewarded: 0, rewardedCap: 5, drops: 0, dropsCap: 5 },
  week: { firstWinPack: false },
  activeMatch: null,
  pendingPicks: [],
  academy: academyProgress({}, null),
  homeFaction: null,
  loanerFaction: "AKASUMI",
  needsLesson: false,
  needsStarter: false,
  pity: { epicIn: 1, legendaryIn: 1 },
  autoSellSurplus: false,
};
let params: URLSearchParams;
let onMatchFound: (id: string) => void;
let duelLoaded: boolean;
let duelPayload: KessenPvpMatchPayload;
let client: QueryClient;

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  localStorage.clear();
  params = new URLSearchParams();
  duelLoaded = false;
  duelPayload = rankedDuel();
  client = new QueryClient();
  mockUserContextValue({
    data: { userId: "player", role: "USER" },
    isClerkLoaded: true,
    isSignedIn: true,
  });
  vi.spyOn(navigation, "useSearchParams").mockImplementation(() => params as never);
  vi.spyOn(screenNavigation, "useNavigationRouter").mockReturnValue({
    replace: vi.fn(),
  } as never);
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ children, topRightContent, onBack }) => (
      <section>
        {onBack ? (
          <button type="button" onClick={onBack}>
            Back to hall
          </button>
        ) : null}
        {topRightContent}
        {children}
      </section>
    ),
  );
  vi.spyOn(Link, "default").mockImplementation(({ children, href, ...props }) => (
    <a href={String(href)} {...props}>
      {children}
    </a>
  ));
  const catalog = { data: { cards: [], packs: [] } };
  vi.spyOn(Hub, "useKessenHub").mockReturnValue({
    hub: { data: hub },
    catalog,
  } as never);
  vi.spyOn(Hub, "useKessenCatalog").mockReturnValue(catalog as never);
  vi.spyOn(Hub, "useStartKessenMatch").mockReturnValue({} as never);
  vi.spyOn(Collection, "useKessenCollection").mockReturnValue({} as never);
  vi.spyOn(Motion, "useKessenMotion").mockReturnValue(false);
  vi.spyOn(Match, "useKessenMatch").mockReturnValue({ match: null } as never);
  vi.spyOn(Lobby, "useKessenPvpLobby").mockReturnValue({
    lobby: { data: { activeMatch: null, challenges: [], queue: { queuedAt: 1 } } },
  } as never);
  vi.spyOn(Lobby, "useRankedQueuePolling").mockImplementation((_lobby, found) => {
    onMatchFound = found;
    return { message: null, clearMessage: vi.fn() };
  });
  vi.spyOn(Duel, "useKessenDuel").mockImplementation(
    (id) =>
      ({
        isPending: !!id && !duelLoaded,
        match: id && duelLoaded ? { ...duelPayload, id } : null,
      }) as never,
  );
  vi.spyOn(DuelsPanel, "DuelsPanel").mockReturnValue(<p>Ranked duel lobby</p>);
});

afterEach(() => {
  cleanup();
  client.clear();
  localStorage.clear();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

function Screen() {
  return (
    <api.Provider client={api.createClient({ links: [] })} queryClient={client}>
      <QueryClientProvider client={client}>
        <KessenScreen />
      </QueryClientProvider>
    </api.Provider>
  );
}

it("offers the next chapter without moving the player until they choose it", () => {
  const map = vi
    .spyOn(CircuitMap, "CircuitMap")
    .mockImplementation(({ mapImage }) => <p>{mapImage || "World"}</p>);
  const base = {
    name: "Pass",
    id: "pass",
    mapImage: "Pass map",
    complete: true,
    keys: ["gauntlet:guard"],
    count: 1,
    lockReason: null,
    completion: [],
  };
  const chapters = [
    base,
    {
      ...base,
      name: "Peak",
      id: "peak",
      mapImage: "Peak map",
      complete: false,
      count: 0,
      keys: ["gauntlet:peak:guard"],
    },
  ];
  vi.spyOn(Hub, "useKessenHub").mockReturnValue({
    hub: { data: { ...hub, chapters } },
    catalog: { data: { cards: [], packs: [] } },
  } as never);
  const view = render(<Screen />);
  const selector = view.getByRole("combobox", { name: /Circuit map/ });
  expect(map.mock.calls.at(-1)?.[0].mapImage).toBe("Peak map");
  chapters[1]!.complete = true;
  view.rerender(<Screen />);
  expect(map.mock.calls.at(-1)?.[0].mapImage).toBe("Peak map");
  fireEvent.change(selector, { target: { value: "" } });
  view.rerender(<Screen />);
  expect(map.mock.calls.at(-1)?.[0].mapImage).toBeUndefined();
  fireEvent.change(selector, { target: { value: "pass" } });
  expect(map.mock.calls.at(-1)?.[0].mapImage).toBe("Pass map");
  fireEvent.click(view.getByRole("button", { name: "Continue to Peak" }));
  expect(map.mock.calls.at(-1)?.[0].mapImage).toBe("Peak map");
  fireEvent.change(selector, { target: { value: "pass" } });
  expect(view.getByText(/Chapter complete!/)).toBeTruthy();
});
it.each([
  ["completed chapters", null, "Pass map"],
  ["locked chapters", "Beat Kazehiko.", undefined],
] as const)("opens the available map for %s", (_label, lockReason, mapImage) => {
  const map = vi.spyOn(CircuitMap, "CircuitMap").mockImplementation(() => <p>Map</p>);
  vi.spyOn(Hub, "useKessenHub").mockReturnValue({
    hub: {
      data: {
        ...hub,
        chapters: [
          {
            id: "pass",
            name: "Pass",
            mapImage: "Pass map",
            complete: !lockReason,
            keys: ["gauntlet:guard"],
            count: lockReason ? 0 : 1,
            lockReason,
            completion: [],
          },
        ],
      },
    },
    catalog: { data: { cards: [], packs: [] } },
  } as never);
  render(<Screen />);
  expect(map.mock.calls.at(-1)?.[0].mapImage).toBe(mapImage);
});
it.each([
  ["session loading", "Loading user data"],
  ["profile loading", "Loading user data"],
  ["no character", "Create a character"],
  ["profile error", "Your character could not be loaded. Try again in a moment."],
  ["hub loading", "Opening the Card Hall"],
  ["hub error", "The Card Hall could not be loaded: hub unavailable"],
  ["catalog loading", "Opening the Card Hall"],
  ["catalog error", "The Card Hall could not be loaded: catalog unavailable"],
])(
  "keeps Rules accessible during %s while Play retains its guard",
  async (state, guard) => {
    params.set("tab", "rules");
    mockUserContextValue({
      data:
        state.startsWith("profile") || state === "no character"
          ? undefined
          : { userId: "player", role: "USER" },
      isClerkLoaded: state !== "session loading",
      isSignedIn: true,
      status:
        state === "profile loading"
          ? "pending"
          : state === "profile error"
            ? "error"
            : "success",
    });
    const catalog = {
      data: state.startsWith("catalog") ? undefined : { cards: [], packs: [] },
      isError: state === "catalog error",
      error: new Error("catalog unavailable"),
      refetch: vi.fn(),
    };
    vi.spyOn(Hub, "useKessenHub").mockReturnValue({
      hub: {
        data: state.startsWith("hub") ? undefined : hub,
        isError: state === "hub error",
        error: state === "hub error" ? new Error("hub unavailable") : null,
        refetch: vi.fn(),
      },
      catalog,
    } as never);
    vi.spyOn(Hub, "useKessenCatalog").mockReturnValue(catalog as never);

    const view = render(<Screen />);
    expect(await view.findByRole("button", { name: "Play Kessen" })).toBeTruthy();
    expect(view.getByRole("link", { name: "How a match works" })).toBeTruthy();
    expect(view.queryByText(guard)).toBeNull();
    expect(view.queryByRole("button", { name: "Duels" })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Play" }));
    expect(view.getByText(guard)).toBeTruthy();
    expect(view.queryByRole("button", { name: "Play Kessen" })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Rules" }));
    expect(view.getByRole("button", { name: "Play Kessen" })).toBeTruthy();
  },
);

it("opens a ranked match found while reading Rules and closes to the duel lobby", async () => {
  localStorage.setItem("kessenTab", "Duels");
  const view = render(<Screen />);
  fireEvent.click(view.getByRole("button", { name: "Rules" }));
  expect(await view.findByRole("button", { name: "Play Kessen" })).toBeTruthy();

  act(() => onMatchFound("ranked-duel"));
  expect(view.getByText("Loading your duel")).toBeTruthy();
  expect(view.queryByRole("button", { name: "Play Kessen" })).toBeNull();
  duelLoaded = true;
  view.rerender(<Screen />);
  expect(
    await view.findByRole("region", { name: "Kessen against opponent, round 1" }),
  ).toBeTruthy();
  duelPayload = {
    ...duelPayload,
    version: 2,
    status: "CONCEDED",
    finishedAt: new Date(),
    clock: { ...duelPayload.clock, deadline: null, acting: [] },
    result: {
      winner: 1,
      outcome: "loss",
      endedBy: "concede",
      loserBy: 0,
      rating: null,
      reward: null,
      note: null,
      settling: false,
    },
  };
  view.rerender(<Screen />);
  fireEvent.click(await view.findByRole("button", { name: "Leave table" }));
  expect(view.getByText("Ranked duel lobby")).toBeTruthy();
  expect(view.getByRole("button", { name: "Duels" }).getAttribute("aria-current")).toBe(
    "true",
  );
});

it("returns a Rules section link to Rules after leaving the matched duel", async () => {
  params.set("tab", "rules");
  const view = render(<Screen />);
  expect(await view.findByRole("button", { name: "Play Kessen" })).toBeTruthy();
  act(() => onMatchFound("ranked-duel"));
  expect(view.getByText("Loading your duel")).toBeTruthy();
  duelLoaded = true;
  view.rerender(<Screen />);
  expect(
    await view.findByRole("region", { name: "Kessen against opponent, round 1" }),
  ).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Back to hall" }));
  expect(view.getByRole("button", { name: "Play Kessen" })).toBeTruthy();
  expect(view.getByRole("button", { name: "Rules" }).getAttribute("aria-current")).toBe(
    "true",
  );
});

it("passes server timeDiff to useQuestDuelLosses for UTC midnight rollover", () => {
  mockUserContextValue({
    data: { userId: "player", role: "USER" },
    isClerkLoaded: true,
    isSignedIn: true,
    timeDiff: 45_000,
  });
  const lossesSpy = vi
    .spyOn(QuestDuelLosses, "useQuestDuelLosses")
    .mockReturnValue(undefined);
  render(<Screen />);
  expect(lossesSpy).toHaveBeenCalled();
  expect(lossesSpy.mock.calls.at(-1)?.[3]).toBe(45_000);
});

it.each([
  [
    "open, available, at location",
    { atLocation: true, hideLocation: false, available: true, done: false },
    4,
  ],
  [
    "open, available, hidden location",
    { atLocation: false, hideLocation: true, available: true, done: false },
    4,
  ],
  [
    "elsewhere with visible location",
    { atLocation: false, hideLocation: false, available: true, done: false },
    0,
  ],
  [
    "locked behind an earlier objective",
    { atLocation: true, hideLocation: false, available: false, done: false },
    0,
  ],
  [
    "already completed",
    { atLocation: true, hideLocation: false, available: true, done: true },
    0,
  ],
] as const)(
  "passes mercyLosses to useQuestDuelLosses only when the briefing needs it (%s)",
  (_label, state, expectedMercyLosses) => {
    params.set("quest", "q1");
    params.set("objective", "duel");
    const earlierObjective = { id: "intro", task: "move_to_location" };
    const duelObjective = {
      id: "duel",
      task: "win_kessen_challenge",
      npcKey: "kazehiko",
      tier: "standard",
      mercyLosses: 4,
      description: "",
      sector: 724,
      longitude: 10,
      latitude: 7,
      hideLocation: state.hideLocation,
    };
    mockUserContextValue({
      data: {
        userId: "player",
        role: "USER",
        sector: state.atLocation ? 724 : 100,
        longitude: state.atLocation ? 10 : 1,
        latitude: state.atLocation ? 7 : 1,
        userQuests: [
          {
            questId: "q1",
            quest: {
              id: "q1",
              name: "Cards at Dusk",
              consecutiveObjectives: !state.available,
              content: {
                objectives: state.available
                  ? [duelObjective]
                  : [earlierObjective, duelObjective],
              },
            },
          },
        ],
        questData: [
          {
            id: "q1",
            goals: [
              ...(state.available ? [] : [{ id: "intro", done: false }]),
              { id: "duel", done: state.done },
            ],
          },
        ],
      },
      isClerkLoaded: true,
      isSignedIn: true,
    });
    const lossesSpy = vi
      .spyOn(QuestDuelLosses, "useQuestDuelLosses")
      .mockReturnValue(undefined);
    render(<Screen />);
    expect(lossesSpy).toHaveBeenCalled();
    expect(lossesSpy.mock.calls.at(-1)?.[2]).toBe(expectedMercyLosses);
  },
);

/** Complete engine state lets scene navigation exercise the real lazy-loaded table. */
function rankedDuel(): KessenPvpMatchPayload {
  const deck = Array.from({ length: 13 }, () => "kessen-musashi-ken-swordsman");
  const state = createMatch({
    seed: "scene:ranked",
    seats: [
      { leaderId: null, deck, shuffle: false },
      { leaderId: null, deck, shuffle: false },
    ],
    rules: { r1MulliganCap: 0 },
    cards: KESSEN_SEED_CATALOG,
  });
  const player = (userId: string) => ({
    userId,
    username: userId,
    avatar: null,
    level: 1,
    villageName: null,
    rating: 1000,
  });
  return {
    id: "ranked-duel",
    kind: "RANKED",
    version: 1,
    status: "ACTIVE",
    startedAt: new Date(),
    finishedAt: null,
    seat: 0,
    players: [player("player"), player("opponent")],
    view: viewFor(state, 0),
    clock: {
      deadline: new Date(Date.now() + 60_000),
      acting: actingSeats(state),
      serverNow: new Date(),
      turnSeconds: 60,
      mulliganSeconds: 30,
      timeouts: [0, 0],
      maxTimeouts: 3,
    },
    borrowed: [],
    result: null,
  };
}
