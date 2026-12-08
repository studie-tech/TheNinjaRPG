import { afterEach, expect, it, vi } from "bun:test";
import * as Sentry from "@sentry/nextjs";
import type { Redis } from "@upstash/redis";
import type { CombatResult, ReturnedBattle } from "@/libs/combat/types";
import { createCombatCompletionStore } from "@/server/utils/combatCompletion";
import { makeCompleteBattle } from "../../setup/combat";
import { hasLocalRedis, startLocalRedis } from "../../setup/localRedis";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const fixture = () => {
  const entries = new Map<string, unknown>();
  const set = vi.fn(async (key: string, value: unknown, _options: { ex: number }) => {
    entries.set(key, value);
    return "OK";
  });
  const get = vi.fn(async (key: string) => entries.get(key) ?? null);
  const mget = vi.fn(async (...keys: string[]) =>
    keys.map((key) => entries.get(key) ?? null),
  );
  const store = createCombatCompletionStore({ get, set, mget } as unknown as Redis);
  const battle = makeCompleteBattle({
    id: "arena-result",
    battleType: "ARENA",
    updatedAt: new Date("2026-11-06T10:00:00Z"),
  }) as unknown as ReturnedBattle;
  const result = { outcome: "Won", money: 58, experience: 5.45 } as CombatResult;
  return { store, battle, result, get, mget, set, entries };
};

it("retains a dated arena result for ten minutes and permits repeated display without consuming it", async () => {
  const { store, battle, result, set } = fixture();
  await store.save("player", battle, result);
  expect(set.mock.calls[0]?.[2]).toEqual({ ex: 600 });
  const first = await store.recover("player", battle.id);
  expect(first).toEqual({ battle, result });
  expect(first?.battle.updatedAt).toBeInstanceOf(Date);
  expect(await store.recover("player", battle.id)).toEqual(first);
  expect(set).toHaveBeenCalledTimes(1);
});

it("never returns another player's receipt or a different battle's result", async () => {
  vi.useFakeTimers();
  const { store, battle, result } = fixture();
  await store.expect(battle, result);
  await store.save("player", battle, result);
  const otherPlayer = store.recover("other-player", battle.id);
  await Promise.resolve();
  vi.runAllTimers();
  expect(await otherPlayer).toBeNull();
  const otherBattle = store.recover("player", "another-battle");
  await Promise.resolve();
  vi.runAllTimers();
  expect(await otherBattle).toBeNull();
});

it("waits for the winning request to finish publishing its result", async () => {
  vi.useFakeTimers();
  const { store, battle, result } = fixture();
  await store.expect(battle, result);
  const recovery = store.recover("player", battle.id);
  await store.save("player", battle, result);
  vi.runAllTimers();
  expect(await recovery).toEqual({ battle, result });
});

it("answers a missing battle with one read when no finishing claim marked it pending", async () => {
  const { store, battle, mget } = fixture();
  const timeout = vi.spyOn(globalThis, "setTimeout");
  expect(await store.recover("player", battle.id)).toBeNull();
  expect(mget).toHaveBeenCalledTimes(1);
  expect(timeout).not.toHaveBeenCalled();
});

it("adds no receipt or pending writes for ongoing turns or other battle types", async () => {
  const { store, battle, result, set } = fixture();
  await store.expect(battle, null);
  await store.expect({ ...battle, battleType: "COMBAT" }, result);
  await store.save("player", battle, null);
  await store.save("player", { ...battle, battleType: "COMBAT" }, result);
  expect(set).not.toHaveBeenCalled();
});

it("marks a finishing arena battle pending for a bounded time", async () => {
  const { store, battle, result, set } = fixture();
  await store.expect(battle, result);
  expect(set).toHaveBeenCalledWith(expect.stringContaining(battle.id), 1, { ex: 30 });
});

it("keeps committed action responses usable when receipt storage is unavailable", async () => {
  const { store, battle, result, mget, set } = fixture();
  const report = vi.spyOn(Sentry, "captureException").mockReturnValue("event");
  set.mockRejectedValue(new Error("Redis unavailable"));
  mget.mockRejectedValue(new Error("Redis unavailable"));
  await expect(store.expect(battle, result)).resolves.toBeUndefined();
  await expect(store.save("player", battle, result)).resolves.toBeUndefined();
  expect(await store.recover("player", battle.id)).toBeNull();
  expect(mget).toHaveBeenCalledTimes(1);
  expect(report).toHaveBeenCalledTimes(3);
});

it.skipIf(!hasLocalRedis)(
  "round trips through the production Redis client with a bounded expiry",
  async () => {
    const { redis, close } = await startLocalRedis("combat-completion");
    const { battle, result } = fixture();
    const store = createCombatCompletionStore(redis);
    try {
      await store.expect(battle, result);
      await store.save("player", battle, result);
      expect(await store.recover("player", battle.id)).toEqual({ battle, result });
      expect(await store.recover("player", "unmarked-battle")).toBeNull();
      const [key] = await redis.keys("combat-completion:*");
      expect(key).toBeDefined();
      const ttl = await redis.ttl(key!);
      expect(ttl).toBeGreaterThan(590);
      expect(ttl).toBeLessThanOrEqual(600);
    } finally {
      close();
    }
  },
);
