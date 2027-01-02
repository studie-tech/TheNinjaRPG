import { expect, it, vi } from "bun:test";
import { createLeaseCache } from "@/libs/rendering/leaseCache";
import { deferred } from "../../setup/deferred";

it("bounds simultaneous resource loads and frees a queued slot after rejection", async () => {
  const first = deferred<number>(),
    second = deferred<number>();
  const load = vi.fn((key: string) =>
    key === "a" ? first.promise : key === "b" ? second.promise : Promise.resolve(3),
  );
  const cache = createLeaseCache({
    load,
    unload: async () => {},
    bytes: () => 1,
    idleBudget: 0,
    maxConcurrentLoads: 2,
  });
  const a = cache.acquire("a"),
    b = cache.acquire("b"),
    c = cache.acquire("c");
  const failed = a.resource.catch(() => undefined);
  await Promise.resolve();
  expect(load).toHaveBeenCalledTimes(2);
  first.reject(new Error("unavailable"));
  await failed;
  await expect(c.resource).resolves.toBe(3);
  second.resolve(2);
  await b.resource;
  for (const lease of [a, b, c]) lease.release();
});

it("skips a fully cancelled queued load and lets a later owner retry", async () => {
  const running = deferred<number>();
  const load = vi.fn((key: string) =>
    key === "active" ? running.promise : Promise.resolve(2),
  );
  const cache = createLeaseCache({
    load,
    unload: async () => {},
    bytes: () => 1,
    idleBudget: 10,
    maxConcurrentLoads: 1,
  });
  const active = cache.acquire("active");
  const a = cache.acquire("abandoned");
  const b = cache.acquire("abandoned");
  const next = cache.acquire("next");
  await Promise.resolve();
  active.release(AbortSignal.abort());
  a.release(AbortSignal.abort());
  a.release();
  b.release(AbortSignal.abort());
  running.resolve(1);
  await expect(active.resource).resolves.toBe(1);
  await expect(a.resource).rejects.toMatchObject({ name: "AbortError" });
  await expect(next.resource).resolves.toBe(2);
  expect(load.mock.calls).toEqual([["active"], ["next"]]);
  const retry = cache.acquire("abandoned");
  await expect(retry.resource).resolves.toBe(2);
  expect(load).toHaveBeenCalledTimes(3);
  next.release();
  retry.release();
});

it("retains queued loads for shared owners, reacquisition and deliberate warmup", async () => {
  const first = deferred<number>();
  const load = vi.fn((key: string) =>
    key === "first" ? first.promise : Promise.resolve(2),
  );
  const cache = createLeaseCache({
    load,
    unload: async () => {},
    bytes: () => 1,
    idleBudget: 10,
    maxConcurrentLoads: 1,
  });
  const blocker = cache.acquire("first");
  const shared = cache.acquire("shared");
  cache.acquire("shared").release(AbortSignal.abort());
  cache.acquire("again").release(AbortSignal.abort());
  const warm = cache.acquire("warm");
  const cancelled = cache.acquire("warm");
  warm.release();
  cancelled.release(AbortSignal.abort());
  const owner = new AbortController();
  const live = cache.acquire("live");
  live.release(owner.signal);
  owner.abort();
  const again = cache.acquire("again");
  first.resolve(1);
  await Promise.all([
    blocker.resource,
    shared.resource,
    again.resource,
    warm.resource,
    live.resource,
  ]);
  const warmed = cache.acquire("warm");
  await expect(warmed.resource).resolves.toBe(2);
  expect(load.mock.calls).toEqual([
    ["first"],
    ["shared"],
    ["again"],
    ["warm"],
    ["live"],
  ]);
  for (const lease of [blocker, shared, again, warmed]) lease.release();
});

it("unloads the resolved resource on eviction, including null", async () => {
  const unloaded: (object | null)[] = [];
  const cache = createLeaseCache({
    load: async () => (unloaded.length ? null : {}),
    unload: async (_key, resource) => {
      unloaded.push(resource);
    },
    bytes: () => 0,
    idleBudget: 0,
    idleLimit: 0,
  });
  const first = cache.acquire("image");
  const resource = await first.resource;
  first.release();
  expect(unloaded[0]).toBe(resource);
  const next = cache.acquire("image");
  await next.resource;
  next.release();
  expect(unloaded).toEqual([resource, null]);
});
