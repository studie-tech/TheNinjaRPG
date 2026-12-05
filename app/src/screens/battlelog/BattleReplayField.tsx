"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import type { BattleAction } from "@/drizzle/schema";
import { useCharacterCatalogLoader } from "@/hooks/characterSprites";
import { useCombatPreferences } from "@/hooks/combat";
import { useGameScene } from "@/hooks/game-scene";
import { useLightLayout } from "@/hooks/light-layout";
import { CombatResourceBars } from "@/layout/CombatResourceBars";
import Loader from "@/layout/Loader";
import { getAudioPreference } from "@/libs/audioPreferences";
import { replayActionDetails } from "@/libs/combat/replayView";
import type { ReturnedBattle } from "@/libs/combat/types";
import { getBattleGrid } from "@/libs/combat/util";
import {
  type CombatSceneSnapshot,
  createCombatScene,
} from "@/libs/rendering/scenes/combat";
import { playPreloadedAudio, preloadAudioBuffers, savedSfxVolume } from "@/utils/audio";

/** The combat scene without combat drivers, subscriptions, inputs or tutorial effects. */
export default function BattleReplayField({
  battle,
  animate,
  seek,
  actorId,
  assetIds,
  onPresent,
  resourceBattle = battle,
  actionEntry,
}: {
  battle: ReturnedBattle;
  animate: boolean;
  seek: number;
  actorId?: string;
  assetIds: string[];
  onPresent: (logVersion?: number) => void;
  resourceBattle?: ReturnedBattle;
  actionEntry?: Pick<
    BattleAction,
    "userId" | "actionId" | "description" | "replay" | "battleRound"
  >;
}) {
  const config = useCombatPreferences();
  const lightLayout = useLightLayout();
  const mount = useRef<HTMLDivElement>(null);
  const presented = useRef(onPresent);
  const snapshot = useRef<CombatSceneSnapshot | null>(null);
  const loadCatalog = useCharacterCatalogLoader({ preload: true });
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
  const cue = actor?.spriteAction;
  const target =
    cue && getBattleGrid(1, battle).getHex({ col: cue.longitude, row: cue.latitude });
  useEffect(() => {
    const urls = loadedAssets
      ?.filter((asset) => asset.type === "SFX")
      .map((asset) => asset.url);
    if (urls?.length) void preloadAudioBuffers(urls);
  }, [loadedAssets]);
  useLayoutEffect(() => {
    presented.current = onPresent;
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
      battle,
      userId: "",
      actions: [],
      timeDiff: 0,
      assets: artwork.current.assets,
      requestedIds: artwork.current.requestedIds,
      active: animate,
      sound: getAudioPreference("sfxOn"),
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
  const scene = useGameScene(
    "combat",
    mount,
    async (element, signal, onError) =>
      createCombatScene({
        mount: element,
        signal,
        onError,
        characterCatalog: await loadCatalog(),
        getSnapshot: () => {
          if (!snapshot.current) throw new Error("Replay snapshot unavailable");
          return {
            ...snapshot.current,
            sound: getAudioPreference("sfxOn"),
            volume: savedSfxVolume(),
          };
        },
        onPresent: ({ logVersion }) => presented.current(logVersion),
        onTap: () => {},
        onHover: () => {},
        onZoom: () => {},
        play: (url, volume) => {
          void playPreloadedAudio(url, volume);
        },
        initialZoom: 1,
        lightLayout,
        interactive: false,
        showInitialAppearance: false,
      }),
    `${battle.id}:${lightLayout}`,
  );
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
    scene.scene.current?.refresh();
  }, [
    battle,
    animate,
    loadedAssets,
    scene.isReady,
    config.showGridNumbers,
    config.showHexOutlines,
  ]);
  return (
    <div className="relative overflow-hidden rounded-md border">
      <div ref={mount} />
      {scene.isReady && (
        <CombatResourceBars
          battle={resourceBattle}
          userId={resourceBattle.activeUserId ?? ""}
          visibility={config.resourceBarsVisibility}
        />
      )}
      {assets.isError ? (
        <div role="alert" className="p-3">
          Could not load replay artwork.{" "}
          <Button onClick={() => void assets.refetch()}>Retry</Button>
        </div>
      ) : scene.error ? (
        <p role="alert" className="p-3">
          The battlefield could not be displayed. The recorded HP, effects and action
          text remain available below.
        </p>
      ) : (
        !scene.isReady && <Loader explanation="Loading Battlefield" />
      )}
    </div>
  );
}
