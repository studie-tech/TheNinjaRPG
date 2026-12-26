import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { CREATOR_USERNAME } from "@/drizzle/constants";
import { TravelStick } from "@/layout/map/TravelControls";
import {
  canPickMaskedPlayer,
  getTravelCharacterActions,
  TravelCharacterActions,
  travelActionAnchor,
  useTravelCharacterSelection,
} from "@/layout/TravelCharacterActions";
import type { TravelActorsSnapshot } from "@/libs/rendering/travelPlacements";
import type { SectorUser } from "@/libs/sector-map/world-types";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../setup/browserGlobals";

beforeEach(() => installBrowserGlobals({ resizeObserver: true }));
afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  await flushRadixFocus();
  restoreBrowserGlobals();
});

const target = {
  userId: "other",
  username: "Ninja",
  longitude: 5,
  latitude: 5,
  rank: "JONIN",
  status: "AWAKE",
  villageId: "village",
  allianceStatus: "ALLY",
  curHealth: 80,
  maxHealth: 100,
} as SectorUser;
const props = () => ({
  user: target,
  snapshot: {
    viewer: { userId: "self", rank: "JONIN", villageId: "village" } as NonNullable<
      TravelActorsSnapshot["viewer"]
    >,
    users: [target],
    friendlyAttack: true,
  },
  getBounds: () => new DOMRect(100, 100, 64, 96),
  boundary: document.body,
  onAction: vi.fn(),
  onClose: vi.fn(),
});

it("dispatches explicit profile, healing and attack actions without selecting the tile behind the figure", () => {
  const input = props();
  const view = render(<TravelCharacterActions {...input} />);
  for (const [label, kind] of [
    ["Profile Ninja", "info"],
    ["Heal Ninja", "heal"],
    ["Attack Ninja", "attack"],
  ]) {
    fireEvent.click(view.getByRole("button", { name: label }), { detail: 1 });
    expect(input.onAction).toHaveBeenLastCalledWith(kind, false);
  }
  fireEvent.click(view.getByRole("button", { name: "Profile Ninja" }), { detail: 0 });
  expect(input.onAction).toHaveBeenLastCalledWith("info", true);
  expect(view.getByRole("group", { name: "Ninja actions" })).toBeTruthy();
});

