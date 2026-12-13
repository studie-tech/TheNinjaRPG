"use client";

import type { Ref } from "react";
import { useEffect, useImperativeHandle, useRef } from "react";
import type { HomeType } from "@/drizzle/constants";
import { useGameScene } from "@/hooks/game-scene";
import { useVisualEffects } from "@/hooks/visual-effects";
import type { HomeCamera } from "@/libs/homeProperty";
import type { HomeVisibleBounds, NativeHomeState } from "@/libs/rendering/world3d/home";
import { useUserInfo } from "@/utils/UserContext";

/** Native property and furnishings share the decoration editor's saved projection. */
export const HomeCanvas = ({
  homeType,
  state,
  onLayout,
  onStatus,
  ref,
}: HomeCanvasProps) => {
  const mount = useRef<HTMLDivElement>(null);
  const { timeDiff } = useUserInfo();
  const { visualEffects } = useVisualEffects();
  const current = useRef({ state, timeDiff, onLayout, onStatus });
  useEffect(() => {
    current.current = { state, timeDiff, onLayout, onStatus };
  }, [state, timeDiff, onLayout, onStatus]);
  const { scene, error, isReady } = useGameScene(
    "home",
    mount,
    async (element, signal, onError) => {
      const [{ createHomeScene }, { homeModels }] = await loadHomeRenderer();
      signal.throwIfAborted();
      const instance = await createHomeScene({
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
      if (!signal.aborted) instance.update(current.current.state);
      return instance;
    },
    homeType,
  );
  useImperativeHandle(ref, () => ({
    setCamera: (camera) => scene.current?.setCamera(camera),
  }));
  useEffect(() => {
    scene.current?.update(state);
  }, [scene, state, isReady, timeDiff, visualEffects]);
  useEffect(() => {
    current.current.onStatus({ isReady, hasError: error });
    if (!isReady) current.current.onLayout(new Map(), new Set());
  }, [isReady, error]);
  return (
    <div ref={mount} aria-hidden className="pointer-events-none absolute inset-0" />
  );
};

/** Load the renderer and its catalogue only after a home mounts. */
const loadHomeRenderer = () =>
  Promise.all([
    import("@/libs/rendering/world3d/home"),
    import("@/libs/rendering/world3d/homeModels"),
  ]);

export type HomeCanvasHandle = { setCamera: (camera: HomeCamera) => void };
type HomeCanvasProps = {
  homeType: HomeType;
  state: NativeHomeState;
  onLayout: (
    bounds: ReadonlyMap<string, HomeVisibleBounds>,
    fallbackIds: ReadonlySet<string>,
  ) => void;
  onStatus: (status: { isReady: boolean; hasError: boolean }) => void;
  ref?: Ref<HomeCanvasHandle>;
};
