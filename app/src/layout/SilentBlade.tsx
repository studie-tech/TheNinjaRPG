import { memo, useEffect, useRef } from "react";
import type { SbSfx } from "@/drizzle/constants";
import { useCharacterCatalogLoader } from "@/hooks/characterSprites";
import { useGameScene } from "@/hooks/game-scene";
import WebGlError from "@/layout/WebGLError";
import {
  createSilentBladeScene,
  type SilentBladeSceneView,
} from "@/libs/rendering/scenes/silentBlade";
import type { SbLevelRef } from "@/libs/silentBlade/level";
import type { SpriteAppearance } from "@/validators/characterSprites";

/** The camp canvas; live run data reaches the renderer through refs, not renders. */
const SilentBladeArenaInner = (props: SilentBladeArenaProps) => {
  const mount = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  const loadCharacterCatalog = useCharacterCatalogLoader();
  const { scene, error, isReady } = useGameScene(
    "silent-blade",
    mount,
    async (element, signal, onError) =>
      createSilentBladeScene({
        mount: element,
        signal,
        onError,
        level: props.level,
        characterCatalog: await loadCharacterCatalog().catch(() => undefined),
        appearance: props.appearance,
        onFrame: (delta) => latest.current.onFrame(delta),
        playSound: (cue, volume) => latest.current.playSound(cue, volume),
        getView: () => latest.current.getView(),
      }),
    props.runId,
  );
  // A paused run keeps its last frame on screen and draws nothing until it resumes.
  const { paused } = props;
  useEffect(() => {
    if (isReady) scene.current?.setPaused(paused);
  }, [isReady, paused, scene]);
  if (error) return <WebGlError />;
  return (
    <div
      ref={mount}
      className="absolute inset-0 touch-none overflow-hidden select-none [&>canvas]:absolute [&>canvas]:inset-0"
    />
  );
};

/** The Silent Blade renderer, memoized so HUD updates never remount the scene. */
export const SilentBladeArena = memo(SilentBladeArenaInner);

interface SilentBladeArenaProps {
  runId: string;
  level: SbLevelRef;
  appearance: SpriteAppearance;
  onFrame: (delta: number) => void;
  playSound: (cue: SbSfx, volume: number) => void;
  getView: () => SilentBladeSceneView;
  /** The run is paused: the canvas holds its last frame. */
  paused: boolean;
}
