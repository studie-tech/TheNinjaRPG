import { memo, useEffect, useRef } from "react";
import type { CsSfx } from "@/drizzle/constants";
import { useCharacterModelSources } from "@/hooks/characterModels";
import { useGameScene } from "@/hooks/game-scene";
import { ArenaLoader } from "@/layout/Loader";
import WebGlError from "@/layout/WebGLError";
import type { CsStage } from "@/libs/chakraStorm/content";
import {
  type ChakraStormSceneView,
  createChakraStormScene,
} from "@/libs/rendering/scenes/chakraStorm";
import type { SpriteAppearance } from "@/validators/characterSprites";

/** The battlefield canvas; live run data reaches the renderer through refs, not renders. */
const ChakraStormArenaInner = (props: ChakraStormArenaProps) => {
  const mount = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  const sources = useCharacterModelSources();
  const { scene, error, isReady } = useGameScene(
    "chakra-storm",
    mount,
    async (element, signal, onError) =>
      createChakraStormScene({
        sources,
        mount: element,
        signal,
        onError,
        seed: props.runId,
        stage: props.stage,
        appearance: props.appearance,
        onFrame: (delta, yaw) => latest.current.onFrame(delta, yaw),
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
    >
      {!isReady && <ArenaLoader />}
    </div>
  );
};

export const ChakraStormArena = memo(ChakraStormArenaInner);

interface ChakraStormArenaProps {
  runId: string;
  stage: CsStage;
  appearance: SpriteAppearance;
  onFrame: (delta: number, yaw: number) => void;
  playSound: (cue: CsSfx, volume: number) => void;
  getView: () => ChakraStormSceneView;
  /** The run is paused: the canvas holds its last frame. */
  paused: boolean;
}
