"use client";

import type { Ref } from "react";
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { HomeType } from "@/drizzle/constants";
import { useCharacterModelSources } from "@/hooks/characterModels";
import { useGameScene } from "@/hooks/game-scene";
import { useMovementSound } from "@/hooks/useMovementSound";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import type { HomeCamera } from "@/libs/homeProperty";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import type { HomeVisibleBounds, NativeHomeState } from "@/libs/rendering/world3d/home";
import type { Footing } from "@/libs/sector-map/footing";
import { useUserDataSelector } from "@/utils/UserContext";

/** The home keeps one furnished scene across the chase camera and the floor plan. */
export const HomeCanvas = ({
  homeType,
  state,
  onLayout,
  onStatus,
  explore,
  onActivate,
  onFallback,
  ref,
}: HomeCanvasProps) => {
  const mount = useRef<HTMLDivElement>(null);
  const { timeDiff, data: appearance } = useUserDataSelector(resolveSpriteAppearance);
  const sources = useCharacterModelSources();
  const [walking, setWalking] = useState(false);
  const steer = useRef<((direction: Footing) => void) | undefined>(undefined);
  const onMovementSound = useMovementSound(explore);
  const current = useRef({
    onMovementSound,
    state,
    timeDiff,
    onLayout,
    onStatus,
    onActivate,
    onFallback,
  });
  useEffect(() => {
    current.current = {
      onMovementSound,
      state,
      timeDiff,
      onLayout,
      onStatus,
      onActivate,
      onFallback,
    };
  }, [onMovementSound, state, timeDiff, onLayout, onStatus, onActivate, onFallback]);
  const { scene, error, isReady } = useGameScene(
    "home",
    mount,
    async (element, signal, onError) => {
      const [{ createHomeScene }, { homeModels }] = await loadHomeRenderer();
      signal.throwIfAborted();
      return createHomeScene({
        mount: element,
        signal,
        homeType,
        models: homeModels,
        state: current.current.state,
        getTimeDiff: () => current.current.timeDiff,
        onLayout: (bounds, fallbackIds) =>
          current.current.onLayout(bounds, fallbackIds),
        onError,
      });
    },
    homeType,
  );
  useImperativeHandle(ref, () => ({
    steer: (direction) => steer.current?.(direction),
    setCamera: (camera) => scene.current?.setCamera(camera),
  }));
  useEffect(() => {
    scene.current?.update(state);
  }, [scene, state, isReady]);
  useEffect(() => {
    scene.current?.refresh();
  }, [scene, timeDiff]);
  useEffect(() => {
    if (!isReady || !scene.current || !appearance || !explore) return;
    const owner = new AbortController();
    const fail = (cause: unknown) => {
      if (owner.signal.aborted) return;
      owner.abort();
      setWalking(false);
      current.current.onFallback();
      reportRendererFailure(cause, { surface: "home", phase: "init" });
    };
    void scene.current
      .explore(
        {
          appearance,
          sources,
          onStep: (sound) => current.current.onMovementSound(sound),
          activate: (id) => current.current.onActivate(id),
          fail,
        },
        owner.signal,
      )
      .then((tour) => {
        if (tour && !owner.signal.aborted) {
          steer.current = tour.steer;
          setWalking(true);
        }
      })
      .catch(fail);
    return () => {
      owner.abort();
      steer.current = undefined;
      setWalking(false);
    };
  }, [isReady, scene, appearance, explore, sources, state.biome]);
  useEffect(() => {
    current.current.onStatus({ isReady, hasError: error, walking });
    if (!isReady) current.current.onLayout(new Map(), new Set());
  }, [isReady, error, walking]);
  return <div ref={mount} aria-hidden={!walking} className="absolute inset-0" />;
};

/** Load the renderer and its catalogue only after a home mounts. */
const loadHomeRenderer = () =>
  Promise.all([
    import("@/libs/rendering/world3d/home"),
    import("@/libs/rendering/world3d/homeModels"),
  ]);

export type HomeCanvasStatus = {
  isReady: boolean;
  hasError: boolean;
  walking?: boolean;
};
export type HomeCanvasHandle = {
  steer: (direction: Footing) => void;
  setCamera: (camera: HomeCamera) => void;
};
type HomeCanvasProps = {
  homeType: HomeType;
  state: NativeHomeState;
  onLayout: (
    bounds: ReadonlyMap<string, HomeVisibleBounds>,
    fallbackIds: ReadonlySet<string>,
  ) => void;
  explore: boolean;
  onActivate: (id: string) => void;
  onFallback: () => void;
  onStatus: (status: HomeCanvasStatus) => void;
  ref?: Ref<HomeCanvasHandle>;
};
