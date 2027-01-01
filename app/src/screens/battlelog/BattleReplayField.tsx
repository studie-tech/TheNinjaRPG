"use client";

import { Maximize, Music2, Volume2, VolumeX, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { TRAVEL_SFX_URL } from "@/drizzle/constants";
import type { BattleAction } from "@/drizzle/schema";
import { useCharacterModelSources } from "@/hooks/characterModels";
import { useCombatPreferences } from "@/hooks/combat";
import { useGameScene } from "@/hooks/game-scene";
import { useLightLayout } from "@/hooks/light-layout";
import { useBattleCameraKeys } from "@/hooks/useBattleCameraKeys";
import { useBattlefieldInset } from "@/hooks/useBattlefieldInset";
import { CombatResourceBars } from "@/layout/CombatResourceBars";
import { type GameSettingsUser, useGameSettings } from "@/layout/GameSettings";
import Loader from "@/layout/Loader";
import { replayActionDetails, replayFieldBattle } from "@/libs/combat/replayView";
import type { ReturnedBattle } from "@/libs/combat/types";
import { getBattleGrid } from "@/libs/combat/util";
import type {
  CombatCameraView,
  CombatSceneSnapshot,
} from "@/libs/rendering/scenes/combat";
import { createWorldCombatScene } from "@/libs/rendering/world3d/combat";
import { completedReplayFighters } from "@/libs/rendering/world3d/fittedFighters";
import { cn } from "@/libs/shadui";
import { playPreloadedAudio, preloadAudioBuffers, savedSfxVolume } from "@/utils/audio";

/** Read-only combat playback with camera gestures, without combat drivers or tutorial effects. */
export default function BattleReplayField({
  battle,
  dockInset,
  completedFrames,
  recordedPrevious,
  entries,
  isActive = true,
  animate,
  seek,
  actorId,
  assetIds,
  onPresent,
  resourceBattle = battle,
  actionEntry,
  userData,
}: {
  battle: ReturnedBattle;
  dockInset?: number;
  completedFrames?: readonly ReturnedBattle[];
  recordedPrevious?: CombatSceneSnapshot["recordedPrevious"];
  entries?: readonly Pick<BattleAction, "replay">[];
  isActive?: boolean;
  animate: boolean;
  seek: number;
  actorId?: string;
  assetIds: string[];
  onPresent: (logVersion?: number) => void;
  resourceBattle?: ReturnedBattle;
  userData?: GameSettingsUser | null;
  actionEntry?: Pick<
    BattleAction,
    "userId" | "actionId" | "description" | "replay" | "battleRound" | "battleVersion"
  >;
}) {
  const config = useCombatPreferences();
  const { audioEnabled, setMusicEnabled, sfxOn, setSfxEnabled } =
    useGameSettings(userData);
  const sound = useRef(sfxOn);
  const fieldBattle = useMemo(() => replayFieldBattle(battle), [battle]);
  // The last page may arrive mid-strike. Make the full history available
  // for scrubbing without replacing the grip currently on screen.
  const completedFighters = useMemo(
    () =>
      completedFrames ? completedReplayFighters(completedFrames, entries) : undefined,
    [completedFrames, entries],
  );
  const [fittedFighters] = useState(completedFighters ?? ("live" as const));
  const [camera, setCamera] = useState<CombatCameraView>();
  const lightLayout = useLightLayout();
  const mount = useRef<HTMLDivElement>(null);
  const expanded = dockInset !== undefined;
  const { controlRef, inset: audioInset } = useBattlefieldInset("top");
  const { controlRef: cameraRef, inset: cameraInset } = useBattlefieldInset("bottom");
  // In window view the shared dock measurement includes camera, sound and resource rows.
  const topInset = expanded ? 56 : audioInset;
  const bottomInset = dockInset ?? cameraInset;
  const presented = useRef(onPresent);
  const snapshot = useRef<CombatSceneSnapshot | null>(null);
  const invalidatePending = useRef<(() => void) | null>(null);
  const ids = assetIds;
  const assets = api.misc.getAllGameAssetNames.useQuery(
    { ids },
    { placeholderData: (previous) => previous },
  );
  const loadedAssets = assets.isPlaceholderData ? undefined : assets.data;
  const artwork = useRef({
    battleId: battle.id,
    assets: loadedAssets ?? [],
    requestedIds: new Set(loadedAssets ? ids : []),
  });
  // The target stored in the actor's public cue uses the combat board's own coordinates.
  const actor = battle.usersState.find((user) => user.userId === actorId);
  const visibleActor = actor && !actor.hidden ? actor : undefined;
  const cue = visibleActor?.spriteAction;
  const target =
    cue && getBattleGrid(1, battle).getHex({ col: cue.longitude, row: cue.latitude });
  useEffect(() => {
    const urls = loadedAssets
      ?.filter((asset) => asset.type === "SFX")
      .map((asset) => asset.url);
    void preloadAudioBuffers([TRAVEL_SFX_URL, ...(urls ?? [])]);
  }, [loadedAssets]);
  useLayoutEffect(() => {
    presented.current = onPresent;
    sound.current = sfxOn;
    if (artwork.current.battleId !== battle.id)
      artwork.current = { battleId: battle.id, assets: [], requestedIds: new Set() };
    // Keep loaded art during a tail fetch or retry; pending IDs are not resolved names yet.
    if (loadedAssets)
      artwork.current = {
        battleId: battle.id,
        assets: loadedAssets,
        requestedIds: new Set(ids),
      };
    snapshot.current = {
      battle: fieldBattle,
      presentationTopInset: topInset,
      presentationBottomInset: bottomInset || undefined,
      recordedVersion: actionEntry?.battleVersion,
      recordedPrevious,
      completedFighters,
      replayActorId: visibleActor?.userId,
      recordedHits:
        visibleActor && actionEntry?.replay?.kind === "step"
          ? actionEntry.replay.hits
          : undefined,
      userId: "",
      actions: [],
      timeDiff: 0,
      assets: artwork.current.assets,
      requestedIds: artwork.current.requestedIds,
      assetsFailed: assets.isError,
      active: animate,
      sound: sound.current,
      volume: savedSfxVolume(),
      showGridNumbers: config.showGridNumbers,
      showHexOutlines: config.showHexOutlines,
      inspect: false,
      targetTiles: target ? [target] : [],
      presentationAction:
        cue && actor && !actor.hidden && actionEntry && actionEntry.userId === actorId
          ? {
              actorId: actor.userId,
              cueId: cue.id,
              ...replayActionDetails(actionEntry, actor.username),
              round: actionEntry.battleRound,
              target: target?.name,
            }
          : undefined,
    };
  });
  const sources = useCharacterModelSources();
  const scene = useGameScene(
    "combat",
    mount,
    async (element, signal, onError) =>
      createWorldCombatScene({
        sources,
        fittedFighters,
        mount: element,
        signal,
        onError,
        getSnapshot: () => {
          if (!snapshot.current) throw new Error("Replay snapshot unavailable");
          return {
            ...snapshot.current,
            sound: sound.current,
            volume: savedSfxVolume(),
          };
        },
        onInvalidateReady: (invalidate) => {
          invalidatePending.current = () => {
            if (!signal.aborted) invalidate();
          };
        },
        onPresent: ({ logVersion }) => presented.current(logVersion),
        onTap: () => {},
        onHover: () => {},
        onCameraChange: setCamera,
        play: playPreloadedAudio,
        initialZoom: null,
        fillViewport: true,
        lightLayout,
        interactive: true,
        showInitialAppearance: false,
      }),
    `${battle.id}:${lightLayout}`,
  );
  useBattleCameraKeys(scene.scene, isActive && scene.isReady);
  useLayoutEffect(() => {
    if (scene.isReady) presented.current();
  }, [scene.isReady]);
  useLayoutEffect(() => {
    if (scene.error || (assets.isError && !scene.isReady)) presented.current();
  }, [scene.error, scene.isReady, assets.isError, battle.version]);
  useLayoutEffect(() => {
    scene.scene.current?.seek();
  }, [seek, scene.isReady]);
  useLayoutEffect(() => {
    invalidatePending.current?.();
    scene.scene.current?.refresh();
  }, [
    battle,
    animate,
    topInset,
    bottomInset,
    loadedAssets,
    assets.isError,
    scene.isReady,
    config.showGridNumbers,
    config.showHexOutlines,
  ]);
  return (
    <div
      className={
        expanded
          ? "contents"
          : "relative h-full w-full overflow-hidden rounded-md border"
      }
    >
      <div ref={mount} className="absolute inset-0" />
      {scene.isReady && (
        <fieldset
          ref={expanded ? undefined : controlRef}
          aria-label="Battlefield audio"
          data-map-hud
          className={
            expanded
              ? "replay-audio world-glass z-10 flex"
              : "absolute top-2 right-2 z-10 flex gap-1"
          }
        >
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-10 border border-white/20 bg-black/50 text-white shadow-sm hover:bg-black/70 hover:text-white focus-visible:ring-white"
            aria-label={audioEnabled ? "Mute music" : "Unmute music"}
            title={audioEnabled ? "Mute music" : "Unmute music"}
            onClick={() => void setMusicEnabled(!audioEnabled)}
          >
            {audioEnabled ? (
              <Music2 aria-hidden className="size-4" />
            ) : (
              <Music2 aria-hidden className="size-4 opacity-60" />
            )}
            {!audioEnabled && (
              <span
                aria-hidden
                className="pointer-events-none absolute h-px w-5 -rotate-45 bg-current"
              />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-10 border border-white/20 bg-black/50 text-white shadow-sm hover:bg-black/70 hover:text-white focus-visible:ring-white"
            aria-label={sfxOn ? "Mute combat sounds" : "Unmute combat sounds"}
            title={sfxOn ? "Mute combat sounds" : "Unmute combat sounds"}
            onClick={() => setSfxEnabled(!sfxOn)}
          >
            {sfxOn ? (
              <Volume2 aria-hidden className="size-4" />
            ) : (
              <VolumeX aria-hidden className="size-4" />
            )}
          </Button>
        </fieldset>
      )}
      {scene.isReady && (
        <CombatResourceBars
          battle={resourceBattle}
          userId={
            resourceBattle.usersState.find(
              (user) => user.userId === resourceBattle.activeUserId,
            )?.hidden
              ? ""
              : (resourceBattle.activeUserId ?? "")
          }
          visibility={config.resourceBarsVisibility}
        />
      )}
      {scene.isReady && (
        // Include the responsive clearance above the gauges in the observed height.
        <div
          ref={expanded ? undefined : cameraRef}
          className={
            expanded
              ? "replay-camera z-10 flex"
              : "pointer-events-none absolute right-2 bottom-2 z-10 flex"
          }
        >
          <fieldset
            data-map-hud
            aria-label="Battlefield camera"
            title="Drag or use Q/E to rotate. Right-drag to pan. Scroll or pinch to zoom."
            className={cn(
              "pointer-events-auto flex items-center overflow-hidden",
              expanded ? "world-glass" : "bg-background/95 rounded-md border shadow-sm",
              !expanded && config.resourceBarsVisibility !== "off" && "mb-8",
              !expanded && config.resourceBarsVisibility === "mobile-only" && "md:mb-0",
            )}
          >
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 rounded-none focus-visible:ring-inset"
              aria-label="Zoom out"
              title="Zoom out"
              disabled={!camera || camera.zoom <= camera.minimumZoom}
              onClick={() => scene.scene.current?.zoomBy(1 / 1.25)}
            >
              <ZoomOut aria-hidden className="size-5" />
            </Button>
            <output
              aria-label="Battlefield zoom"
              className="min-w-12 text-center text-xs tabular-nums"
            >
              {Math.round(camera ? camera.zoom * 100 : 100)}%
            </output>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 rounded-none focus-visible:ring-inset"
              aria-label="Zoom in"
              title="Zoom in"
              disabled={!camera || camera.zoom >= camera.maximumZoom}
              onClick={() => scene.scene.current?.zoomBy(1.25)}
            >
              <ZoomIn aria-hidden className="size-5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 rounded-none border-l focus-visible:ring-inset"
              aria-label="Fit battlefield"
              title="Recenter on fighters"
              onClick={() => scene.scene.current?.resetCamera()}
            >
              <Maximize aria-hidden className="size-5" />
            </Button>
          </fieldset>
        </div>
      )}
      {assets.isError ? (
        <div
          role="alert"
          className={cn(
            "bg-background/95 relative p-3",
            expanded && "absolute inset-x-0 top-1/3 z-20",
          )}
        >
          Could not load replay artwork.{" "}
          <Button onClick={() => void assets.refetch()}>Retry</Button>
        </div>
      ) : scene.error ? (
        <p
          role="alert"
          className={cn(
            "bg-background/95 relative p-3",
            expanded && "absolute inset-x-0 top-1/3 z-20",
          )}
        >
          The battlefield could not be displayed. The recorded HP, effects and action
          text remain available.
        </p>
      ) : (
        !scene.isReady && (
          <div className="absolute inset-0 grid place-items-center">
            <Loader explanation="Loading Battlefield" />
          </div>
        )
      )}
    </div>
  );
}
