import { afterEach, describe, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { z } from "zod";
import * as client from "@/app/_trpc/client";
import {
  useCharacterCatalogInvalidation,
  useCharacterCatalogLoader,
  useCharacterFeatureOptions,
  useCharacterSheetDesigns,
} from "@/hooks/characterSprites";
import { buildCharacterCatalog } from "@/libs/characterSprites/catalog";
import { characterFeatureProfiles } from "@/libs/characterSprites/features";
import type { CharacterSceneSources } from "@/libs/characterSprites/manifest";
import * as characterMedia from "@/libs/characterSprites/media";
import {
  packCharacterCatalog,
  packCharacterDesigns,
} from "@/libs/characterSprites/transport";
import { gameAssetRouter } from "@/routers/asset";
import { characterAssets as bundledAssets } from "../setup/characterSprites";
import { deferred } from "../setup/deferred";

/** Scene cache behavior needs selected designs, independent of the bundled library size. */
const characterAssets = bundledAssets.filter((asset) =>
  ["body", "shirt", "katana", "hair-long"].includes(asset.id),
);

const wireCatalog = (assets: typeof characterAssets): CharacterSceneSources => ({
  catalog: packCharacterCatalog(buildCharacterCatalog(assets)),
  manifests: [],
});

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

it("loads every staff definition in separate requests within the endpoint selection bound", () => {
  const rows = Array.from({ length: 65 }, (_, index) => ({
    id: `draft-${index}`,
    name: `Draft ${index}`,
    hidden: index % 2 === 0,
    characterConfig: null,
    characterManifest: null,
  }));
  const parser = gameAssetRouter.getCharacterCatalog._def.inputs[0] as z.ZodType;
  const getCharacterCatalog = vi.fn(
    (input: { profiles: string[] }, _options: unknown) => {
      expect(parser.parse(input)).toEqual(input);
      return packCharacterDesigns(
        rows.filter((row) => input.profiles.includes(row.id)),
      );
    },
  );
  const queries = { gameAsset: { getCharacterCatalog } };
  Object.assign(vi.spyOn(client, "api" as never), {
    gameAsset: { getCharacterLibrary: { useQuery: () => ({ data: rows }) } },
    useUtils: () => ({}),
    useQueries: (
      build: (value: typeof queries) => ReturnType<typeof packCharacterDesigns>[],
    ) => ({
      pages: build(queries),
      isPending: false,
    }),
  });
  const { result } = renderHook(() => useCharacterSheetDesigns());
  expect(
    getCharacterCatalog.mock.calls.map(([input]) => input.profiles.length),
  ).toEqual([32, 32, 1]);
  expect(getCharacterCatalog.mock.calls.map(([, options]) => options)).toEqual(
    Array.from({ length: 3 }, () => ({
      staleTime: 300_000,
      trpc: { context: { skipBatch: true } },
    })),
  );
  expect(result.current.data).toEqual(rows);
  expect(() =>
    parser.parse({ profiles: rows.slice(0, 33).map((row) => row.id) }),
  ).toThrow();
});

it("limits item discovery to its selection and keeps closed browsers from expanding cached library rows", () => {
  const rows = ["katana", "plate"].map((id) => ({
    id,
    name: id,
    hidden: false,
    characterConfig: null,
    characterManifest: null,
  }));
  const useQuery = vi.fn((input: { profiles?: string[] } | undefined) => ({
    data: input?.profiles
      ? rows.filter((row) => input.profiles!.includes(row.id))
      : rows,
  }));
  const getCharacterCatalog = vi.fn((input: { profiles: string[] }) =>
    packCharacterDesigns(rows.filter((row) => input.profiles.includes(row.id))),
  );
  const queries = { gameAsset: { getCharacterCatalog } };
  Object.assign(vi.spyOn(client, "api" as never), {
    gameAsset: { getCharacterLibrary: { useQuery } },
    useUtils: () => ({}),
    useQueries: (
      build: (value: typeof queries) => ReturnType<typeof packCharacterDesigns>[],
    ) => ({ pages: build(queries), isPending: false }),
  });
  const { result, rerender } = renderHook(
    ({ enabled }) => useCharacterSheetDesigns({ profiles: ["katana"], enabled }),
    { initialProps: { enabled: false } },
  );
  expect(useQuery).toHaveBeenLastCalledWith(
    { profiles: ["katana"] },
    { enabled: false, staleTime: 300_000 },
  );
  expect(getCharacterCatalog).not.toHaveBeenCalled();
  rerender({ enabled: true });
  expect(getCharacterCatalog).toHaveBeenCalledTimes(1);
  expect(getCharacterCatalog.mock.calls[0]?.[0]).toEqual({ profiles: ["katana"] });
  expect(result.current.data?.map((row) => row.id)).toEqual(["katana"]);
});

it("loads staff publication files from the CDN, clears failed loading state and retries without expanded server artwork", async () => {
  const asset = characterAssets.find((entry) => entry.id === "shirt")!,
    published = buildCharacterCatalog([asset]);
  const { preview: _preview, map: _map, ...design } = published.designs[asset.id]!;
  published.designs[asset.id] = design;
  const { variants: _variants, ...metadata } = asset.characterConfig;
  const manifest = {
      url: "https://uploadthing.b-cdn.net/f/hook-staff-direct-cdn",
      sha256: "b".repeat(64),
      bytes: 128,
      category: asset.characterConfig.category,
    },
    rows = [
      {
        id: asset.id,
        name: "Shirt",
        hidden: false,
        characterConfig: null,
        characterManifest: manifest,
      },
    ],
    pages = [packCharacterDesigns(rows)],
    first = deferred<unknown>(),
    download = vi
      .spyOn(characterMedia, "readCharacterMediaJson")
      .mockImplementationOnce(() => first.promise)
      .mockResolvedValue({
        version: 1,
        profile: asset.id,
        metadata,
        catalog: packCharacterCatalog(published),
      }),
    refetch = vi.fn(async () => {}),
    invalidate = vi.fn(async () => {});
  Object.assign(vi.spyOn(client, "api" as never), {
    gameAsset: { getCharacterLibrary: { useQuery: () => ({ data: rows, refetch }) } },
    useUtils: () => ({ gameAsset: { getCharacterCatalog: { invalidate } } }),
    useQueries: () => ({ pages, isPending: false }),
  });
  const { result } = renderHook(() => useCharacterSheetDesigns());
  expect(result.current.data).toBeUndefined();
  expect(result.current.isPending).toBe(true);
  first.reject(new Error("CDN temporarily unavailable"));
  await waitFor(() =>
    expect(result.current.error?.message).toContain("CDN temporarily unavailable"),
  );
  expect(result.current.isPending).toBe(false);
  await act(async () => {
    await result.current.refetch();
  });
  await waitFor(() =>
    expect(result.current.data?.[0]?.characterConfig?.variants).toEqual(
      asset.characterConfig.variants,
    ),
  );
  expect(result.current.error).toBeUndefined();
  expect(result.current.isPending).toBe(false);
  expect(download).toHaveBeenCalledTimes(2);
  expect(download.mock.lastCall?.[0]).toBe(manifest.url);
  expect(pages[0]?.catalog.sheets).toHaveLength(0);
  expect(pages[0]?.assets[0]?.characterConfig).toBeNull();
  expect(refetch).toHaveBeenCalledTimes(1);
  expect(invalidate).toHaveBeenCalledTimes(1);
});

/** Control refresh completion while exercising the scene loader's cached and fresh snapshots. */
const fixture = (cached?: typeof characterAssets) => {
  let resolve!: (assets: typeof characterAssets) => void;
  let reject!: (error: Error) => void;
  const pending = new Promise<ReturnType<typeof wireCatalog>>((complete, fail) => {
    resolve = (assets) => complete(wireCatalog(assets));
    reject = fail;
  });
  let compiled = cached ? wireCatalog(cached) : undefined;
  const fetch = vi.fn(async () => {
    compiled = await pending;
    return compiled;
  });
  const discoveryInvalidation = vi.fn(async (..._args: unknown[]) => {}),
    sceneInvalidation = vi.fn(async () => {}),
    freshQuery = vi.fn(async () => wireCatalog(characterAssets)),
    setData = vi.fn((_input: undefined, catalog: ReturnType<typeof wireCatalog>) => {
      compiled = catalog;
    });
  const utils = {
    client: { gameAsset: { getCharacterSceneCatalog: { query: freshQuery } } },
    gameAsset: {
      getCharacterLibrary: { invalidate: async () => {} },
      getCharacterCatalog: { invalidate: discoveryInvalidation },
      getCharacterSceneCatalog: {
        getData: () => compiled,
        cancel: vi.fn(async () => {}),
        fetch,
        invalidate: sceneInvalidation,
        setData,
      },
    },
  };
  Object.assign(vi.spyOn(client, "api" as never), { useUtils: () => utils });
  return {
    resolve,
    reject,
    fetch,
    pending,
    discoveryInvalidation,
    sceneInvalidation,
    freshQuery,
    setData,
  };
};

/** Bind the loader to a real query cache whose network read is counted. */
const queryCacheFixture = () => {
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const queryKey = ["gameAsset.getCharacterSceneCatalog"];
  let assets = characterAssets;
  const network = vi.fn(async () => wireCatalog(assets));
  const freshQuery = vi.fn(async () => wireCatalog(assets));
  const utils = {
    client: { gameAsset: { getCharacterSceneCatalog: { query: freshQuery } } },
    gameAsset: {
      getCharacterLibrary: { invalidate: async () => {} },
      getCharacterCatalog: { invalidate: async () => {} },
      getCharacterSceneCatalog: {
        getData: () => cache.getQueryData(queryKey),
        cancel: () => cache.cancelQueries({ queryKey }),
        setData: (_input: undefined, catalog: ReturnType<typeof wireCatalog>) =>
          cache.setQueryData(queryKey, catalog),
        fetch: (_input: undefined, options: { staleTime: number; gcTime: number }) =>
          cache.fetchQuery({ queryKey, queryFn: network, ...options }),
        invalidate: () => cache.invalidateQueries({ queryKey }),
      },
    },
  };
  Object.assign(vi.spyOn(client, "api" as never), { useUtils: () => utils });
  return {
    network,
    freshQuery,
    invalidate: utils.gameAsset.getCharacterSceneCatalog.invalidate,
    save: (edited: typeof characterAssets) => {
      assets = edited;
    },
  };
};

describe("scene character catalog loading", () => {
  it("refreshes discovery and stores a freshly read scene snapshot after saved artwork changes", async () => {
    const request = fixture(characterAssets);
    const { result } = renderHook(() => useCharacterCatalogInvalidation());
    await result.current();
    expect(request.discoveryInvalidation).toHaveBeenCalledTimes(1);
    expect(request.freshQuery).toHaveBeenCalledWith(undefined, {
      context: { skipBatch: true },
    });
    expect(request.setData).toHaveBeenCalledWith(
      undefined,
      wireCatalog(characterAssets),
    );
    expect(request.sceneInvalidation).toHaveBeenCalledTimes(1);
  });

  it("marks the scene snapshot stale when the fresh read fails", async () => {
    const request = fixture(characterAssets);
    request.freshQuery.mockRejectedValueOnce(new Error("Catalog unavailable"));
    const { result } = renderHook(() => useCharacterCatalogInvalidation());
    await result.current();
    expect(request.setData).not.toHaveBeenCalled();
    expect(request.sceneInvalidation).toHaveBeenCalledTimes(2);
  });

  it("refreshes saved designs without invalidating unrelated library pages", async () => {
    const request = fixture(characterAssets);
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

  it("shares selected equipment hydration across mounted scenes without modifying the cached wire snapshot", async () => {
    const core = characterAssets.filter((asset) => asset.id === "body");
    const wire = wireCatalog(core);
    const original = structuredClone(wire);
    const fetch = vi.fn(async (input?: { profiles: string[] }) =>
      input
        ? wireCatalog(
            characterAssets.filter((asset) => input.profiles.includes(asset.id)),
          )
        : wire,
    );
    Object.assign(vi.spyOn(client, "api" as never), {
      useUtils: () => ({ gameAsset: { getCharacterSceneCatalog: { fetch } } }),
    });
    const a = renderHook(() => useCharacterCatalogLoader());
    const b = renderHook(() => useCharacterCatalogLoader());
    const [first, second] = await Promise.all([a.result.current(), b.result.current()]);
    expect(first).toBe(second);
    await Promise.all([
      first.ensureProfiles!(["katana"]),
      second.ensureProfiles!(["katana", "hair-long"]),
    ]);
    expect(fetch.mock.calls.filter(([input]) => input)).toHaveLength(1);
    expect(first.designs.katana).toBeDefined();
    expect(wire).toEqual(original);
  });

  it("hydrates a published definition directly from its CDN reference and shares it across scenes", async () => {
    const asset = characterAssets.find((entry) => entry.id === "shirt")!;
    const expected = buildCharacterCatalog([asset]);
    const published = buildCharacterCatalog([asset]);
    const { preview: _preview, map: _map, ...design } = published.designs[asset.id]!;
    published.designs[asset.id] = design;
    const { variants: _variants, ...metadata } = asset.characterConfig;
    const manifest = {
      url: "https://uploadthing.b-cdn.net/f/hook-shared-character-manifest",
      sha256: "a".repeat(64),
      bytes: 128,
      category: asset.characterConfig.category,
    };
    const download = vi
      .spyOn(characterMedia, "readCharacterMediaJson")
      .mockResolvedValue({
        version: 1,
        profile: asset.id,
        metadata,
        catalog: packCharacterCatalog(published),
      });
    const wire: CharacterSceneSources = {
      catalog: packCharacterCatalog(buildCharacterCatalog([])),
      manifests: [{ id: asset.id, manifest }],
    };
    const fetch = vi.fn(async () => wire);
    Object.assign(vi.spyOn(client, "api" as never), {
      useUtils: () => ({ gameAsset: { getCharacterSceneCatalog: { fetch } } }),
    });
    const firstScene = renderHook(() => useCharacterCatalogLoader());
    const secondScene = renderHook(() => useCharacterCatalogLoader());
    const [first, second] = await Promise.all([
      firstScene.result.current(),
      secondScene.result.current(),
    ]);
    expect(first).toBe(second);
    expect(first).toEqual(expected);
    expect(download).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledWith(
      manifest.url,
      expect.any(AbortSignal),
      manifest,
    );
    expect(wire.catalog.designs).toEqual({});
  });

  it("reuses a recent catalog across scenes and previews until a save invalidates it", async () => {
    const scenes = queryCacheFixture();
    const travel = renderHook(() =>
      useCharacterCatalogLoader({ revalidateInBackground: true }),
    );
    const preview = renderHook(() => useCharacterCatalogLoader());
    expect(await travel.result.current()).toEqual(
      buildCharacterCatalog(characterAssets),
    );
    expect(await preview.result.current()).toEqual(
      buildCharacterCatalog(characterAssets),
    );
    expect(await travel.result.current()).toEqual(
      buildCharacterCatalog(characterAssets),
    );
    expect(scenes.network).toHaveBeenCalledTimes(1);
    const edited = [{ ...characterAssets[0]!, id: "saved-artwork" }];
    scenes.save(edited);
    await scenes.invalidate();
    // Previews wait for the saved artwork; scenes refresh it for the next one.
    expect(await preview.result.current()).toEqual(buildCharacterCatalog(edited));
    expect(scenes.network).toHaveBeenCalledTimes(2);
  });

  it.each(["before", "during"] as const)(
    "keeps saved artwork when a scene request starts %s the fresh read and finishes later",
    async (timing) => {
      const scenes = queryCacheFixture();
      const older = deferred<ReturnType<typeof wireCatalog>>();
      const fresh = deferred<ReturnType<typeof wireCatalog>>();
      scenes.network.mockImplementationOnce(() => older.promise);
      scenes.freshQuery.mockImplementationOnce(() => fresh.promise);
      const loader = renderHook(() => useCharacterCatalogLoader());
      const invalidation = renderHook(() => useCharacterCatalogInvalidation());
      const startScene = () => loader.result.current();
      const beforeSave = timing === "before" ? startScene() : undefined;
      const saving = invalidation.result.current();
      const loading = beforeSave ?? startScene();
      const edited = buildCharacterCatalog([
        { ...characterAssets[0]!, id: "saved-artwork" },
      ]);
      fresh.resolve({ catalog: packCharacterCatalog(edited), manifests: [] });
      await saving;
      older.resolve(wireCatalog(characterAssets));
      expect(await loading).toEqual(edited);
      expect(await loader.result.current()).toEqual(edited);
      expect(scenes.network).toHaveBeenCalledTimes(1);
    },
  );

  it.each([false, true])(
    "retries after a failed save refresh despite a late obsolete response (cached: %s)",
    async (hasCachedArtwork) => {
      const scenes = queryCacheFixture();
      const loader = renderHook(() => useCharacterCatalogLoader());
      const invalidation = renderHook(() => useCharacterCatalogInvalidation());
      const oldCatalog = buildCharacterCatalog(characterAssets);
      if (hasCachedArtwork) {
        await loader.result.current();
        await scenes.invalidate();
      }
      const older = deferred<ReturnType<typeof wireCatalog>>();
      scenes.network.mockImplementationOnce(() => older.promise);
      scenes.freshQuery.mockRejectedValueOnce(new Error("Catalog unavailable"));
      // Cold readers handle cancellation through the renderer's existing failure path.
      const loading = loader.result.current().catch(() => undefined);
      await invalidation.result.current();
      older.resolve({ catalog: packCharacterCatalog(oldCatalog), manifests: [] });
      expect(await loading).toEqual(hasCachedArtwork ? oldCatalog : undefined);
      const edited = [{ ...characterAssets[0]!, id: "saved-artwork" }];
      scenes.save(edited);
      expect(await loader.result.current()).toEqual(buildCharacterCatalog(edited));
      expect(scenes.network).toHaveBeenCalledTimes(hasCachedArtwork ? 3 : 2);
    },
  );

  it("shares a prepared request with the first scene and refreshes later scenes", async () => {
    const request = fixture();
    const { result } = renderHook(() => useCharacterCatalogLoader({ preload: true }));
    expect(request.fetch).toHaveBeenCalledTimes(1);
    // The slow catalog travels in its own request rather than holding up a batch.
    expect(request.fetch).toHaveBeenCalledWith(undefined, {
      staleTime: 5 * 60 * 1000,
      gcTime: Infinity,
      trpc: { context: { skipBatch: true } },
    });
    const loading = result.current();
    expect(request.fetch).toHaveBeenCalledTimes(1);
    request.resolve(characterAssets);
    expect(await loading).toEqual(buildCharacterCatalog(characterAssets));
    await result.current();
    expect(request.fetch).toHaveBeenCalledTimes(2);
  });

  it("hands a preparation error to the scene without leaking a rejection", async () => {
    const request = fixture();
    const { result } = renderHook(() => useCharacterCatalogLoader({ preload: true }));
    request.reject(new Error("Catalog unavailable"));
    await Promise.resolve();
    await expect(result.current()).rejects.toThrow("Catalog unavailable");
    expect(request.fetch).toHaveBeenCalledTimes(1);
  });

  it("waits for artwork on a cold cache", async () => {
    const request = fixture();
    const { result } = renderHook(() =>
      useCharacterCatalogLoader({ revalidateInBackground: true }),
    );
    let loaded = false;
    const loading = result.current().then((catalog) => {
      loaded = true;
      return catalog;
    });
    await Promise.resolve();
    expect(loaded).toBe(false);
    request.resolve(characterAssets);
    expect(await loading).toEqual(buildCharacterCatalog(characterAssets));
  });

  it("returns cached artwork during revalidation and uses saved edits in the next scene", async () => {
    const request = fixture(characterAssets);
    const { result } = renderHook(() =>
      useCharacterCatalogLoader({ revalidateInBackground: true }),
    );
    expect(await result.current()).toEqual(buildCharacterCatalog(characterAssets));
    expect(request.fetch).toHaveBeenCalledTimes(1);
    const edited = [{ ...characterAssets[0]!, id: "saved-artwork" }];
    request.resolve(edited);
    await request.pending;
    expect(await result.current()).toEqual(buildCharacterCatalog(edited));
  });

  it("keeps cached travel artwork usable after a refresh failure", async () => {
    const request = fixture(characterAssets);
    const { result } = renderHook(() =>
      useCharacterCatalogLoader({ revalidateInBackground: true }),
    );
    expect(await result.current()).toEqual(buildCharacterCatalog(characterAssets));
    request.reject(new Error("Catalog temporarily unavailable"));
    await Promise.resolve();
    expect(await result.current()).toEqual(buildCharacterCatalog(characterAssets));
  });

  it("waits for artwork in previews when no recent catalog is held", async () => {
    const request = fixture(characterAssets);
    const { result } = renderHook(() => useCharacterCatalogLoader());
    let loaded = false;
    const loading = result.current().then((catalog) => {
      loaded = true;
      return catalog;
    });
    await Promise.resolve();
    expect(loaded).toBe(false);
    const edited = [{ ...characterAssets[0]!, id: "preview-artwork" }];
    request.resolve(edited);
    expect(await loading).toEqual(buildCharacterCatalog(edited));
  });

  it("rejects an unavailable cold catalog", async () => {
    const request = fixture();
    const { result } = renderHook(() =>
      useCharacterCatalogLoader({ revalidateInBackground: true }),
    );
    const loading = result.current();
    request.reject(new Error("Catalog unavailable"));
    await expect(loading).rejects.toThrow("Catalog unavailable");
  });
});
