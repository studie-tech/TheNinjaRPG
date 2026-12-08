import { afterEach, beforeEach, describe, expect, it, setSystemTime } from "bun:test";
import { cleanup, renderHook } from "@testing-library/react";
import { useItemsVisit } from "@/hooks/useItemsVisit";

describe("useItemsVisit", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setSystemTime(new Date("2026-03-01T00:00:10Z"));
  });

  afterEach(() => {
    cleanup();
    setSystemTime();
    window.localStorage.clear();
  });

  it("starts without a last visit and stores this one in server time", () => {
    const { result } = renderHook(() => useItemsVisit("user-1", 10_000));
    expect(result.current).toEqual({
      userId: "user-1",
      seenAt: null,
      startedAt: new Date("2026-03-01T00:00:00Z"),
    });
    expect(window.localStorage.getItem("items:seenAt:user-1")).toBe(
      "2026-03-01T00:00:00.000Z",
    );
  });

  it("keeps the last visit for the whole visit and stores the time the page is left", () => {
    window.localStorage.setItem("items:seenAt:user-1", "2026-02-01T00:00:00.000Z");
    const { result, rerender, unmount } = renderHook(
      ({ timeDiff }) => useItemsVisit("user-1", timeDiff),
      { initialProps: { timeDiff: 0 } },
    );
    expect(result.current?.seenAt).toEqual(new Date("2026-02-01T00:00:00Z"));
    // A new clock offset does not restart the visit.
    rerender({ timeDiff: 5_000 });
    expect(result.current?.seenAt).toEqual(new Date("2026-02-01T00:00:00Z"));
    setSystemTime(new Date("2026-03-01T00:05:05Z"));
    unmount();
    expect(window.localStorage.getItem("items:seenAt:user-1")).toBe(
      "2026-03-01T00:05:00.000Z",
    );
  });

  it("reads each character's own last visit", () => {
    window.localStorage.setItem("items:seenAt:user-1", "2026-02-01T00:00:00.000Z");
    window.localStorage.setItem("items:seenAt:user-2", "2026-01-01T00:00:00.000Z");
    const { result, rerender } = renderHook(({ userId }) => useItemsVisit(userId, 0), {
      initialProps: { userId: "user-1" as string | undefined },
    });
    rerender({ userId: "user-2" });
    expect(result.current).toMatchObject({
      userId: "user-2",
      seenAt: new Date("2026-01-01T00:00:00Z"),
    });
    expect(window.localStorage.getItem("items:seenAt:user-1")).toBe(
      "2026-03-01T00:00:10.000Z",
    );
    rerender({ userId: undefined });
    expect(result.current).toBeNull();
  });
});
