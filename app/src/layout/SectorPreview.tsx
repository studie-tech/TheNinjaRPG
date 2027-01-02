"use client";

import { Maximize, Minus, Plus, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useCharacterModelSources } from "@/hooks/characterModels";
import { useGameScene } from "@/hooks/game-scene";
import Loader from "@/layout/Loader";
import WebGlError from "@/layout/WebGLError";
import type { SectorPreviewData } from "@/libs/rendering/world3d/sector";
import type { PostFocus, SectorEditing } from "@/libs/rendering/world3d/sectorPreview";
import { withSectorShrine } from "@/libs/sector-map/structures";

/** The same interactive terrain serves the sector workspace and read-only quest previews. */
const SectorPreview = (
  props: SectorPreviewData & {
    editing?: SectorEditing;
    focusPost?: PostFocus;
    globalTileType?: number;
  },
) => {
  const sources = useCharacterModelSources();
  const mount = useRef<HTMLDivElement>(null);
  const [missing, setMissing] = useState(0);
  const [attempt, retry] = useState(0);
  const {
    map,
    sector,
    decorationAssets,
    terrainRegistry,
    structures,
    villageType,
    locations,
    mapAssets,
    editing,
    globalTileType = 1,
  } = props;
  const data = useMemo(
    () => ({
      map,
      sector,
      decorationAssets,
      terrainRegistry,
      // The shrine participates in building rotations and the editor's clearance check.
      structures: withSectorShrine(structures ?? [], map, globalTileType),
      villageType,
      locations,
      mapAssets,
    }),
    [
      map,
      sector,
      decorationAssets,
      terrainRegistry,
      structures,
      globalTileType,
      villageType,
      locations,
      mapAssets,
    ],
  );
  const { scene, isReady, error } = useGameScene(
    "sector-preview",
    mount,
    async (element, signal, onError) => {
      const { createWorldSectorPreview } = await loadSectorPreview();
      signal.throwIfAborted();
      return createWorldSectorPreview({
        mount: element,
        sources,
        onMissingAssets: setMissing,
        initialFocus: props.focusPost,
        signal,
        onError,
        data,
        editing,
      });
    },
    `${sector}-${attempt}`,
  );
  useEffect(() => {
    if (isReady) scene.current?.update(data, editing);
  }, [scene, isReady, data, editing]);
  useEffect(() => {
    if (isReady && props.focusPost) scene.current?.focusPost(props.focusPost);
  }, [scene, isReady, props.focusPost]);
  return (
    <div
      className={editing ? "absolute inset-0" : "relative w-full"}
      aria-busy={!error && !isReady}
    >
      <div ref={mount} className={editing ? "absolute inset-0" : "w-full"} />
      {error ? (
        <div className="relative grid justify-items-center gap-2 p-6">
          <WebGlError />
          <Button variant="outline" onClick={() => retry((n) => n + 1)}>
            <RotateCcw />
            Retry
          </Button>
        </div>
      ) : !isReady ? (
        <div className="absolute inset-0 grid place-items-center">
          <Loader explanation="Loading sector" />
        </div>
      ) : null}
      {isReady && editing && (
        <div className="absolute right-3 bottom-3 flex flex-col gap-1 rounded-lg border border-white/15 bg-slate-950/85 p-1 text-slate-100 shadow-lg">
          {[
            { icon: Plus, label: "Zoom in", factor: 1.35 },
            { icon: Minus, label: "Zoom out", factor: 1 / 1.35 },
            { icon: Maximize, label: "Fit sector", factor: 0 },
          ].map(({ icon: Icon, label, factor }) => (
            <Button
              type="button"
              key={label}
              size="icon"
              variant="ghost"
              title={label}
              aria-label={label}
              onClick={() =>
                factor ? scene.current?.zoom(factor) : scene.current?.home()
              }
            >
              <Icon className="size-5" />
            </Button>
          ))}
        </div>
      )}
      {isReady && !!missing && (
        <p className="absolute top-2 right-2 rounded bg-black/80 p-1 text-xs text-white">
          Some models are unavailable.
        </p>
      )}
    </div>
  );
};
const loadSectorPreview = () => import("@/libs/rendering/world3d/sectorPreview");

export default SectorPreview;
