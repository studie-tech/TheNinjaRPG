import { useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { useEffect, useMemo, useReducer, useState, useSyncExternalStore } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { useMapAssetLibrary } from "@/hooks/useMapAssetLibrary";
import type { TravelSceneOptions } from "@/libs/rendering/scenes/travel";
import { unpackSectorEntry, type WithUnpackedMap } from "@/libs/sector-map/packing";
import { MINUTE_S } from "@/utils/time";

const editorOptions = { revalidate: true };

/** React observes the confirmed map. The scene can stream neighbouring maps independently. */
export function useTravelWindow(
  sector: number | undefined,
  isEditor: boolean,
  mode: "travel" | "stationary" = "travel",
) {
  const options = isEditor ? editorOptions : undefined;
  const utils = api.useUtils();
  const { data: mapAssets } = useMapAssetLibrary(sector !== undefined);
  const { data: mapTerrains } = api.mapTerrain.getAll.useQuery(undefined, {
    enabled: sector !== undefined,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  const [bootstrap, setBootstrap] = useState<number>();
  const needsBootstrap = sector !== undefined && bootstrap === sector;
  const { data, isStale } = api.worldMap.getPackedSectorWindow.useQuery(
    { sector: sector ?? 0, ...options },
    {
      // Observe the confirmed sector even when a warmed crossing needs no download.
      // Publishing invalidates this key while Travel stays mounted behind the editor.
      enabled: needsBootstrap,
      staleTime: Infinity,
      gcTime: 30 * MINUTE_S * 1000,
    },
  );
  const boot = needsBootstrap && !isStale ? data : undefined;
  const stream = useMemo(
    () =>
      createTravelWindow(
        (center, known) =>
          utils.worldMap.getPackedSectorEntries.fetch({ center, known, ...options }),
        setBootstrap,
        mode,
      ),
    [utils, options, mode],
  );
  // Publishing outside the visible 3×3 can return a structurally identical
  // bootstrap. Invalidate the stream's outer maps and cached absences as well.
  const client = useQueryClient();
  const [revision, invalidate] = useReducer((current: number) => current + 1, 0);
  useEffect(() => {
    if (sector === undefined) return;
    const cache = client.getQueryCache();
    const query = cache.find({
      queryKey: getQueryKey(
        api.worldMap.getPackedSectorWindow,
        { sector, ...options },
        "query",
      ),
    });
    // A key invalidated while inactive may now be covered by the fresh ring.
    // Drop its stale data so the next publication can invalidate it again.
    if (
      query?.state.isInvalidated &&
      query.isDisabled() &&
      query.state.fetchStatus === "idle"
    )
      query.reset();
    return cache.subscribe((event) => {
      if (
        event.query === query &&
        event.type === "updated" &&
        event.action.type === "invalidate"
      )
        invalidate();
    });
  }, [client, sector, options]);
  useEffect(() => stream.disconnect, [stream]);
  useEffect(() => {
    stream.confirm(sector, revision, boot?.center === sector ? boot : undefined);
    if (boot) setBootstrap(undefined);
  }, [stream, sector, revision, boot]);

  const currentSectorMap = useSyncExternalStore(
    stream.subscribe,
    () => stream.read().find((entry) => entry.sector === sector)?.map,
    () => undefined,
  );
  return useMemo(
    () =>
      currentSectorMap && mapAssets && mapTerrains
        ? { currentSectorMap, mapAssets, mapTerrains, stream }
        : undefined,
    [currentSectorMap, mapAssets, mapTerrains, stream],
  );
}

/** One bounded set of immutable sector entries per travel session. Null caches an unpublished map. */
function createTravelWindow(
  fetchRing: (center: number, known: number[]) => Promise<Ring>,
  requestBootstrap: (sector: number) => void,
  mode: "travel" | "stationary",
) {
  const entries = new Map<number, WithUnpackedMap<Ring["entries"][number]> | null>();
  const layouts = new Map<number, Ring["windowLayouts"][number]["entries"]>();
  const listeners = new Set<() => void>();
  let visible: WithUnpackedMap<PackedBoot["sectors"][number]>[] = [];
  let revision = 0;
  let confirmed: number | undefined;
  let prediction: { from: number; sector: number } | undefined;
  let center: number | undefined;
  let warming: Set<number> | undefined;
  let previewTask: ReturnType<typeof setTimeout> | undefined;
  const ready = (id: number) => {
    const layout = layouts.get(id);
    return entries.get(id) && layout?.every((e) => entries.has(e.sector))
      ? layout
      : undefined;
  };

  const ringFor = (id: number) => {
    const neighbours = new Set(
      (layouts.get(id) ?? [])
        .filter((e) => Math.abs(e.dx) + Math.abs(e.dy) === 1)
        .map((e) => e.sector),
    );
    const wanted = new Set(
      [id, ...neighbours].flatMap((key) =>
        (layouts.get(key) ?? []).map((e) => e.sector),
      ),
    );
    return { neighbours, wanted };
  };

  // Keep the confirmed ring for rollback and at most one preview ring.
  const trim = (id: number, wanted: Set<number>) => {
    const rollback =
      confirmed !== undefined && confirmed !== id
        ? ringFor(confirmed).wanted
        : undefined;
    for (const key of entries.keys())
      if (!wanted.has(key) && !rollback?.has(key)) entries.delete(key);
  };

  // A changed center takes ownership of loading. Late replies cannot replace its maps.
  const warm = async (id: number) => {
    const { neighbours, wanted } = ringFor(id);
    warming = undefined;
    // Until all cardinal layouts arrive, any held map could overlap the new ring.
    if ([...neighbours].every((key) => layouts.has(key))) {
      trim(id, wanted);
      if ([...wanted].every((key) => entries.has(key))) return;
    }
    warming = neighbours;
    try {
      const ring = await fetchRing(id, [...entries.keys()]);
      if (warming !== neighbours) return;
      for (const layout of ring.windowLayouts)
        layouts.set(layout.center, layout.entries);
      for (const entry of ring.entries)
        if (!entries.has(entry.sector))
          entries.set(entry.sector, unpackSectorEntry(entry));
      for (const missing of ring.missingSectors)
        if (!entries.has(missing)) entries.set(missing, null);
      trim(id, ringFor(id).wanted);
    } catch {
      // Only a confirmed crossing requires recovery. Previews can stay in the shared grid.
    }
    if (warming !== neighbours) return;
    warming = undefined;
    assemble();
  };

  const assemble = () => {
    if (confirmed === undefined) return;
    // Keep the confirmed sector in view for targeting and rejected-move rollback.
    // The walker can acknowledge a border one frame before React confirms it.
    // Hold that window until its next prediction has the matching origin.
    const preview =
      prediction?.from === confirmed ? prediction.sector : prediction?.from;
    const ahead = preview === undefined ? undefined : ready(preview);
    const target =
      preview !== undefined && ahead?.some((e) => e.sector === confirmed)
        ? preview
        : confirmed;
    if (center === target) return;
    const layout = target === confirmed ? ready(confirmed) : ahead;
    if (!layout) {
      if (!entries.get(confirmed) || !warming?.has(confirmed))
        requestBootstrap(confirmed);
      return;
    }
    center = target;
    visible = layout.flatMap(({ sector, dx, dy }) => {
      const entry = entries.get(sector);
      return entry ? [{ ...entry, dx, dy }] : [];
    });
    for (const listener of listeners) listener();
    if (mode === "travel") void warm(target);
    else trim(target, new Set(layout.map((entry) => entry.sector)));
  };

  const onWindowPreview: NonNullable<TravelSceneOptions["onWindowPreview"]> = (
    next,
  ) => {
    if (next && next.from !== confirmed && next.from !== center) return;
    prediction = next;
    // The animation frame only records intent. Publish the latest prediction and
    // start prefetching after the frame, even when the player reverses quickly.
    previewTask ??= setTimeout(() => {
      previewTask = undefined;
      assemble();
    }, 0);
  };
  return {
    read: () => visible,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    onWindowPreview,
    confirm: (sector: number | undefined, nextRevision: number, boot?: PackedBoot) => {
      if (revision !== nextRevision) {
        revision = nextRevision;
        entries.clear();
        warming = undefined;
        center = undefined;
      }
      if (confirmed !== sector && prediction?.from !== sector) prediction = undefined;
      confirmed = sector;
      if (boot && !ready(boot.center)) {
        for (const layout of boot.windowLayouts)
          layouts.set(layout.center, layout.entries);
        for (const { dx: _dx, dy: _dy, ...entry } of boot.sectors)
          if (!entries.get(entry.sector))
            entries.set(entry.sector, unpackSectorEntry(entry));
        for (const cell of layouts.get(boot.center) ?? [])
          if (!entries.has(cell.sector)) entries.set(cell.sector, null);
        center = undefined;
      }
      assemble();
    },
    disconnect: () => {
      clearTimeout(previewTask);
      previewTask = undefined;
      warming = undefined;
      prediction = undefined;
      confirmed = center = undefined;
    },
  };
}

type Ring = RouterOutputs["worldMap"]["getPackedSectorEntries"];
type PackedBoot = RouterOutputs["worldMap"]["getPackedSectorWindow"];
export type SectorWindowData = NonNullable<ReturnType<typeof useTravelWindow>>;
