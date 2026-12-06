import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as navigation from "next/navigation";
import { Suspense } from "react";
import KessenWatchPage from "@/app/[shell]/kessen/watch/[matchid]/page";
import * as kessenDuel from "@/hooks/kessen/useKessenDuel";
import * as kessenHub from "@/hooks/kessen/useKessenHub";
import { startKessenDuelRecording } from "@/libs/kessen/duelReplay";
import { createMatch } from "@/libs/kessen/engine";
import { KessenWatchScreen } from "@/screens/kessen/watch/KessenWatchScreen";
import * as userContext from "@/utils/UserContext";
import type { KessenPvpMatchPayload, KessenPvpPlayer } from "@/validators/kessen";
import { KESSEN_SEED_CATALOG } from "../../libs/kessen/fixtures/catalog";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";

let router = { push: vi.fn(), replace: vi.fn() };

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  router = { push: vi.fn(), replace: vi.fn() };
  vi.spyOn(navigation, "useRouter").mockReturnValue(router as never);
  vi.spyOn(userContext, "useRequiredUserInfo").mockReturnValue({
    data: "viewer",
  } as never);
  // The catalog stays loading, so the table itself never mounts in this suite.
  vi.spyOn(kessenHub, "useKessenCatalog").mockReturnValue({
    data: undefined,
    error: null,
    isFetching: true,
    refetch: vi.fn(),
  } as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

describe("Watching a Kessen duel", () => {
  it("sends a player seated in the live duel to their own table", async () => {
    const view = await renderWatch(duel({ players: [player("viewer"), player("b")] }));
    expect(router.replace).toHaveBeenCalledWith("/kessen?tab=duels");
    expect(view.getByText("Taking your seat")).toBeTruthy();
  });

  it("keeps other players and seated players of a finished duel watching", async () => {
    await renderWatch(duel({ players: [player("a"), player("b")] }));
    await renderWatch(
      duel({ status: "CONCEDED", players: [player("viewer"), player("b")] }),
    );
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("keeps the live table through the result and offers its replay afterward", async () => {
    const { active, ended, recording } = recordedDuel();
    const watched = mockWatched(active);
    const view = render(<KessenWatchScreen params={{ matchid: active.id }} />);
    await waitFor(() =>
      expect(view.container.querySelector(".kessen-match")).toBeTruthy(),
    );
    const table = view.container.querySelector(".kessen-match");
    watched.mockReturnValue({ ...mockWatchedValue(ended), replay: recording } as never);
    view.rerender(<KessenWatchScreen params={{ matchid: active.id }} />);
    expect(view.container.querySelector(".kessen-match") === table).toBe(true);
    expect(view.getByRole("heading", { name: "b won" })).toBeTruthy();
    expect(view.queryByRole("slider", { name: "Replay position" })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Watch replay" }));
    await waitFor(() =>
      expect(view.getByRole("slider", { name: "Replay position" })).toBeTruthy(),
    );
    expect(
      (view.getByRole("slider", { name: "Replay position" }) as HTMLInputElement).value,
    ).toBe("0");
  });

  it("opens a finished duel directly at the start of its replay", async () => {
    const { ended, recording } = recordedDuel();
    mockWatched(ended).mockReturnValue({
      ...mockWatchedValue(ended),
      replay: recording,
    } as never);
    const view = render(<KessenWatchScreen params={{ matchid: ended.id }} />);
    await waitFor(() =>
      expect(view.getByRole("slider", { name: "Replay position" })).toBeTruthy(),
    );
    expect(
      (view.getByRole("slider", { name: "Replay position" }) as HTMLInputElement).value,
    ).toBe("0");
    expect(view.queryByRole("heading", { name: "b won" })).toBeNull();
  });
});

const mockWatchedValue = (match: KessenPvpMatchPayload) => ({
  data: { match, log: null },
  match,
  log: null,
  error: null,
  isFetching: false,
  refetch: vi.fn(),
});

const mockWatched = (match: KessenPvpMatchPayload) => {
  vi.spyOn(kessenHub, "useKessenCatalog").mockReturnValue({
    data: { cards: KESSEN_SEED_CATALOG },
  } as never);
  return vi
    .spyOn(kessenDuel, "useWatchedKessenDuel")
    .mockReturnValue(mockWatchedValue(match) as never);
};

const recordedDuel = () => {
  const deck = KESSEN_SEED_CATALOG.filter((card) => card.kind === "UNIT")
    .slice(0, 20)
    .map((card) => card.id);
  const state = createMatch({
    seed: "watch-result",
    cards: KESSEN_SEED_CATALOG,
    seats: [
      { leaderId: null, deck },
      { leaderId: null, deck },
    ],
  });
  const recording = { ...startKessenDuelRecording(state), steps: [{ round: 2 }] };
  const active = duel({
    seat: 0,
    version: 1,
    view: recording.start,
    players: [player("a"), player("b")],
    clock: {
      deadline: null,
      acting: [],
      serverNow: new Date(),
      turnSeconds: 60,
      mulliganSeconds: 30,
      timeouts: [0, 0],
      maxTimeouts: 3,
    },
    borrowed: [],
    result: null,
  });
  const ended: KessenPvpMatchPayload = {
    ...active,
    version: 2,
    status: "CONCEDED",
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
  return { active, ended, recording };
};

/** The page for one watched duel, with its route params resolved. */
const renderWatch = async (match: KessenPvpMatchPayload) => {
  vi.spyOn(kessenDuel, "useWatchedKessenDuel").mockReturnValue({
    data: { match, log: null },
    match,
    log: null,
    error: null,
    isFetching: false,
    refetch: vi.fn(),
  } as never);
  const params = Promise.resolve({ matchid: match.id });
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(
      <Suspense fallback={null}>
        <KessenWatchPage params={params} />
      </Suspense>,
    );
  });
  return view;
};

const player = (userId: string): KessenPvpPlayer => ({
  userId,
  username: userId,
  avatar: null,
  level: 1,
  villageName: null,
  rating: null,
});

const duel = (patch: Partial<KessenPvpMatchPayload>): KessenPvpMatchPayload =>
  ({
    id: "duel-1",
    kind: "FRIENDLY",
    status: "ACTIVE",
    ...patch,
  }) as KessenPvpMatchPayload;
