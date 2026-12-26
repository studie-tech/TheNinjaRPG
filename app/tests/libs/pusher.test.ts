import { afterEach, expect, it, vi } from "bun:test";
import { STEALTH_SENSORY_DEFAULT } from "@/drizzle/constants";
import { Pusher, updateUserOnMap } from "@/libs/pusher";

afterEach(() => vi.restoreAllMocks());

const sentBodies = () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 200 }));
  return () =>
    fetch.mock.calls.map(
      ([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>,
    );
};

it("sends one event to a single channel", async () => {
  const bodies = sentBodies();
  await new Pusher("app", "key", "secret", "").trigger("user", "event", {
    type: "anbu",
  });
  expect(bodies()).toEqual([
    { name: "event", data: JSON.stringify({ type: "anbu" }), channel: "user" },
  ]);
});

it("delivers a shared payload to every unique channel within the per-request limit", async () => {
  const bodies = sentBodies();
  const channels = Array.from({ length: 101 }, (_, i) => `user${i}`);
  await new Pusher("app", "key", "secret", "").trigger(
    [...channels, "user0"],
    "event",
    { type: "newInbox" },
  );
  const sent = bodies();
  expect(sent).toHaveLength(2);
  expect(sent.map((body) => body.channels)).toEqual(
    expect.arrayContaining([channels.slice(0, 100), channels.slice(100)]),
  );
  for (const body of sent) {
    expect(body.name).toBe("event");
    expect(body.data).toBe(JSON.stringify({ type: "newInbox" }));
    expect(body.channel).toBeUndefined();
  }
});

it("sends nothing for an empty channel list", async () => {
  const bodies = sentBodies();
  await new Pusher("app", "key", "secret", "").trigger([], "event", { type: "clan" });
  expect(bodies()).toEqual([]);
});

it.each([true, false, undefined])(
  "forwards defined Elder office in map presence (%s)",
  async (isElder) => {
    const bodies = sentBodies();
    await updateUserOnMap(new Pusher("app", "key", "secret", ""), 7, {
      userId: "walker",
      sector: 7,
      longitude: 1,
      latitude: 2,
      location: null,
      level: 50,
      experience: 100,
      rank: "JONIN",
      status: "AWAKE",
      isElder,
    });
    const presence = JSON.parse(String(bodies()[0]?.data));
    if (isElder === undefined) expect(presence).not.toHaveProperty("isElder");
    else expect(presence.isElder).toBe(isElder);
    expect(presence).not.toHaveProperty("movedAt");
    expect(presence).not.toHaveProperty("username");
    expect(presence).not.toHaveProperty("avatar");
  },
);

it("carries the exact landing only on the destination channel", async () => {
  const bodies = sentBodies();
  const pusher = new Pusher("app", "key", "secret", "");
  const arrival = {
    x: -1.42,
    z: 0.65,
    jump: { y: 4, speed: 10, second: true },
  };
  const player = {
    userId: "walker",
    sector: 7,
    longitude: 1,
    latitude: 2,
    location: null,
    level: 50,
    experience: 100,
    rank: "JONIN" as const,
    status: "AWAKE" as const,
    movedAt: 400,
    arrival,
  };
  await updateUserOnMap(pusher, 7, player);
  await updateUserOnMap(pusher, 6, player);
  const [destination, origin] = bodies().map((body) => JSON.parse(String(body.data)));
  expect(destination).toMatchObject({ movedAt: 400, arrival });
  expect(origin.movedAt).toBe(400);
  expect(origin).not.toHaveProperty("arrival");
});

it("publishes an arrival after stealth expires and preserves explicit hides", async () => {
  const bodies = sentBodies();
  const pusher = new Pusher("app", "key", "secret", "");
  const player = {
    userId: "walker",
    sector: 7,
    longitude: 1,
    latitude: 2,
    location: null,
    level: 50,
    experience: 100,
    rank: "JONIN",
    status: "AWAKE",
    stealthActive: true,
  } as const;
  const arrival = {
    ...player,
    movedAt: 400,
    stealth: STEALTH_SENSORY_DEFAULT,
    stealthActivatedAt: new Date(0),
  };
  await updateUserOnMap(pusher, 7, arrival);
  await updateUserOnMap(pusher, 7, player);
  await updateUserOnMap(pusher, 7, {
    ...arrival,
    stealthActivatedAt: new Date().toISOString(),
  });
  const [visible, hidden, active] = bodies().map((body) =>
    JSON.parse(String(body.data)),
  );
  expect(visible).toMatchObject({ movedAt: 400, stealthActive: false });
  expect(visible).not.toHaveProperty("stealthActivatedAt");
  expect(visible).not.toHaveProperty("stealth");
  expect(hidden.stealthActive).toBe(true);
  expect(active.stealthActive).toBe(true);
});
