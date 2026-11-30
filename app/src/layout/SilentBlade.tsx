import { memo, useEffect, useRef } from "react";
import type { SbSfx } from "@/drizzle/constants";
import { useGameScene } from "@/hooks/game-scene";
import { useLpcCatalogLoader } from "@/hooks/lpc";
import WebGlError from "@/layout/WebGLError";
import {
  createSilentBladeScene,
  type SilentBladeSceneView,
} from "@/libs/rendering/scenes/silentBlade";
import type { SbLevelRef } from "@/libs/silentBlade/level";
import type { SpriteAppearance } from "@/validators/lpc";

/** The camp canvas; live run data reaches the renderer through refs, not renders. */
const SilentBladeArenaInner = (props: SilentBladeArenaProps) => {
  const mount = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  const loadLpcCatalog = useLpcCatalogLoader();
  const { error } = useGameScene(
    "silent-blade",
    mount,
    async (element, signal, onError) =>
      createSilentBladeScene({
        mount: element,
        signal,
        onError,
        level: props.level,
        lpcCatalog: await loadLpcCatalog().catch(() => undefined),
        appearance: props.appearance,
        onFrame: (delta) => latest.current.onFrame(delta),
        playSound: (cue, volume) => latest.current.playSound(cue, volume),
        getView: () => latest.current.getView(),
      }),
    props.runId,
  );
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
}