it("tabs from the canvas to the portalled actions without taking focus on hover", () => {
  const input = props();
  const boundary = document.createElement("div");
  const canvas = document.createElement("canvas");
  canvas.tabIndex = 0;
  boundary.append(canvas);
  const view = render(
    <div data-map-root="">
      <div ref={(slot) => slot?.append(boundary)} />
      <TravelStick steer={vi.fn()} />
    </div>,
  );
  canvas.focus();
  render(<TravelCharacterActions {...input} boundary={boundary} />);
  expect(document.activeElement).toBe(canvas);
  expect(fireEvent.keyDown(canvas, { key: "Tab", shiftKey: true })).toBe(true);
  expect(fireEvent.keyDown(canvas, { key: "Tab" })).toBe(false);
  const attack = view.getByRole("button", { name: "Attack Ninja" });
  expect(document.activeElement).toBe(attack);
  expect(input.onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(attack, { key: "Escape" });
  expect(input.onClose).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(canvas);
});

it("returns focus to the canvas when another player moves under the pointer", async () => {
  const input = props();
  const map = render(<canvas tabIndex={0} />);
  const canvas = map.container.querySelector("canvas")!;
  const actions = (user: SectorUser) => (
    <TravelCharacterActions
      {...input}
      boundary={map.container}
      user={user}
      snapshot={{ ...input.snapshot, users: [user] }}
      onAction={(kind) => input.onAction(kind, user.userId)}
    />
  );
  canvas.focus();
  const view = render(actions(target));
  fireEvent.keyDown(canvas, { key: "Tab" });
  const attack = view.getByRole("button", { name: "Attack Ninja" });
  expect(document.activeElement).toBe(attack);

  view.rerender(actions({ ...target, longitude: 6 }));
  expect(document.activeElement).toBe(attack);
  view.rerender(actions({ ...target, userId: "second", username: "Second" }));
  expect(document.activeElement).toBe(canvas);
  expect(input.onClose).not.toHaveBeenCalled();
  expect(attack.isConnected).toBe(false);
  expect(input.onAction).not.toHaveBeenCalled();

  fireEvent.keyDown(canvas, { key: "Tab" });
  const nextAttack = view.getByRole("button", { name: "Attack Second" });
  expect(document.activeElement).toBe(nextAttack);
  fireEvent.click(nextAttack);
  expect(input.onAction).toHaveBeenCalledWith("attack", "second");
  await act(flushRadixFocus);
  expect(document.activeElement).toBe(nextAttack);
});

it("returns focus to the canvas only when the action that disappears had focus", () => {
  const input = props();
  const map = render(<canvas tabIndex={0} />);
  const canvas = map.container.querySelector("canvas")!;
  const actions = (curHealth: number) => {
    const user = { ...target, curHealth };
    return (
      <TravelCharacterActions
        {...input}
        boundary={map.container}
        user={user}
        snapshot={{ ...input.snapshot, users: [user] }}
      />
    );
  };
  const view = render(actions(80));
  const attack = view.getByRole("button", { name: "Attack Ninja" });
  attack.focus();
  view.rerender(actions(100));
  expect(document.activeElement).toBe(attack);

  view.rerender(actions(80));
  view.getByRole("button", { name: "Heal Ninja" }).focus();
  view.rerender(actions(100));
  expect(document.activeElement).toBe(canvas);
  expect(input.onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(canvas, { key: "Tab" });
  expect(document.activeElement).toBe(attack);
});

it("fits action rows on the visible map when a close figure fills both sides", () => {
  const map = new DOMRect(11, 140, 368, 566);
  const close = new DOMRect(35.5, 426, 318.5, 747);
  for (const width of [44, 138]) {
    for (const viewport of [390, 350]) {
      const anchor = travelActionAnchor(close, map, width, viewport);
      expect(anchor.right + 4 + width).toBeLessThanOrEqual(
        Math.min(map.right, viewport) - 8,
      );
      expect(anchor.right).toBeGreaterThan(map.left);
      expect(anchor.top).toBe(close.top);
      expect(anchor.height).toBe(close.height);
    }
  }
  for (const x of [-90, 12, 309, 400]) {
    const actor = new DOMRect(x, 200, 64, 96);
    expect(travelActionAnchor(actor, map, 138, 390)).toBe(actor);
  }
});

it("keeps actions visible when the figure crosses the top-right map edge", async () => {
  const boundary = document.documentElement;
  const restoreWidth = swapProperty(boundary, "clientWidth", 640);
  const restoreHeight = swapProperty(boundary, "clientHeight", 480);
  try {
    const view = render(
      <TravelCharacterActions
        {...props()}
        boundary={boundary}
        getBounds={() => new DOMRect(600, -20, 64, 96)}
      />,
    );
    await act(flushRadixFocus);
    expect(view.getByRole("button", { name: "Attack Ninja" })).toBeTruthy();
  } finally {
    restoreWidth();
    restoreHeight();
  }
});

it("keeps masked names and profile links out of the action controls", () => {
  const view = render(
    <TravelCharacterActions
      {...props()}
      user={{ ...target, username: "HiddenAccountName", isMasked: true }}
    />,
  );
  expect(view.queryByRole("button", { name: /Profile/ })).toBeNull();
  expect(view.getByRole("button", { name: "Attack Ninja" })).toBeTruthy();
  expect(view.queryByText("HiddenAccountName")).toBeNull();
});

it("only picks masked players with an available action in the live roster", () => {
  const ally = {
    ...target,
    isMasked: true,
    username: "Mercenary",
    curHealth: target.maxHealth,
    warRelationship: "ALLY" as const,
  };
  const canPick = (users: SectorUser[], friendlyAttack = false) =>
    canPickMaskedPlayer(ally.userId, { ...props().snapshot, users, friendlyAttack });
  expect(canPick([ally])).toBe(false);
  expect(canPick([])).toBe(false);
  expect(canPick([ally], true)).toBe(true);
  expect(canPick([{ ...ally, isBanned: true }], true)).toBe(false);
  expect(canPick([{ ...ally, curHealth: 80 }])).toBe(true);
  expect(canPick([{ ...ally, warRelationship: "ENEMY" }])).toBe(true);
  expect(canPick([ally, { ...target, userId: "another" }])).toBe(true);
});

it("keeps village protectors informational even when other players share their tile", () => {
  const input = props();
  const protector = {
    ...target,
    userId: "duty:owner",
    username: "Patrol",
    isVillageDuty: true,
  };
  const view = render(
    <TravelCharacterActions
      {...input}
      user={protector}
      snapshot={{ ...input.snapshot, users: [target, protector] }}
    />,
  );
  expect(view.getByRole("button", { name: "Profile Patrol" })).toBeTruthy();
  expect(view.queryByRole("button", { name: /Attack|Heal/ })).toBeNull();
});

it("keeps hover actions reachable across empty space and dismisses them back on the map", () => {
  vi.useFakeTimers();
  const { result } = renderHook(useTravelCharacterSelection, { initialProps: 1 });
  const { onHover } = result.current;
  act(() => onHover("user:other", "mouse"));
  act(() => onHover(null, "mouse"));
  act(() => vi.advanceTimersByTime(150));
  expect(result.current.key).toBe("user:other");
  act(() => onHover(null, null));
  act(() => vi.advanceTimersByTime(500));
  expect(result.current.key).toBe("user:other");

  act(() => onHover(null, "mouse"));
  act(() => onHover("user:second", "mouse"));
  act(() => vi.advanceTimersByTime(500));
  expect(result.current.key).toBe("user:second");
  act(() => onHover(null, "mouse"));
  act(() => vi.advanceTimersByTime(500));
  expect(result.current.key).toBeUndefined();
});

it("keeps a tapped character selected across the gap to its actions", () => {
  vi.useFakeTimers();
  const { result, rerender } = renderHook(useTravelCharacterSelection, {
    initialProps: 1,
  });
  const { onHover, selectActor } = result.current;
  act(() => selectActor("user:other"));
  act(() => onHover("user:other", "mouse"));
  act(() => onHover(null, "mouse"));
  act(() => vi.advanceTimersByTime(500));
  expect(result.current.key).toBe("user:other");
  act(() => onHover("user:second", "mouse"));
  expect(result.current.key).toBe("user:second");
  act(() => onHover(null, "mouse"));
  act(() => selectActor(null));
  expect(result.current.key).toBeUndefined();

  act(() => selectActor("user:other"));
  act(() => onHover(null, null));
  expect(result.current.key).toBe("user:other");
  act(() => selectActor(null));
  expect(result.current.key).toBeUndefined();
  act(() => selectActor("user:other"));
  rerender(2);
  expect(result.current.key).toBeUndefined();
});

it("offers Scouting for crowds without exposing direct actions or overriding special figures", () => {
  const input = props();
  const snapshot = {
    ...input.snapshot,
    users: [target, { ...target, userId: "another" }],
  };
  expect(getTravelCharacterActions(target, input.snapshot).scout).toBe(false);
  expect(getTravelCharacterActions(target, snapshot)).toEqual({
    attack: false,
    heal: false,
    info: false,
    scout: true,
  });
  expect(
    getTravelCharacterActions({ ...target, username: CREATOR_USERNAME }, snapshot)
      .scout,
  ).toBe(false);
  expect(
    getTravelCharacterActions({ ...target, isVillageDuty: true }, snapshot).scout,
  ).toBe(false);
  const view = render(<TravelCharacterActions {...input} snapshot={snapshot} />);
  expect(view.queryByRole("group")).toBeNull();
});
