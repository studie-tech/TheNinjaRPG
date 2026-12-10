import { afterEach, beforeEach, describe, expect, it, setSystemTime } from "bun:test";
import { cleanup, renderHook } from "@testing-library/react";
import { useItemsLastVisit } from "@/hooks/useItemsLastVisit";
import { isNewItem } from "@/libs/itemsPage";

const KEY = "items:seenAt:user-1";
const OPENED = new Date("2026-03-01T00:00:10Z").getTime();

type Inventory = { isFetching: boolean; dataUpdatedAt: number; errorUpdatedAt: number };

/** The hook on an inventory query that starts fetching as the page opens. */
const renderVisit = (timeDiff = 0, userId = "user-1") =>
  renderHook(
    ({ inventory }: { inventory: Inventory }) =>
      useItemsLastVisit(userId, inventory, timeDiff),
    {
      initialProps: {
        inventory: {
          isFetching: true,
          dataUpdatedAt: OPENED - 60_000,
          errorUpdatedAt: 0,
        },
      },
    },
  );

const setVisibility = (state: DocumentVisibilityState) =>
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });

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

  it("has no last visit at first and stores the server time when its fetch starts", () => {
    const { result, rerender } = renderVisit(10_000);
    expect(result.current).toBeNull();
    // The cached read shown while the page's own fetch runs was not seen on this visit.
    expect(window.localStorage.getItem(KEY)).toBeNull();
    rerender({
      inventory: {
        isFetching: false,
        dataUpdatedAt: OPENED + 2_000,
        errorUpdatedAt: 0,
      },
    });
    expect(window.localStorage.getItem(KEY)).toBe("2026-03-01T00:00:00.000Z");
  });

  it("keeps an unseen delivery during a delayed response new on the next visit", () => {
    const { rerender, unmount } = renderVisit();
    const unseenReceipt = new Date(OPENED + 2_000);
    setSystemTime(new Date(OPENED + 5_000));
    rerender({
      inventory: {
        isFetching: false,
        dataUpdatedAt: OPENED + 5_000,
        errorUpdatedAt: 0,
      },
    });
    unmount();
    const { result } = renderVisit();
    expect(isNewItem(unseenReceipt, result.current)).toBe(true);
  });

  it("keeps the last visit for the whole visit while later fetches are stored", () => {
    window.localStorage.setItem(KEY, "2026-02-01T00:00:00.000Z");
    const { result, rerender } = renderVisit();
    expect(result.current).toEqual(new Date("2026-02-01T00:00:00Z"));
    rerender({
      inventory: {
        isFetching: false,
        dataUpdatedAt: OPENED + 1_000,
        errorUpdatedAt: 0,
      },
    });
    setSystemTime(new Date(OPENED + 30_000));
    rerender({
      inventory: { isFetching: true, dataUpdatedAt: OPENED + 1_000, errorUpdatedAt: 0 },
    });
    rerender({
      inventory: {
        isFetching: false,
        dataUpdatedAt: OPENED + 60_000,
        errorUpdatedAt: 0,
      },
    });
    expect(result.current).toEqual(new Date("2026-02-01T00:00:00Z"));
    expect(window.localStorage.getItem(KEY)).toBe("2026-03-01T00:00:40.000Z");
  });

  it("does not store a cache patch or a failed fetch", () => {
    const { rerender } = renderVisit();
    rerender({
      inventory: {
        isFetching: false,
        dataUpdatedAt: OPENED + 1_000,
        errorUpdatedAt: 0,
      },
    });
    // A merge patches the cache without fetching.
    rerender({
      inventory: {
        isFetching: false,
        dataUpdatedAt: OPENED + 5_000,
        errorUpdatedAt: 0,
      },
    });
    expect(window.localStorage.getItem(KEY)).toBe("2026-03-01T00:00:10.000Z");
    // A later fetch fails and leaves the patched data in place.
    rerender({
      inventory: { isFetching: true, dataUpdatedAt: OPENED + 5_000, errorUpdatedAt: 0 },
    });
    rerender({
      inventory: {
        isFetching: false,
        dataUpdatedAt: OPENED + 5_000,
        errorUpdatedAt: OPENED + 9_000,
      },
    });
    expect(window.localStorage.getItem(KEY)).toBe("2026-03-01T00:00:10.000Z");
  });

  it("does not store a fetch that ends without new data", () => {
    window.localStorage.setItem(KEY, "2026-02-01T00:00:00.000Z");
    const { rerender } = renderVisit();
    // A cancelled fetch leaves the cached read from before the page opened.
    rerender({
      inventory: {
        isFetching: false,
        dataUpdatedAt: OPENED - 60_000,
        errorUpdatedAt: 0,
      },
    });
    expect(window.localStorage.getItem(KEY)).toBe("2026-02-01T00:00:00.000Z");
  });

  it("does not store a fetch that completes while the tab is hidden", () => {
    window.localStorage.setItem(KEY, "2026-02-01T00:00:00.000Z");
    setVisibility("hidden");
    const { rerender } = renderVisit();
    rerender({
      inventory: {
        isFetching: false,
        dataUpdatedAt: OPENED + 1_000,
        errorUpdatedAt: 0,
      },
    });
    expect(window.localStorage.getItem(KEY)).toBe("2026-02-01T00:00:00.000Z");
    setVisibility("visible");
    setSystemTime(new Date(OPENED + 1_000));
    rerender({
      inventory: { isFetching: true, dataUpdatedAt: OPENED + 1_000, errorUpdatedAt: 0 },
    });
    rerender({
      inventory: {
        isFetching: false,
        dataUpdatedAt: OPENED + 2_000,
        errorUpdatedAt: 0,
      },
    });
    expect(window.localStorage.getItem(KEY)).toBe("2026-03-01T00:00:11.000Z");
  });

  it("reads each character's own last visit", () => {
    window.localStorage.setItem(KEY, "2026-02-01T00:00:00.000Z");
    window.localStorage.setItem("items:seenAt:user-2", "2026-01-01T00:00:00.000Z");
    const inventory = {
      isFetching: false,
      dataUpdatedAt: OPENED - 1,
      errorUpdatedAt: 0,
    };
    const { result, rerender } = renderHook(
      ({ userId }) => useItemsLastVisit(userId, inventory, 0),
      { initialProps: { userId: "user-1" as string | undefined } },
    );
    rerender({ userId: "user-2" });
    expect(result.current).toEqual(new Date("2026-01-01T00:00:00Z"));
    rerender({ userId: undefined });
    expect(result.current).toBeNull();
    // No fetch completed on these visits, so nothing was stored.
    expect(window.localStorage.getItem(KEY)).toBe("2026-02-01T00:00:00.000Z");
  });
});
