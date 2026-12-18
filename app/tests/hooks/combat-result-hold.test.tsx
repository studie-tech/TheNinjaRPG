import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import type { PropsWithChildren } from "react";
import { useCombatResultHold } from "@/hooks/useCombatResultHold";
import { combatHeldResultAtom } from "@/utils/UserContext";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const mount = () => {
  const store = createStore();
  const wrapper = ({ children }: PropsWithChildren) => (
    <Provider store={store}>{children}</Provider>
  );
  return {
    store,
    ...renderHook(({ battleId }) => useCombatResultHold(battleId), {
      wrapper,
      initialProps: { battleId: "battle" },
    }),
  };
};

it("keeps results hidden for one second after the final replay catches up", () => {
  const { result } = mount();
  act(() => result.current.setHeldResultVersion(4));
  // Earlier snapshots cannot release the final result.
  act(() => result.current.onResultPresented(3));
  act(() => vi.advanceTimersByTime(2000));
  expect(result.current.heldResultVersion).toBe(4);
  act(() => result.current.onResultPresented(4));
  act(() => vi.advanceTimersByTime(999));
  expect(result.current.heldResultVersion).toBe(4);
  // Repeated scene reports must not restart the pause.
  act(() => result.current.onResultPresented(4));
  act(() => vi.advanceTimersByTime(1));
  expect(result.current.heldResultVersion).toBeUndefined();
});

it("shows the result at once when the player taps past the replay", () => {
  const { result } = mount();
  // Nothing is held outside a replay, so a tap there changes nothing.
  act(() => result.current.skipResultHold());
  expect(result.current.heldResultVersion).toBeUndefined();
  act(() => result.current.setHeldResultVersion(4));
  act(() => vi.advanceTimersByTime(300));
  act(() => result.current.skipResultHold());
  expect(result.current.heldResultVersion).toBeUndefined();
  // The replay's own pause, reported after the skip, cannot hold the result again.
  act(() => result.current.onResultPresented(4));
  act(() => vi.advanceTimersByTime(12000));
  expect(result.current.heldResultVersion).toBeUndefined();
});

it("releases results if the renderer never finishes", () => {
  const { result } = mount();
  act(() => result.current.setHeldResultVersion(4));
  act(() => vi.advanceTimersByTime(11999));
  expect(result.current.heldResultVersion).toBe(4);
  act(() => vi.advanceTimersByTime(1));
  expect(result.current.heldResultVersion).toBeUndefined();
});

it("cancels the final pause when the battle changes", () => {
  const { result, rerender } = mount();
  act(() => result.current.setHeldResultVersion(4));
  act(() => result.current.onResultPresented(4));
  act(() => vi.advanceTimersByTime(500));
  rerender({ battleId: "next-battle" });
  expect(result.current.heldResultVersion).toBeUndefined();
  act(() => result.current.setHeldResultVersion(2));
  act(() => vi.advanceTimersByTime(500));
  expect(result.current.heldResultVersion).toBe(2);
});

it("clears the shared hold and its timers when the battlefield unmounts", () => {
  const { store, result, unmount } = mount();
  act(() => result.current.setHeldResultVersion(4));
  act(() => result.current.onResultPresented(4));
  unmount();
  expect(store.get(combatHeldResultAtom)).toBeUndefined();
  store.set(combatHeldResultAtom, 7);
  act(() => vi.advanceTimersByTime(12000));
  expect(store.get(combatHeldResultAtom)).toBe(7);
});

const fireButtonClick = (button: HTMLButtonElement) => {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true });
  button.dispatchEvent(event);
  return event;
};

it("swallows only the single trailing click after skipping a held result", () => {
  const { result } = mount();
  const button = document.createElement("button");
  document.body.appendChild(button);
  let clicks = 0;
  button.addEventListener("click", () => {
    clicks++;
  });
  try {
    // Calling skip when nothing is held must not swallow later clicks.
    act(() => result.current.skipResultHold());
    expect(fireButtonClick(button).defaultPrevented).toBe(false);
    expect(clicks).toBe(1);

    // Skipping a held result drops the tap's trailing click, then lets the next click act.
    act(() => result.current.setHeldResultVersion(4));
    act(() => result.current.skipResultHold());
    expect(fireButtonClick(button).defaultPrevented).toBe(true);
    expect(clicks).toBe(1);
    expect(fireButtonClick(button).defaultPrevented).toBe(false);
    expect(clicks).toBe(2);
  } finally {
    button.remove();
  }
});

it("disarms the trailing-click guard on a new gesture, timeout, or unmount", () => {
  const button = document.createElement("button");
  document.body.appendChild(button);
  let clicks = 0;
  button.addEventListener("click", () => {
    clicks++;
  });
  try {
    const first = mount();
    act(() => first.result.current.setHeldResultVersion(4));
    act(() => first.result.current.skipResultHold());
    button.dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
    fireButtonClick(button);
    expect(clicks).toBe(1);

    act(() => first.result.current.setHeldResultVersion(4));
    act(() => first.result.current.skipResultHold());
    document.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    fireButtonClick(button);
    expect(clicks).toBe(2);

    act(() => first.result.current.setHeldResultVersion(4));
    act(() => first.result.current.skipResultHold());
    act(() => vi.advanceTimersByTime(500));
    fireButtonClick(button);
    expect(clicks).toBe(3);

    act(() => first.result.current.setHeldResultVersion(4));
    act(() => first.result.current.skipResultHold());
    first.unmount();
    fireButtonClick(button);
    expect(clicks).toBe(4);
  } finally {
    button.remove();
  }
});
