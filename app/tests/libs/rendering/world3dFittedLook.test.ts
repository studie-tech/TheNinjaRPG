import { afterEach, expect, it, vi } from "bun:test";
import actions from "@/libs/rendering/world3d/fittedActions.json";
import { starterParts } from "@/libs/rendering/world3d/fittedClothing";
import references from "@/libs/rendering/world3d/fittedClothing.json";
import falls from "@/libs/rendering/world3d/fittedFalls.json";
import { createFittedLook } from "@/libs/rendering/world3d/fittedLook";
import movement from "@/libs/rendering/world3d/fittedMovement.json";
import * as media from "@/libs/rendering/world3d/modelMedia";
import { deferred } from "../../setup/deferred";

afterEach(() => vi.restoreAllMocks());

it("returns every pending fitted lease on cancellation without detaching another owner", async () => {
  const wait =
    deferred<Awaited<ReturnType<typeof media.acquireModelMedia>["resource"]>>();
  const releases: ReturnType<typeof vi.fn>[] = [];
  const acquire = vi.spyOn(media, "acquireModelMedia").mockImplementation(() => {
    const release = vi.fn();
    releases.push(release);
    return { resource: wait.promise, release };
  });
  const a = new AbortController(),
    b = new AbortController();
  const outfit = { body: "male" as const, parts: starterParts, hair: null, dyes: {} };
  const first = createFittedLook(
    { ...outfit, baseMotion: "guard" },
    "medium",
    a.signal,
  );
  const second = createFittedLook(
    { ...outfit, baseMotion: "travel", actionClips: [actions.male, falls.male] },
    "medium",
    b.signal,
  );
  const level = references.medium.male;
  const keys = [level.base, level.shirt, level.pants, level.sandals].map(
    (x) => x.sha256,
  );
  expect(acquire.mock.calls.map(([ref]) => ref.sha256)).toEqual([
    level.base.sha256,
    movement.male.guard.sha256,
    ...keys.slice(1),
    level.base.sha256,
    movement.male.travel.sha256,
    actions.male.sha256,
    falls.male.sha256,
    ...keys.slice(1),
  ]);
  a.abort();
  expect(releases.map((x) => x.mock.calls.length)).toEqual([
    1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0,
  ]);
  b.abort();
  wait.reject(new Error("Shared media unavailable"));
  await Promise.allSettled([first, second]);
  for (const [index, release] of releases.entries()) {
    expect(release).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledWith(index < 5 ? a.signal : b.signal);
  }
});

it("loads just the fitted hair at each detail and returns to the ordinary cut without the cloak", async () => {
  const wait =
    deferred<Awaited<ReturnType<typeof media.acquireModelMedia>["resource"]>>();
  const acquire = vi.spyOn(media, "acquireModelMedia").mockImplementation(() => ({
    release: vi.fn(),
    resource: wait.promise,
  }));
  const outfit = {
    body: "female",
    hair: { profile: "hair-wavy", color: "black" },
    attachments: [
      { socket: "Spine2", profile: "radiant-wheel", color: "gold", secondary: "green" },
      { socket: "RightStow", profile: "dagger", color: "silver" },
      { socket: "LeftStow", profile: "dagger", color: "silver" },
    ],
    dyes: {},
  } as const;
  const pending: ReturnType<typeof createFittedLook>[] = [];
  for (const tier of ["full", "medium", "distant"] as const) {
    const { hair, variants } = references[tier].female;
    for (const cloak of [true, false]) {
      acquire.mockClear();
      const owner = new AbortController();
      pending.push(
        createFittedLook(
          { ...outfit, parts: cloak ? ["plain-travel-cloak"] : [] },
          tier,
          owner.signal,
        ),
      );
      const requests = acquire.mock.calls.map(([ref]) => ref.sha256);
      const base = hair["hair-wavy"].sha256,
        fitted = variants.hair.wavyCloak.sha256;
      expect(requests.filter((value) => value === base || value === fitted)).toEqual([
        cloak ? fitted : base,
      ]);
      owner.abort();
    }
  }
  wait.reject(new Error("Cancelled"));
  await Promise.allSettled(pending);
});
