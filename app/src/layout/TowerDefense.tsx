import { memo, useEffect, useRef } from "react";
import type { TdSfx } from "@/drizzle/constants";
import { useGameScene } from "@/hooks/game-scene";
import Loader from "@/layout/Loader";
import WebGlError from "@/layout/WebGLError";
import {
  createTowerDefenseScene,
  type TowerDefenseSceneView,
} from "@/libs/rendering/scenes/towerDefense";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import { cn } from "@/libs/shadui";
import type { SpriteAppearance } from "@/validators/characterSprites";

/** The arena canvas; live run data reaches the renderer through refs, not renders. */
const TowerDefenseArenaInner = (props: TowerDefenseArenaProps) => {
  const mount = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  const { scene, error, isReady } = useGameScene(
    "tower-defense",
    mount,
    async (element, signal, onError) =>
      createTowerDefenseScene({
        sources: props.sources,
        mount: element,
        signal,
        onError,
        seed: props.runId,
        appearance: props.appearance,
        onFrame: (delta) => latest.current.onFrame(delta),
        playSound: (cue, volume) => latest.current.playSound(cue, volume),
        getView: () => latest.current.getView(),
        onTap: (point, hit) => latest.current.onTap(point, hit),
      }),
    props.runId,
  );
  // A paused run keeps its last frame on screen and draws nothing until it resumes.
  const { paused } = props;
  useEffect(() => {
    if (isReady) scene.current?.setPaused(paused);
  }, [isReady, paused, scene]);
  if (error) return <WebGlError />;
  // The box sets the canvas size: 5:4 within the page, or the whole stage in full screen.
  return (
    <div
      ref={mount}
      className={cn(
        "relative w-full touch-none select-none overflow-hidden [&>canvas]:absolute [&>canvas]:inset-0",
        props.fill ? "h-full" : "aspect-[5/4] max-h-[70vh] min-h-[320px]",
      )}
    >
      {!isReady && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/70 text-white">
          <Loader explanation="Preparing battlefield..." />
        </div>
      )}
    </div>
  );
};

export const TowerDefenseArena = memo(TowerDefenseArenaInner);

interface TowerDefenseArenaProps {
  runId: string;
  appearance: SpriteAppearance;
  /** Standalone runs use the bundled character index. */
  sources?: CharacterModelSources;
  /** Fill the container's height, as in full screen, instead of sizing from the width. */
  fill?: boolean;
  onFrame: (delta: number) => void;
  playSound: (cue: TdSfx, volume: number) => void;
  getView: () => TowerDefenseSceneView;
  /** The run is paused: the canvas holds its last frame. */
  paused: boolean;
  onTap: (
    point: { x: number; y: number },
    hit: { enemyId?: number; lootId?: number },
  ) => void;
}
