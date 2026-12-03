import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type Pusher from "pusher-js";
import type { PropsWithChildren } from "react";
import type { RouterInputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import type { BattleAction } from "@/drizzle/schema";
import { useBattleReplay } from "@/hooks/useBattleReplay";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

type Input = RouterInputs["combat"]["getBattleReplay"];
const clients: QueryClient[] = [];

beforeEach(() => {
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: testApi.useUtils,
    combat: testApi.combat,
  });
});
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((queryClient) => queryClient.clear());
  vi.restoreAllMocks();
});

const row = (
  version: number,
  complete = false,
  battleId = "recording",
): BattleAction => ({
  id: `${battleId}-${version}`,
  battleId,
  battleVersion: version,
  battleRound: version + 1,
  actionId: "wait",
  userId: "hero",
  createdAt: new Date(0),
  updatedAt: new Date(0),
  description: "Wait",
  appliedEffects: [],
  replay: { format: 2, kind: "step", previousVersion: version - 1, complete },
});

const emitter = () => {
  const handlers = new Map<string, Set<(data: never) => void>>();
  return {
    bind: (name: string, handler: (data: never) => void) => {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name)!.add(handler);
    },
    unbind: (name: string, handler: (data: never) => void) => {
      handlers.get(name)?.delete(handler);
    },
    emit: (name: string, data?: unknown) => {
      for (const handler of handlers.get(name) ?? []) handler(data as never);
    },
  };
};

