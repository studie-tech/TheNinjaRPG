import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useArenaView } from "@/hooks/useArenaView";
import * as battleArena from "@/libs/battleArena";

const eventDescriptor = Object.getOwnPropertyDescriptor(globalThis, "PopStateEvent");
const navigationDescriptor = Object.getOwnPropertyDescriptor(window, "navigation");

describe("useArenaView", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "PopStateEvent", {
      configurable: true,
      value: window.PopStateEvent,
    });
    window.history.replaceState({}, "", "/battlearena");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    if (navigationDescriptor)
      Object.defineProperty(window, "navigation", navigationDescriptor);
    else Reflect.deleteProperty(window, "navigation");
    window.history.replaceState({}, "", "/");
    if (eventDescriptor)
      Object.defineProperty(globalThis, "PopStateEvent", eventDescriptor);
    else Reflect.deleteProperty(globalThis, "PopStateEvent");
  });

  it("reads the mode from the hash", () => {
    window.history.replaceState({}, "", "/battlearena#PVP%20Rank");
    const { result } = renderHook(() => useArenaView());
    expect(result.current.mode).toBe("PVP Rank");
  });

  it("opens a mode and returns to the overview", () => {
    const { result } = renderHook(() => useArenaView());
    expect(result.current.mode).toBeNull();
    act(() => result.current.openMode("Battle Pyramid"));
    expect(window.location.hash).toBe("#Battle%20Pyramid");
    expect(result.current.mode).toBe("Battle Pyramid");
    act(() => result.current.openOverview());
    expect(window.location.hash).toBe("");
    expect(window.location.pathname).toBe("/battlearena");
    expect(result.current.mode).toBeNull();
  });

  it("does not add history entries for the current mode or overview", () => {
    const { result } = renderHook(() => useArenaView());
    const initialLength = window.history.length;
    act(() => result.current.openOverview());
    expect(window.history.length).toBe(initialLength);
    act(() => result.current.openMode("Training"));
    const modeLength = window.history.length;
    act(() => result.current.openMode("Training"));
    expect(window.history.length).toBe(modeLength);
  });

  it("follows back navigation", () => {
    const { result } = renderHook(() => useArenaView());
    act(() => {
      window.history.replaceState({}, "", "/battlearena#Training");
      window.dispatchEvent(new window.PopStateEvent("popstate"));
    });
    expect(result.current.mode).toBe("Training");
  });

  it("follows a link elsewhere on the page that opens another mode", async () => {
    // A Next.js link writes the URL with a history push, which fires no window event.
    const navigation = new EventTarget();
    Object.defineProperty(window, "navigation", {
      configurable: true,
      value: navigation,
    });
    const { result, unmount } = renderHook(() => useArenaView());
    expect(result.current.mode).toBeNull();
    await act(async () => {
      window.history.pushState({}, "", "/battlearena#PVP%20Rank");
      navigation.dispatchEvent(new Event("currententrychange"));
      await Promise.resolve();
    });
    expect(result.current.mode).toBe("PVP Rank");
    unmount();
    // Unmounted views no longer listen.
    window.history.replaceState({}, "", "/battlearena#Training");
    navigation.dispatchEvent(new Event("currententrychange"));
    await Promise.resolve();
    expect(result.current.mode).toBe("PVP Rank");
  });

  it("drops a queued currententrychange microtask if unmounted before it runs", async () => {
    const navigation = new EventTarget();
    Object.defineProperty(window, "navigation", {
      configurable: true,
      value: navigation,
    });
    const { unmount } = renderHook(() => useArenaView());
    const parseSpy = vi.spyOn(battleArena, "arenaModeFromHash");
    window.history.pushState({}, "", "/battlearena#Training");
    navigation.dispatchEvent(new Event("currententrychange"));
    unmount();
    parseSpy.mockClear();
    await Promise.resolve();
    expect(parseSpy).not.toHaveBeenCalled();
  });
});
