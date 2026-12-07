import { afterEach, expect, it, vi } from "bun:test";
import { Pusher } from "@/libs/pusher";
import { notifyRankedQueueChanged } from "@/server/utils/rankedQueue";

afterEach(() => vi.restoreAllMocks());

/** A client whose queue count resolves to `count`, or rejects when it is an Error. */
const countClient = (count: number | Error) =>
  ({
    $count: vi.fn(() =>
      count instanceof Error ? Promise.reject(count) : Promise.resolve(count),
    ),
  }) as never;

it("skips notifications and the count read when a guarded queue write changed no rows", async () => {
  const trigger = vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
  const client = countClient(3);
  await notifyRankedQueueChanged(client, 0);
  expect(trigger).not.toHaveBeenCalled();
  expect((client as { $count: () => unknown }).$count).not.toHaveBeenCalled();
});

it("publishes the count read after the write with its server read time", async () => {
  const trigger = vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
  vi.spyOn(Date, "now").mockReturnValue(1_000);
  await notifyRankedQueueChanged(countClient(3), 1);
  expect(trigger).toHaveBeenCalledWith("ranked-queue", "updated", {
    count: 3,
    at: 1_000,
  });
});

it("still signals the change without a count when the count read fails", async () => {
  const trigger = vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await notifyRankedQueueChanged(countClient(new Error("Read failed")), 1);
  expect(trigger).toHaveBeenCalledWith("ranked-queue", "updated", {});
});

it("records rejected HTTP delivery while preserving a successful queue write", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response("Unavailable", { status: 503 }),
  );
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  await notifyRankedQueueChanged(countClient(1), 1);
  expect(error).toHaveBeenCalledWith("Pusher event request failed", 503);
});
