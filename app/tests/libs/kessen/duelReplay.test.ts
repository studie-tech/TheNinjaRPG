import { describe, expect, it } from "bun:test";
import { greedyDecide } from "@/libs/kessen/ai";
import {
  appendKessenDuelRecording,
  kessenDuelReplayFrames,
  startKessenDuelRecording,
} from "@/libs/kessen/duelReplay";
import { actingSeats, applyAction, createMatch, viewFor } from "@/libs/kessen/engine";
import { KESSEN_SEED_CATALOG } from "./fixtures/catalog";

const createDuel = () => {
  const leader = KESSEN_SEED_CATALOG.find((card) => card.kind === "LEADER");
  const deck = KESSEN_SEED_CATALOG.filter((card) => card.kind === "UNIT")
    .slice(0, 10)
    .flatMap((card) => [card.id, card.id, card.id]);
  return createMatch({
    seed: "duel-recording",
    cards: KESSEN_SEED_CATALOG,
    seats: [
      { leaderId: leader?.id ?? null, deck },
      { leaderId: leader?.id ?? null, deck },
    ],
  });
};

describe("Kessen duel recording", () => {
  it("reconstructs every committed public board exactly, including round transitions", () => {
    let state = createDuel();
    let recording = startKessenDuelRecording(state);
    const expected = [viewFor(state, null)];
    for (let turn = 0; turn < 300 && state.phase !== "over"; turn++) {
      const seat = actingSeats(state)[0];
      if (seat === undefined) throw new Error("Missing acting seat");
      const action = greedyDecide(viewFor(state, seat), seat);
      const result = applyAction(state, seat, action);
      if (!result.ok) throw new Error(result.reason);
      const previous = JSON.stringify(recording);
      const next = appendKessenDuelRecording(recording, state, result.state);
      expect(JSON.stringify(recording)).toBe(previous);
      recording = next;
      state = result.state;
      expected.push(viewFor(state, null));
    }
    expect(state.phase).toBe("over");
    expect(expected.at(-1)?.history.length).toBeGreaterThan(1);
    expect(kessenDuelReplayFrames(JSON.parse(JSON.stringify(recording)))).toEqual(
      expected,
    );
  });

  it("never records hand identities, deck order, seed or random state", () => {
    const state = createDuel();
    const recording = startKessenDuelRecording(state);
    const serialized = JSON.stringify(recording);
    expect(recording.start.seats.map((zone) => zone.hand)).toEqual([null, null]);
    expect(recording.start.inst).toEqual({});
    for (const zone of state.seats) {
      for (const id of [...zone.hand, ...zone.deck])
        expect(serialized).not.toContain(id);
    }
    expect(serialized).not.toContain(state.seed);
    expect(recording.start).not.toHaveProperty("rng");
    expect(recording.start.seats[0]).not.toHaveProperty("deck");
  });

  it("records a decision with no board change so concessions still have a final position", () => {
    const state = createDuel();
    const recording = appendKessenDuelRecording(
      startKessenDuelRecording(state),
      state,
      state,
    );
    expect(recording.steps).toEqual([{}]);
    expect(kessenDuelReplayFrames(recording)).toEqual([
      viewFor(state, null),
      viewFor(state, null),
    ]);
  });
});
