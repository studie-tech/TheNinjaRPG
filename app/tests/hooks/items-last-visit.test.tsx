import { afterEach, beforeEach, describe, expect, it, setSystemTime } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useItemsLastVisit } from "@/hooks/useItemsLastVisit";

const KEY = "items:seenAt:user-1";

const setVisibility = (state: DocumentVisibilityState) =>
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });

describe("useItemsLastVisit", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setSystemTime(new Date("2026-03-01T00:00:10Z"));
  });

  afterEach(() => {
    cleanup();
    setSystemTime();
    Reflect.deleteProperty(document, "visibilityState");
    window.localStorage.clear();
  });

  it("has no last visit at first and stores this one in server time", () => {
    const { result } = renderHook(() => useItemsLastVisit("user-1", 10_000));
    expect(result.current).toBeNull();
    expect(window.localStorage.getItem(KEY)).toBe("2026-03-01T00:00:00.000Z");
  });

  it("keeps the last visit for the whole visit and stores the time the page is left", () => {
    window.localStorage.setItem(KEY, "2026-02-01T00:00:00.000Z");
    const { result, rerender, unmount } = renderHook(
      ({ timeDiff }) => useItemsLastVisit("user-1", timeDiff),
      { initialProps: { timeDiff: 0 } },
    );
    expect(result.current).toEqual(new Date("2026-02-01T00:00:00Z"));
    // A new clock offset does not restart the visit.
    rerender({ timeDiff: 5_000 });
    expect(result.current).toEqual(new Date("2026-02-01T00:00:00Z"));
    setSystemTime(new Date("2026-03-01T00:05:05Z"));
    unmount();
    expect(window.localStorage.getItem(KEY)).toBe("2026-03-01T00:05:00.000Z");
  });

  it("stores the time when the tab is hidden or closed, and stops after leaving", () => {
    window.localStorage.setItem(KEY, "2026-02-01T00:00:00.000Z");
    const { result, unmount } = renderHook(() => useItemsLastVisit("user-1", 0));
    setSystemTime(new Date("2026-03-01T00:01:00Z"));
    setVisibility("visible");
    act(() => {
      document.dispatchEvent(new window.Event("visibilitychange"));
    });
    expect(window.localStorage.getItem(KEY)).toBe("2026-03-01T00:00:10.000Z");
    setVisibility("hidden");
    act(() => {
      document.dispatchEvent(new window.Event("visibilitychange"));
    });
    expect(window.localStorage.getItem(KEY)).toBe("2026-03-01T00:01:00.000Z");
    setSystemTime(new Date("2026-03-01T00:02:00Z"));
    act(() => {
      window.dispatchEvent(new window.Event("pagehide"));
    });
    expect(window.localStorage.getItem(KEY)).toBe("2026-03-01T00:02:00.000Z");
    // The marks stay while the page is open.
    expect(result.current).toEqual(new Date("2026-02-01T00:00:00Z"));
    unmount();
    window.localStorage.setItem(KEY, "kept");
    act(() => {
      window.dispatchEvent(new window.Event("pagehide"));
      document.dispatchEvent(new window.Event("visibilitychange"));
    });
    expect(window.localStorage.getItem(KEY)).toBe("kept");
  });

  it("reads each character's own last visit", () => {
    window.localStorage.setItem(KEY, "2026-02-01T00:00:00.000Z");
    window.localStorage.setItem("items:seenAt:user-2", "2026-01-01T00:00:00.000Z");
    const { result, rerender } = renderHook(
      ({ userId }) => useItemsLastVisit(userId, 0),
      { initialProps: { userId: "user-1" as string | undefined } },
    );
    rerender({ userId: "user-2" });
    expect(result.current).toEqual(new Date("2026-01-01T00:00:00Z"));
    expect(window.localStorage.getItem(KEY)).toBe("2026-03-01T00:00:10.000Z");
    rerender({ userId: undefined });
    expect(result.current).toBeNull();
  });
});
