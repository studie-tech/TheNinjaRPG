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
