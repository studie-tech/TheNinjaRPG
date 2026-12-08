import { afterEach, beforeEach, describe, expect, it, setSystemTime } from "bun:test";
import { cleanup, renderHook } from "@testing-library/react";
import { useItemsLastVisit } from "@/hooks/useItemsLastVisit";

const KEY = "items:seenAt:user-1";
const OPENED = new Date("2026-03-01T00:00:10Z").getTime();

describe("useItemsLastVisit", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setSystemTime(new Date(OPENED));
  });

  afterEach(() => {
    cleanup();
    setSystemTime();
    Reflect.deleteProperty(document, "visibilityState");
    window.localStorage.clear();
  });

  it("has no last visit at first and stores the server time of the page's own read", () => {
    const { result, rerender } = renderHook(
      ({ readAt }) => useItemsLastVisit("user-1", readAt, 10_000),
      { initialProps: { readAt: OPENED - 60_000 } },
    );
    expect(result.current).toBeNull();
    // A cached read shown while the page's own read runs was not seen on this visit.
    expect(window.localStorage.getItem(KEY)).toBeNull();
    rerender({ readAt: OPENED + 2_000 });
    expect(window.localStorage.getItem(KEY)).toBe("2026-03-01T00:00:02.000Z");
  });

  it("keeps the last visit for the whole visit while later reads are stored", () => {
    window.localStorage.setItem(KEY, "2026-02-01T00:00:00.000Z");
    const { result, rerender } = renderHook(
      ({ readAt }) => useItemsLastVisit("user-1", readAt, 0),
      { initialProps: { readAt: OPENED + 1_000 } },
    );
    expect(result.current).toEqual(new Date("2026-02-01T00:00:00Z"));
    expect(window.localStorage.getItem(KEY)).toBe("2026-03-01T00:00:11.000Z");
    rerender({ readAt: OPENED + 60_000 });
    expect(result.current).toEqual(new Date("2026-02-01T00:00:00Z"));
    expect(window.localStorage.getItem(KEY)).toBe("2026-03-01T00:01:10.000Z");
  });

  it("does not store a read that lands while the tab is hidden", () => {
    const setVisibility = (state: DocumentVisibilityState) =>
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => state,
      });
    window.localStorage.setItem(KEY, "2026-02-01T00:00:00.000Z");
    setVisibility("hidden");
    const { rerender } = renderHook(
      ({ readAt }) => useItemsLastVisit("user-1", readAt, 0),
      {
        initialProps: { readAt: OPENED + 1_000 },
      },
    );
    expect(window.localStorage.getItem(KEY)).toBe("2026-02-01T00:00:00.000Z");
    setVisibility("visible");
    rerender({ readAt: OPENED + 2_000 });
    expect(window.localStorage.getItem(KEY)).toBe("2026-03-01T00:00:12.000Z");
  });

  it("reads each character's own last visit", () => {
    window.localStorage.setItem(KEY, "2026-02-01T00:00:00.000Z");
    window.localStorage.setItem("items:seenAt:user-2", "2026-01-01T00:00:00.000Z");
    const { result, rerender } = renderHook(
      ({ userId }) => useItemsLastVisit(userId, OPENED - 1, 0),
      { initialProps: { userId: "user-1" as string | undefined } },
    );
    rerender({ userId: "user-2" });
    expect(result.current).toEqual(new Date("2026-01-01T00:00:00Z"));
    rerender({ userId: undefined });
    expect(result.current).toBeNull();
    // No read landed on these visits, so nothing was stored.
    expect(window.localStorage.getItem(KEY)).toBe("2026-02-01T00:00:00.000Z");
  });
});
