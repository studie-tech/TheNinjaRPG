import { afterEach, describe, expect, it, vi } from "bun:test";
import { fetchWithRetry, withAbortTimeout } from "@/utils/http";

it("bounds streamed operations and releases timeout and caller-abort listeners on settlement", async () => {
  const caller = new AbortController();
  const remove = vi.spyOn(caller.signal, "removeEventListener");
  let requestSignal!: AbortSignal;
  const success = await withAbortTimeout(
    async (signal) => {
      requestSignal = signal;
      return "complete";
    },
    5,
    caller.signal,
  );
  expect(success).toBe("complete");
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(requestSignal.aborted).toBe(false);
  expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
  remove.mockRestore();
  const pending = withAbortTimeout(
    (signal) =>
      new Promise<void>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
    5,
  );
  await expect(pending).rejects.toMatchObject({ name: "TimeoutError" });
  const cancelled = withAbortTimeout(
    (signal) =>
      new Promise<void>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
    1_000,
    caller.signal,
  );
  caller.abort(new DOMException("Scene cancelled", "AbortError"));
  await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
});

// Tiny backoff so retry tests run in milliseconds with real timers
const FAST = { maxRetries: 3, baseDelayMs: 1, deadlineMs: 5_000 };

const okResponse = (body: string) => new Response(body, { status: 200 });

describe("fetchWithRetry", () => {
  const stubFetch = (mock: unknown) => {
    vi.spyOn(globalThis, "fetch").mockImplementation(mock as typeof fetch);
  };
  afterEach(() => vi.restoreAllMocks());

  it("returns the response on first success without retrying", async () => {
    const fetchMock = vi.fn(async () => okResponse("hello"));
    stubFetch(fetchMock);
    const response = await fetchWithRetry("https://example.test/a", {}, 1000, FAST);
    expect(await response.text()).toBe("hello");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries network errors and succeeds with a readable (unconsumed) body", async () => {
    let calls = 0;
    stubFetch(
      vi.fn(async () => {
        calls += 1;
        if (calls < 3) throw new TypeError("network error");
        return okResponse('{"value":42}');
      }),
    );
    const response = await fetchWithRetry("https://example.test/b", {}, 1000, FAST);
    // Each attempt is a fresh request, so the body is never pre-consumed
    expect(await response.json()).toEqual({ value: 42 });
    expect(calls).toBe(3);
  });

  it("treats non-2xx responses as failures and retries them", async () => {
    let calls = 0;
    stubFetch(
      vi.fn(async () => {
        calls += 1;
        return calls < 2 ? new Response("boom", { status: 503 }) : okResponse("ok");
      }),
    );
    const response = await fetchWithRetry("https://example.test/c", {}, 1000, FAST);
    expect(response.ok).toBe(true);
    expect(calls).toBe(2);
  });

  it("throws the HTTP error after exhausting retries", async () => {
    const fetchMock = vi.fn(async () => new Response("gone", { status: 500 }));
    stubFetch(fetchMock);
    await expect(
      fetchWithRetry("https://example.test/d", {}, 1000, FAST),
    ).rejects.toThrow("HTTP 500");
    // 1 initial + maxRetries attempts
    expect(fetchMock).toHaveBeenCalledTimes(1 + FAST.maxRetries);
  });
});
