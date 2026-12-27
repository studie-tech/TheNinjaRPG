import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, act as reactAct, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import { WorldStageContext } from "@/hooks/useWorldStage";
import { tdToggledMode } from "@/layout/TowerDefenseHud";
import { TowerDefensePlayfield } from "@/layout/TowerDefensePlayfield";
import { TD_COORD_SCALE } from "@/libs/towerDefense/balance";
import { createRun, type TdState } from "@/libs/towerDefense/sim";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

type PlayfieldProps = ComponentProps<typeof TowerDefensePlayfield>;
type ArenaProps = ComponentProps<PlayfieldProps["Arena"]>;

beforeEach(() => {
  installBrowserGlobals();
});

afterEach(() => {
  cleanup();
  restoreBrowserGlobals();
});

const newState = () =>
  createRun({ seed: "modes", startWave: 1, bestWave: 0, level: 1, dojo: {} });

/** A playing run around `state`, with an arena that only hands back its tap handler. */
const renderPlayfield = (
  state: TdState,
  sources?: PlayfieldProps["sources"],
  world = false,
) => {
  let arenaSources: ArenaProps["sources"];
  const act = vi.fn(() => true);
  let onTap: ArenaProps["onTap"] | undefined;
  const Arena = (props: ArenaProps) => {
    arenaSources = props.sources;
    onTap = props.onTap;
    return null;
  };
  const run = {
    phase: "playing",
    hud: state,
    runId: "run",
    act,
    getSession: () => ({ state }),
    setPaused: () => undefined,
    pauses: [],
    paused: false,
    speed: 1,
    setSpeed: () => undefined,
    advance: () => undefined,
    unsaved: false,
    outcome: null,
    leave: () => undefined,
    retryClaim: () => undefined,
  } as unknown as PlayfieldProps["run"];
  const view = render(
    <WorldStageContext value={world ? () => undefined : null}>
      <TowerDefensePlayfield
        run={run}
        Arena={Arena}
        sources={sources}
        appearance={{} as PlayfieldProps["appearance"]}
        sfxOn={false}
        playSound={() => undefined}
        isGuest
      />
    </WorldStageContext>,
  );
  const tap = (x: number, y: number) =>
    reactAct(() => {
      onTap?.({ x, y }, {});
    });
  return { view, act, tap, arenaSources };
};

it("passes the live model directory to the arena when provided", () => {
  const sources = async () => ({});
  expect(renderPlayfield(newState(), sources).arenaSources).toBe(sources);
});

it("leaves standalone runs on the bundled character index", () => {
  expect(renderPlayfield(newState()).arenaSources).toBeUndefined();
});

it("keeps single, maximum and distributed purchases on the world playfield", () => {
  const state = newState();
  state.ryo = 100;
  const { view, act } = renderPlayfield(state, undefined, true);
  const damage = view.getByRole("button", { name: /^Damage/ });
  fireEvent.click(damage);
  expect(act).toHaveBeenLastCalledWith(["buy", "damage"]);
  fireEvent.click(view.getByRole("button", { name: "Buy ×1" }));
  fireEvent.click(damage);
  expect(act).toHaveBeenLastCalledWith(["max", "damage"]);
  fireEvent.click(view.getByRole("button", { name: "Spend all" }));
  expect(act).toHaveBeenLastCalledWith(["spend"]);
});

const pressKey = (key: string) => fireEvent.keyDown(window, { key });

describe("TowerDefensePlayfield blink and tag keys", () => {
  it("opens blink with B once it has recharged, and the next tap blinks", () => {
    const { view, act, tap } = renderPlayfield(newState());
    pressKey("b");
    expect(view.getByText(/Tap where to blink/)).toBeTruthy();
    tap(1, 2);
    expect(act).toHaveBeenCalledWith(["blink", TD_COORD_SCALE, 2 * TD_COORD_SCALE]);
    expect(view.queryByText(/Tap where to blink/)).toBeNull();
  });

  it("closes blink with a second B, and T switches to placing a tag", () => {
    const { view } = renderPlayfield(newState());
    pressKey("b");
    expect(view.getByText(/Tap where to blink/)).toBeTruthy();
    pressKey("b");
    expect(view.queryByText(/Tap where to blink/)).toBeNull();
    pressKey("b");
    pressKey("t");
    expect(view.getByText(/Tap where to place a tag/)).toBeTruthy();
  });

  it("ignores B while blink recharges, so a tap aims instead of waiting on it", () => {
    const state = newState();
    state.hero.blinkReadyAt = state.tick + 20;
    const { view, act, tap } = renderPlayfield(state);
    pressKey("b");
    expect(view.queryByText(/Tap where to blink/)).toBeNull();
    tap(1, 2);
    // An empty spot only moves the aim, so nothing reaches the run.
    expect(act).not.toHaveBeenCalled();
  });

  it("ignores T once the hero has no tags left", () => {
    const state = newState();
    state.hero.trapCharges = 0;
    const { view } = renderPlayfield(state);
    pressKey("t");
    expect(view.queryByText(/Tap where to place a tag/)).toBeNull();
  });
});

describe("tdToggledMode", () => {
  it("closes its own mode even while the move is unavailable", () => {
    const state = newState();
    state.hero.blinkReadyAt = state.tick + 20;
    state.hero.trapCharges = 0;
    expect(tdToggledMode(state, "blink", "blink")).toBe("aim");
    expect(tdToggledMode(state, "trap", "trap")).toBe("aim");
  });

  it("keeps the current mode while the move is unavailable", () => {
    const state = newState();
    state.hero.blinkReadyAt = state.tick + 1;
    state.hero.trapCharges = 0;
    expect(tdToggledMode(state, "trap", "blink")).toBe("trap");
    expect(tdToggledMode(state, "blink", "trap")).toBe("blink");
    expect(tdToggledMode(null, "aim", "blink")).toBe("aim");
  });

  it("switches between blink and tag when both are ready", () => {
    const state = newState();
    expect(tdToggledMode(state, "trap", "blink")).toBe("blink");
    expect(tdToggledMode(state, "blink", "trap")).toBe("trap");
  });
});
