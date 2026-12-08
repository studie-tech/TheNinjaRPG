import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { prefetchMedia } from "@/utils/image";
import { swapProperty } from "../setup/browserGlobals";
import { deferred } from "../setup/deferred";

const images: HTMLImageElement[] = [];
let restoreImage: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  images.length = 0;
  restoreImage = swapProperty(
    globalThis,
    "Image",
    vi.fn(() => {
      const image = document.createElement("img");
      images.push(image);
      return image;
    }),
  );
});

afterEach(() => {
  restoreImage();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("prefetchMedia", () => {
  it.each(["headers", "body"])(
    "continues the queue after textures stall at their %s",
    async (stage) => {
      const signals: AbortSignal[] = [];
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async (_url, init) => {
          const signal = init?.signal ?? new AbortController().signal;
          signals.push(signal);
          if (signals.length > 2) return new Response("complete");
          const stalled = deferred<never>();
          signal.addEventListener("abort", () => stalled.reject(signal.reason), {
            once: true,
          });
          if (stage === "headers") return stalled.promise;
          const response = new Response();
          vi.spyOn(response, "arrayBuffer").mockImplementation(() => stalled.promise);
          return response;
        });
      const completed = vi.fn();
      const pending = prefetchMedia({ textures: ["first", "second", "third"] }).then(
        completed,
      );
      await Promise.resolve();
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock.mock.calls[0]?.[1]?.priority).toBe("low");
      vi.advanceTimersByTime(29_999);
      expect(signals.every((signal) => !signal.aborted)).toBe(true);
      expect(completed).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      await pending;
      expect(signals.slice(0, 2).every((signal) => signal.aborted)).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(completed).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(30_000);
      expect(signals[2]?.aborted).toBe(false);
    },
  );

  it("releases a stalled image and starts the next queued image", async () => {
    const completed = vi.fn();
    const pending = prefetchMedia({ images: ["first", "second"] }, 1).then(completed);
    const first = images[0]!;
    expect(first.fetchPriority).toBe("low");
    vi.advanceTimersByTime(29_999);
    expect(first.getAttribute("src")).toBe("first");
    expect(images).toHaveLength(1);
    vi.advanceTimersByTime(1);
    await Promise.resolve();
    expect(first.getAttribute("src")).toBeNull();
    expect(first.onload).toBeNull();
    expect(first.onerror).toBeNull();
    expect(images).toHaveLength(2);
    images[1]!.dispatchEvent(new window.Event("load"));
    await pending;
    expect(completed).toHaveBeenCalledTimes(1);
  });

  it.each(["load", "error"])(
    "cleans up an image after %s without cancelling it later",
    async (event) => {
      const clearTimer = vi.spyOn(globalThis, "clearTimeout");
      const pending = prefetchMedia({ images: ["image", "image"] });
      expect(images).toHaveLength(1);
      const image = images[0]!;
      image.dispatchEvent(new window.Event(event));
      await pending;
      expect(image.onload).toBeNull();
      expect(image.onerror).toBeNull();
      expect(clearTimer).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(30_000);
      expect(image.getAttribute("src")).toBe("image");
    },
  );
});