const setup = (initial: BattleAction[] = [row(-1), row(0)], borrowed = false) => {
  let rows = initial;
  let fail = false;
  let hold: Promise<void> | undefined;
  const channel = { ...emitter(), subscribed: false };
  const connection = emitter();
  const subscribe = vi.fn(() => channel);
  const unsubscribe = vi.fn();
  const pusher = {
    channel: vi.fn(() => (borrowed ? channel : undefined)),
    subscribe,
    unsubscribe,
    connection,
  } as unknown as Pusher;
  mockUserContextValue({ pusher });
  const read = vi.fn(async (path: string, unknownInput: unknown) => {
    if (path !== "combat.getBattleReplay") throw new Error(`Unexpected read: ${path}`);
    const input = unknownInput as Input;
    if (fail) throw new Error("Updates unavailable");
    const selected = rows.filter(
      (entry) =>
        entry.battleId === input.battleId && entry.battleVersion > (input.cursor ?? -2),
    );
    const page = selected.slice(0, 100);
    const response = {
      entries: page,
      nextCursor: selected.length > 100 ? page.at(-1)?.battleVersion : undefined,
    };
    if (hold) await hold;
    return response;
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  clients.push(queryClient);
  const trpcClient = fakeTrpcClient(read);
  const wrapper = ({ children }: PropsWithChildren) => (
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      {children}
    </TrpcTestProviders>
  );
  const view = renderHook(({ battleId }) => useBattleReplay(battleId), {
    wrapper,
    initialProps: { battleId: "recording" },
  });
  return {
    ...view,
    read,
    channel,
    connection,
    subscribe,
    unsubscribe,
    setRows: (next: BattleAction[]) => {
      rows = next;
    },
    setFail: (next: boolean) => {
      fail = next;
    },
    setHold: (next: Promise<void> | undefined) => {
      hold = next;
    },
    inputs: () => read.mock.calls.map(([, input]) => input as Input),
  };
};

const settled = async (test: ReturnType<typeof setup>, length: number) => {
  await waitFor(() => {
    expect(test.result.current.entries).toHaveLength(length);
    expect(test.result.current.query.isFetching).toBe(false);
    expect(test.result.current.isSyncing).toBe(false);
  });
};

it("retains loaded pages and reads only the overlapping tail on battle notifications", async () => {
  const initial = Array.from({ length: 205 }, (_, i) => row(i - 1));
  const test = setup(initial);
  await settled(test, 205);
  const firstPage = test.result.current.query.data!.pages[0];
  const before = test.read.mock.calls.length;
  test.setRows([...initial, row(204), row(205)]);
  await act(async () => test.channel.emit("event", { version: 206 }));
  await settled(test, 207);
  expect(test.inputs().slice(before)).toEqual([{ battleId: "recording", cursor: 202 }]);
  expect(test.result.current.query.data!.pages[0]).toBe(firstPage);
  expect(new Set(test.result.current.entries.map((entry) => entry.id)).size).toBe(207);
  expect(test.inputs().filter((input) => input.cursor === undefined)).toHaveLength(1);
});

it("drains a missed notification gap in bounded pages without rereading the prefix", async () => {
  const test = setup();
  await settled(test, 2);
  const before = test.read.mock.calls.length;
  test.setRows(Array.from({ length: 254 }, (_, i) => row(i - 1)));
  await act(async () => test.channel.emit("pusher:subscription_succeeded"));
  await settled(test, 254);
  expect(
    test
      .inputs()
      .slice(before)
      .map((input) => input.cursor),
  ).toEqual([-1, 99, 199]);
  expect(test.result.current.isLiveConnected).toBe(true);
});

it("coalesces overlapping notifications and catches a change committed during a tail read", async () => {
  const test = setup();
  await settled(test, 2);
  const gate = deferred<void>();
  test.setHold(gate.promise);
  test.setRows([row(-1), row(0), row(1)]);
  const before = test.read.mock.calls.length;
  await act(async () => test.channel.emit("event"));
  await waitFor(() => expect(test.result.current.isSyncing).toBe(true));
  test.setRows([row(-1), row(0), row(1), row(2)]);
  await act(async () => {
    test.channel.emit("event");
    test.channel.emit("event");
    test.setHold(undefined);
    gate.resolve();
  });
  await settled(test, 4);
  expect(
    test
      .inputs()
      .slice(before)
      .map((input) => input.cursor),
  ).toEqual([-1, 0]);
});

it("retains the recording on update failure and retries the tail explicitly", async () => {
  const test = setup();
  await settled(test, 2);
  test.setFail(true);
  await act(async () => test.channel.emit("event"));
  await waitFor(() =>
    expect(test.result.current.syncError?.message).toContain("Updates unavailable"),
  );
  expect(test.result.current.entries).toHaveLength(2);
  test.setFail(false);
  test.setRows([row(-1), row(0), row(1, true)]);
  await act(async () => {
    await test.result.current.sync();
  });
  await settled(test, 3);
  expect(test.result.current.complete).toBe(true);
  expect(test.result.current.syncError).toBeUndefined();
  const before = test.read.mock.calls.length;
  await act(async () => {
    test.channel.emit("event");
    window.dispatchEvent(new window.Event("focus"));
    await test.result.current.sync();
  });
  expect(test.read.mock.calls.length).toBe(before);
  expect(test.unsubscribe).not.toHaveBeenCalled();
  test.unmount();
  expect(test.unsubscribe).toHaveBeenCalledWith("recording");
});

it("recovers on focus once per recovery window and replaces an overlapping final row", async () => {
  const test = setup();
  await settled(test, 2);
  test.setRows([row(-1), row(0, true)]);
  const before = test.read.mock.calls.length;
  await act(async () => {
    window.dispatchEvent(new window.Event("focus"));
    window.dispatchEvent(new window.Event("online"));
  });
  await waitFor(() => expect(test.result.current.complete).toBe(true));
  expect(test.result.current.entries).toHaveLength(2);
  expect(test.read.mock.calls.length - before).toBe(1);
});

it("does not put a late response from another battle into the active recording", async () => {
  const test = setup();
  await settled(test, 2);
  const gate = deferred<void>();
  test.setRows([
    row(-1),
    row(0),
    row(1),
    row(-1, false, "other"),
    row(0, true, "other"),
  ]);
  test.setHold(gate.promise);
  await act(async () => test.channel.emit("event"));
  await waitFor(() => expect(test.result.current.isSyncing).toBe(true));
  test.setHold(undefined);
  test.rerender({ battleId: "other" });
  await settled(test, 2);
  await act(async () => gate.resolve());
  expect(test.result.current.entries.every((entry) => entry.battleId === "other")).toBe(
    true,
  );
  expect(test.result.current.complete).toBe(true);
});

it("keeps another consumer's battle subscription and clears connection status on disconnect", async () => {
  const test = setup(undefined, true);
  await settled(test, 2);
  expect(test.subscribe).not.toHaveBeenCalled();
  await act(async () => test.channel.emit("pusher:subscription_succeeded"));
  await waitFor(() => expect(test.result.current.isLiveConnected).toBe(true));
  act(() => test.connection.emit("state_change", { current: "disconnected" }));
  expect(test.result.current.isLiveConnected).toBe(false);
  test.unmount();
  expect(test.unsubscribe).not.toHaveBeenCalled();
  const reads = test.read.mock.calls.length;
  test.channel.emit("event");
  expect(test.read.mock.calls.length).toBe(reads);
});

it("reopens a cached recording with a tail read instead of replaying every page", async () => {
  const initial = Array.from({ length: 205 }, (_, i) => row(i - 1));
  const test = setup([...initial, row(-1, false, "other"), row(0, true, "other")]);
  await settled(test, 205);
  test.rerender({ battleId: "other" });
  await settled(test, 2);
  const before = test.read.mock.calls.length;
  test.setRows([...initial, row(204, true)]);
  test.rerender({ battleId: "recording" });
  await settled(test, 206);
  expect(test.inputs().slice(before)).toEqual([{ battleId: "recording", cursor: 202 }]);
});
