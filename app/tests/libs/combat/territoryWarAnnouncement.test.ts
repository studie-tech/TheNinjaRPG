import { afterEach, describe, expect, it, vi } from "bun:test";
import * as Sentry from "@sentry/nextjs";
import { updateBattle } from "@/libs/combat/database";
import type { CombatResult } from "@/libs/combat/types";
import type { DrizzleClient } from "@/server/db";
import * as announcementBroadcast from "@/server/utils/announcementBroadcast";
import * as territoryWar from "@/server/utils/territoryWar";
import { afterTasks } from "../../setup/after";
import { deferred } from "../../setup/deferred";
import { guardianVictory } from "../../setup/territoryWar";

const fakeClient = () => {
  const tx = {
    delete: () => ({ where: async () => ({ rowsAffected: 1 }) }),
  };
  return {
    transaction: async <T>(run: (database: typeof tx) => Promise<T>) => run(tx),
  } as unknown as DrizzleClient;
};

const winningResult = { didWin: 1, friendsLeft: 0, targetsLeft: 0 } as CombatResult;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("updateBattle Territory War announcement deferral", () => {
  it("returns before broadcasting in a request scope and delivers when the deferred task runs", async () => {
    const client = fakeClient();
    const notify = vi
      .spyOn(territoryWar, "notifyTerritoryWarChanged")
      .mockResolvedValue(undefined);
    vi.spyOn(territoryWar, "settleTerritoryWarCombat").mockResolvedValue(42);
    const broadcast = vi
      .spyOn(announcementBroadcast, "broadcastAnnouncement")
      .mockResolvedValue(10);

    const tasks: Array<() => unknown> = [];
    const claimed = await afterTasks.run(tasks, () =>
      updateBattle(client, winningResult, "player-0", guardianVictory(), 0),
    );

    expect(claimed?.battleOver).toBe(true);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(broadcast).not.toHaveBeenCalled();
    expect(tasks).toHaveLength(1);

    await tasks[0]!();
    expect(broadcast).toHaveBeenCalledTimes(1);
    expect(broadcast).toHaveBeenCalledWith(client, 42);
  });

  it("awaits the broadcast directly when invoked outside a request scope", async () => {
    const client = fakeClient();
    vi.spyOn(territoryWar, "notifyTerritoryWarChanged").mockResolvedValue(undefined);
    vi.spyOn(territoryWar, "settleTerritoryWarCombat").mockResolvedValue(42);
    const broadcast = vi
      .spyOn(announcementBroadcast, "broadcastAnnouncement")
      .mockResolvedValue(10);

    const claimed = await updateBattle(
      client,
      winningResult,
      "player-0",
      guardianVictory(),
      0,
    );

    expect(claimed?.battleOver).toBe(true);
    expect(broadcast).toHaveBeenCalledTimes(1);
    expect(broadcast).toHaveBeenCalledWith(client, 42);
  });

  it("logs and flushes Sentry before resolving when the deferred broadcast fails", async () => {
    const client = fakeClient();
    vi.spyOn(territoryWar, "notifyTerritoryWarChanged").mockResolvedValue(undefined);
    vi.spyOn(territoryWar, "settleTerritoryWarCombat").mockResolvedValue(42);
    const failure = new Error("broadcast failed");
    vi.spyOn(announcementBroadcast, "broadcastAnnouncement").mockRejectedValue(failure);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const capture = vi.spyOn(Sentry, "captureException").mockReturnValue("event-id");
    const { promise: flushGate, resolve: finishFlush } = deferred<boolean>();
    const flush = vi.spyOn(Sentry, "flush").mockReturnValue(flushGate);

    const tasks: Array<() => unknown> = [];
    const claimed = await afterTasks.run(tasks, () =>
      updateBattle(client, winningResult, "player-0", guardianVictory(), 0),
    );

    expect(claimed?.battleOver).toBe(true);
    expect(tasks).toHaveLength(1);

    let finished = false;
    const running = Promise.resolve(tasks[0]!()).then(() => {
      finished = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(finished).toBe(false);
    expect(consoleError).toHaveBeenCalledWith(failure);
    expect(capture).toHaveBeenCalledWith(failure, {
      extra: {
        message: "Territory War announcement not delivered",
        notificationId: 42,
      },
    });
    expect(flush).toHaveBeenCalledTimes(1);

    finishFlush(true);
    await running;
    expect(finished).toBe(true);
  });
});
