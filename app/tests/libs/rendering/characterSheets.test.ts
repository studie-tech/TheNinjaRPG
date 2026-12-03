import { afterEach, expect, it, vi } from "bun:test";
import { waitFor } from "@testing-library/react";
import { Texture } from "pixi.js";
import type { CharacterCatalog } from "@/libs/characterSprites/catalog";
import { createLeaseCache } from "@/libs/rendering/leaseCache";
import { createLayeredCharacter } from "@/libs/rendering/primitives/character";
import type { GameRenderer } from "@/libs/rendering/runtime";
import { deferred } from "../../setup/deferred";

const bytes = Buffer.from(
  "434852330200000002000000040000005a0000000200789c6364686868e0572c166111966264626601001b5e0274",
  "hex",
);
const originalFetch = globalThis.fetch;
const disposeActors: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposeActors.splice(0)) dispose();
  globalThis.fetch = originalFetch;
});

const makeActor = async (attack: Promise<Response>) => {
  const prefix = `https://uploadthing.b-cdn.net/f/${crypto.randomUUID()}`;
  const requests: string[] = [];
  globalThis.fetch = (async (input) => {
    const url = String(input);
    requests.push(url);
    return url.includes("attack") ? attack : new Response(bytes);
  }) as typeof fetch;
  const clips = (names: string[]) => ({
    cell: 32 as const,
    pixelsPerUnit: 32,
    columns: 1,
    clips: Object.fromEntries(names.map((name) => [name, [[0], [0], [0], [0]]])),
    cells: [{ x: 0, y: 0, trim: { x: 15, y: 15, width: 2, height: 2 } }],
  });
  const catalog: CharacterCatalog = {
    layouts: [clips(["stand", "idle", "combat", "walk"]), clips(["punch"])],
    designs: {
      body: {
        category: "body",
        replacementSlots: [],
        defaultColor: "light",
        defaultEyes: "blue",
      },
    },
    entries: {
      "body/male/light/blue": [0, 1].map((layout) => ({
        image: `${prefix}-${layout ? "attack" : "idle"}.bin`,
        fourTone: { reference: 0.21586050011389926 },
        layout,
        z: 1,
      })),
    },
  };
  const cleanups = new Set<() => void>();
  let disposed = false;
  const game = {
    characterCatalog: catalog,
    signal: new AbortController().signal,
    isDisposed: () => disposed,
    own: (cleanup: () => void) => cleanups.add(cleanup),
    disown: (cleanup: () => void) => cleanups.delete(cleanup),
    invalidate: vi.fn(),
    characterComposites: {
      cellSize: 32,
      pixelsPerUnit: 32,
      epoch: () => 0,
      release: vi.fn(),
      acquire: (key: string) => ({ key, texture: Texture.EMPTY }),
    },
  } as unknown as GameRenderer;
  const dispose = () => {
    disposed = true;
    for (const cleanup of cleanups) cleanup();
    cleanups.clear();
  };
  disposeActors.push(dispose);
  const actor = await createLayeredCharacter(
    game,
    {
      version: 1,
      body: "male",
      layers: [{ profile: "body", color: "light" }],
    },
    "combat",
  );
  return { actor, requests, cleanups, dispose };
};

it("loads the idle outfit alone, retains it during a strike download and retires unused sheets", async () => {
  const attack = deferred<Response>();
  const { actor, requests, cleanups } = await makeActor(attack.promise);
  expect(requests).toHaveLength(1);
  expect(requests[0]).toContain("idle");
  const idle = actor.layers[0]?.texture;
  const changes: string[][] = [];
  actor.subscribeLayers(() => changes.push(actor.layers.map((layer) => layer.image)));
  const owners = cleanups.size;
  expect(actor.readyFor("punch")).toBe(false);
  expect(actor.render({ now: 10, delta: 0.01, reducedMotion: false }, "punch")).toBe(
    false,
  );
  expect(actor.layers[0]?.texture).toBe(idle);
  attack.resolve(new Response(bytes));
  await waitFor(() => expect(actor.readyFor("punch")).toBe(true));
  expect(actor.layers).toHaveLength(1);
  expect(actor.layers[0]?.image).toContain("attack");
  expect(cleanups.size).toBe(owners);
  expect(changes).toHaveLength(2);
  expect(changes[1]).toHaveLength(1);
  expect(changes[1]?.[0]).toContain("attack");
  expect(actor.readyFor("combat")).toBe(false);
  await waitFor(() => expect(actor.readyFor("combat")).toBe(true));
  expect(actor.layers[0]?.texture).toBe(idle);
  expect(cleanups.size).toBe(owners);
  expect(requests).toHaveLength(2);
});

it("discards a late pose after its actor is disposed", async () => {
  const attack = deferred<Response>();
  const { actor, dispose } = await makeActor(attack.promise);
  const changed = vi.fn();
  actor.subscribeLayers(changed);
  actor.readyFor("punch");
  dispose();
  attack.resolve(new Response(bytes));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(changed).toHaveBeenCalledTimes(1);
  expect(actor.sprite.destroyed).toBe(true);
});

it("keeps a failed pose usable without repeatedly downloading it", async () => {
  const { actor, requests } = await makeActor(
    Promise.resolve(new Response("", { status: 503 })),
  );
  const idle = actor.layers[0]?.texture;
  expect(actor.readyFor("punch")).toBe(false);
  await waitFor(() => expect(actor.readyFor("punch")).toBe(true));
  for (let frame = 0; frame < 10; frame++)
    actor.render({ now: frame, delta: 0.01, reducedMotion: false }, "punch");
  expect(actor.layers[0]?.texture).toBe(idle);
  expect(requests).toHaveLength(2);
});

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
