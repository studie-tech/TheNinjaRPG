import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { KessenDuelReplay } from "@/layout/kessen/match/DuelReplay";
import * as MatchView from "@/layout/kessen/match/MatchView";
import { startKessenDuelRecording } from "@/libs/kessen/duelReplay";
import { createMatch } from "@/libs/kessen/engine";
import type { KessenPvpMatchPayload } from "@/validators/kessen";
import { KESSEN_SEED_CATALOG } from "../../libs/kessen/fixtures/catalog";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(MatchView, "KessenMatchView").mockImplementation((props) => (
    <div>
      {props.playbackControls}
      <p>Round {props.payload.view.round}</p>
      <p>{props.payload.status}</p>
      <p>{props.spectating ? "Read only" : "Playable"}</p>
      <button type="button" onClick={props.onClose}>
        Leave table
      </button>
    </div>
  ));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const fixture = () => {
  const deck = KESSEN_SEED_CATALOG.filter((card) => card.kind === "UNIT")
    .slice(0, 20)
    .map((card) => card.id);
  const state = createMatch({
    seed: "transport",
    cards: KESSEN_SEED_CATALOG,
    seats: [
      { leaderId: null, deck },
      { leaderId: null, deck },
    ],
  });
  const recording = {
    ...startKessenDuelRecording(state),
    steps: [{ round: 2 }, { round: 3 }],
  };
  const match = {
    id: "recorded-duel",
    kind: "FRIENDLY",
    seat: 0,
    version: 3,
    view: recording.start,
    status: "CONCEDED",
    borrowed: [],
    players: [
      { userId: "a", username: "A" },
      { userId: "b", username: "B" },
    ],
    clock: { deadline: null, acting: [], timeouts: [0, 0] },
    result: null,
  } as unknown as KessenPvpMatchPayload;
  return { match, recording };
};

it("plays, pauses, seeks in both directions and restarts a read-only duel", () => {
  const { match, recording } = fixture();
  const close = vi.fn();
  const ui = render(
    <KessenDuelReplay
      match={match}
      recording={recording}
      catalog={[]}
      onClose={close}
    />,
  );
  expect(ui.getByText("Round 1")).toBeTruthy();
  expect(ui.getByText("Read only")).toBeTruthy();
  expect(
    ui.getByRole("button", { name: "Previous decision" }).hasAttribute("disabled"),
  ).toBe(true);
  fireEvent.click(ui.getByRole("button", { name: "Play replay" }));
  act(() => vi.advanceTimersByTime(1500));
  expect(ui.getByText("Round 2")).toBeTruthy();
  fireEvent.click(ui.getByRole("button", { name: "Pause replay" }));
  act(() => vi.advanceTimersByTime(3000));
  expect(ui.getByText("Round 2")).toBeTruthy();
  fireEvent.click(ui.getByRole("button", { name: "Next decision" }));
  expect(ui.getByText("CONCEDED")).toBeTruthy();
  expect(
    ui.getByRole("button", { name: "Next decision" }).hasAttribute("disabled"),
  ).toBe(true);
  fireEvent.change(ui.getByRole("slider", { name: "Replay position" }), {
    target: { value: "0" },
  });
  expect(ui.getByText("Round 1")).toBeTruthy();
  expect(ui.getByText("ACTIVE")).toBeTruthy();
  fireEvent.click(ui.getByRole("button", { name: "Next decision" }));
  fireEvent.click(ui.getByRole("button", { name: "Previous decision" }));
  expect(ui.getByText("Round 1")).toBeTruthy();
  fireEvent.click(ui.getByRole("button", { name: "Restart replay" }));
  act(() => vi.advanceTimersByTime(1500));
  expect(ui.getByText("Round 2")).toBeTruthy();
  act(() => vi.advanceTimersByTime(1500));
  expect(ui.getByText("CONCEDED")).toBeTruthy();
  expect(ui.getByRole("button", { name: "Play replay" })).toBeTruthy();
  fireEvent.click(ui.getByRole("button", { name: "Leave table" }));
  expect(close).toHaveBeenCalledTimes(1);
});
