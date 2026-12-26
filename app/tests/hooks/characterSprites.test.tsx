import { afterEach, describe, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { cleanup, renderHook } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import * as client from "@/app/_trpc/client";
import {
  useCharacterCatalogInvalidation,
  useCharacterFeatureOptions,
} from "@/hooks/characterSprites";
import { characterFeatureProfiles } from "@/libs/characterSprites/features";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";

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

type Library = client.RouterOutputs["gameAsset"]["getCharacterLibrary"];

const fixture = (read: () => Promise<Library> = async () => []) => {
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const trpc = fakeTrpcClient(read);
  Object.assign(vi.spyOn(client, "api" as never), {
    gameAsset: testApi.gameAsset,
    useUtils: testApi.useUtils,
  });
  const { result } = renderHook(
    () => ({
      invalidate: useCharacterCatalogInvalidation(),
      library: testApi.useUtils().gameAsset.getCharacterLibrary,
    }),
    {
      wrapper: ({ children }) => (
        <TrpcTestProviders client={trpc} queryClient={cache}>
          {children}
        </TrpcTestProviders>
      ),
    },
  );
  return { cache, ...result.current };
};

describe("character catalog invalidation", () => {
  it("refreshes the directory and matching selections, or every selection for a library change", async () => {
    const { cache, invalidate } = fixture();
    const library = testApi.gameAsset.getCharacterLibrary;
    const directory = getQueryKey(library, undefined, "query");
    const matching = getQueryKey(library, { profiles: ["shirt", "katana"] }, "query");
    const unrelated = getQueryKey(library, { profiles: ["shirt"] }, "query");
    const catalog = getQueryKey(
      testApi.gameAsset.getCharacterCatalog,
      { profiles: ["katana"] },
      "query",
    );
    const scene = getQueryKey(
      testApi.gameAsset.getCharacterSceneCatalog,
      undefined,
      "query",
    );
    for (const key of [directory, matching, unrelated, catalog, scene]) {
      cache.setQueryData(key, []);
    }
    await invalidate(["katana"]);
    expect(cache.getQueryState(directory)?.isInvalidated).toBe(true);
    expect(cache.getQueryState(matching)?.isInvalidated).toBe(true);
    expect(cache.getQueryState(unrelated)?.isInvalidated).toBe(false);
    await invalidate();
    expect(cache.getQueryState(unrelated)?.isInvalidated).toBe(true);
    expect(cache.getQueryState(catalog)?.isInvalidated).toBe(false);
    expect(cache.getQueryState(scene)?.isInvalidated).toBe(false);
  });

  it("lets a pending scene read finish without caching its pre-save directory as fresh", async () => {
    const design = {
      id: "katana",
      name: "Katana",
      hidden: false,
      characterManifest: null,
    };
    const savedDesign = { ...design, hidden: true };
    const held = deferred<Library>();
    const read = vi
      .fn(async (): Promise<Library> => [savedDesign])
      .mockImplementationOnce(() => held.promise);
    const { invalidate, library } = fixture(read);
    const fetch = () => library.fetch(undefined, { staleTime: 300_000 });
    const first = fetch();
    const saved = invalidate(["katana"]);
    held.resolve([design]);
    expect(await first).toEqual([design]);
    await saved;
    expect(await fetch()).toEqual([savedDesign]);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
