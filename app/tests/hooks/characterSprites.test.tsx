import { afterEach, describe, expect, it, vi } from "bun:test";
import { cleanup, renderHook } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import {
  useCharacterCatalogInvalidation,
  useCharacterFeatureOptions,
} from "@/hooks/characterSprites";
import { characterFeatureProfiles } from "@/libs/characterSprites/features";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("discovers only natural design IDs and keeps unpublished or hidden styles out of player controls", () => {
  const useQuery = vi.fn(() => ({
    data: [
      { id: "head-soft", hidden: false },
      { id: "hair-short", hidden: false },
      { id: "hairstyle-d9e536d1a4", hidden: true },
    ],
  }));
  Object.assign(vi.spyOn(client, "api" as never), {
    gameAsset: { getCharacterLibrary: { useQuery } },
  });
  const { result } = renderHook(() => useCharacterFeatureOptions());
  expect(useQuery).toHaveBeenCalledWith(
    { profiles: characterFeatureProfiles },
    { staleTime: 300_000 },
  );
  expect(result.current.options).toEqual({
    face: ["Soft features"],
    hairstyle: ["Short Hair", "Bald"],
    facialHair: ["None"],
    scar: false,
    tattoo: false,
  });
});

const fixture = () => {
  const discoveryInvalidation = vi.fn(async (..._args: unknown[]) => {}),
    sceneInvalidation = vi.fn(async () => {});
  const libraryInvalidation = vi.fn(async () => {});
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      gameAsset: {
        getCharacterLibrary: { invalidate: libraryInvalidation },
        getCharacterCatalog: { invalidate: discoveryInvalidation },
        getCharacterSceneCatalog: { invalidate: sceneInvalidation },
      },
    }),
  });
  return { libraryInvalidation, discoveryInvalidation, sceneInvalidation };
};
describe("character catalog invalidation", () => {
  it("invalidates saved designs and discovery", async () => {
    const request = fixture();
    const { result } = renderHook(() => useCharacterCatalogInvalidation());
    await result.current();
    expect(request.discoveryInvalidation).toHaveBeenCalledTimes(1);
    expect(request.sceneInvalidation).toHaveBeenCalledTimes(1);
    expect(request.libraryInvalidation).toHaveBeenCalledTimes(1);
  });

  it("refreshes saved designs without invalidating unrelated library pages", async () => {
    const request = fixture();
    const { result } = renderHook(() => useCharacterCatalogInvalidation());
    await result.current(["katana"]);
    const filters = request.discoveryInvalidation.mock.calls[0]?.[1] as unknown as {
      predicate: (query: { queryKey: readonly unknown[] }) => boolean;
    };
    expect(
      filters.predicate({ queryKey: [[], { input: { profiles: ["katana"] } }] }),
    ).toBe(true);
    expect(
      filters.predicate({ queryKey: [[], { input: { profiles: ["shirt"] } }] }),
    ).toBe(false);
    expect(filters.predicate({ queryKey: [[]] })).toBe(true);
  });
});
