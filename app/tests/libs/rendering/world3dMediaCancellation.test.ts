import { afterEach, expect, it, vi } from "bun:test";
import { loadWorldBillboard } from "@/libs/rendering/world3d/billboard";
import { createChakraStormModels } from "@/libs/rendering/world3d/chakraStormModels";
import storm from "@/libs/rendering/world3d/chakraStormModels.json";
import { createWorldEffectClip } from "@/libs/rendering/world3d/effectClip";
import { createWorldEffectSprites } from "@/libs/rendering/world3d/effectSprites";
import * as fitted from "@/libs/rendering/world3d/fittedAppearance";
import { loadFittedArcher } from "@/libs/rendering/world3d/fittedArchery";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import { towerDefenseEnemyLooks } from "@/libs/rendering/world3d/towerDefenseActors";
import { createTowerDefenseModels } from "@/libs/rendering/world3d/towerDefenseModels";
import defense from "@/libs/rendering/world3d/towerDefenseModels.json";
import { deferred } from "../../setup/deferred";

afterEach(() => vi.restoreAllMocks());

// Hold all download slots, then fail before decoding so each test leaves the caches empty.
const holdDownloads = (slots: number) => {
  const full = deferred(),
    resume = deferred(),
    urls: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    urls.push(String(url));
    if (urls.length === slots) full.resolve();
    await resume.promise;
    return Response.error();
  });
  return { full: full.promise, resume: resume.resolve, urls };
};

for (const kind of ["effect", "portrait"] as const) {
  it(`skips abandoned ${kind} downloads ahead of the live scene`, async () => {
    const slots = kind === "effect" ? 2 : 4,
      downloads = holdDownloads(slots),
      layer = createWorldEffectSprites(),
      previous = new AbortController(),
      current = new AbortController();
    const load = (id: string, signal: AbortSignal) => {
      const image = `https://uploadthing.b-cdn.net/f/${kind}-queue-${id}`;
      return kind === "effect"
        ? createWorldEffectClip(
            layer,
            { image, frames: 1, speed: 50 },
            { signal, loop: false, size: 2 },
          )
        : loadWorldBillboard(image, 2, signal);
    };
    const pending = Array.from({ length: slots + 6 }, (_, index) =>
      load(String(index), previous.signal),
    );
    await downloads.full;
    previous.abort();
    const settled = Promise.allSettled([...pending, load("live", current.signal)]);
    downloads.resume();
    const results = await settled;
    layer.dispose();
    expect(downloads.urls).toHaveLength(slots + 1);
    expect(downloads.urls.at(-1)).toContain(`${kind}-queue-live`);
    for (const result of results.slice(slots, -1))
      expect(result).toMatchObject({
        status: "rejected",
        reason: { name: "AbortError" },
      });
  });
}

it("skips both minigames' queued models while preserving a shared live lease", async () => {
  const downloads = holdDownloads(4),
    blockers = Array.from({ length: 4 }, (_, index) =>
      acquireModelMedia({
        ...defense.shuriken,
        url: `https://uploadthing.b-cdn.net/f/model-queue-${index}`,
      }),
    );
  await downloads.full;
  const { appearance } = towerDefenseEnemyLooks()[3]!;
  const look = fitted.completeFittedAppearance(appearance, { designs: {} });
  expect(look?.attachments?.[0]?.profile).toBe("bow");
  vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue(look);
  const previous = new AbortController(),
    archer = loadFittedArcher(
      appearance,
      "full",
      previous.signal,
      undefined,
      vi.fn(),
      vi.fn(),
    ),
    tower = createTowerDefenseModels(defense, previous.signal),
    chakra = createChakraStormModels(storm, previous.signal),
    shared = acquireModelMedia(defense.shuriken);
  await Promise.resolve();
  previous.abort();
  downloads.resume();
  const leases = [...blockers, shared];
  await Promise.allSettled([
    archer,
    tower,
    chakra,
    ...leases.map((lease) => lease.resource),
  ]);
  for (const lease of leases) lease.release();
  expect(downloads.urls).toHaveLength(5);
  expect(downloads.urls.at(-1)).toBe(defense.shuriken.url);
});
