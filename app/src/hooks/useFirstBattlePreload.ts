import { useEffect, useRef } from "react";
import { api } from "@/app/_trpc/client";
import { fetchCharacterSceneCatalog } from "@/hooks/characterSprites";
import { useCombatEntry } from "@/hooks/combatEntry";
import { useTutorialStep } from "@/hooks/tutorial";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { BATTLE_SFX_ASSET_IDS } from "@/libs/combat/constants";
import {
  firstBattleArtUrls,
  openingPoseSheetUrls,
  shouldPreloadFirstBattle,
} from "@/libs/combat/firstBattlePreload";
import { preloadAudioBuffers } from "@/utils/audio";
import { prefetchMedia } from "@/utils/image";
import { useUserDataRef, useUserDataSelector } from "@/utils/UserContext";

/**
 * Downloads the tutorial's first battle while its player is still on the map before it, so the
 * fight draws soon after they tap the smoke double, also on a slow connection. Once the lesson
 * shows what it asks the player to tap, so the map's own art for the lesson has gone first, it
 * fetches the /combat route and battlefield code, the character catalog, the player's outfit
 * sheets for the pose the battle opens in, the double's portrait and idle sheet, the action
 * bar's images and the battle sounds. Each download is the request the battle makes itself, so
 * it finds them in the browser's cache; the sounds are decoded into the shared effect buffers.
 * Runs once per page, only for `shouldPreloadFirstBattle`.
 */
export const useFirstBattlePreload = (isLessonShown: boolean) => {
  const utils = api.useUtils();
  const { currentStep } = useTutorialStep();
  const { data: user } = useUserDataSelector((current) => ({
    status: current.status,
    battleId: current.battleId,
  }));
  const userRef = useUserDataRef();
  const { prepareCombatEntry } = useCombatEntry();
  const isWanted =
    isLessonShown &&
    shouldPreloadFirstBattle({
      step: currentStep,
      status: user?.status,
      battleId: user?.battleId,
    });
  const hasStartedRef = useRef(false);

  useEffect(() => {
    if (!isWanted || hasStartedRef.current) return;
    hasStartedRef.current = true;
    const preload = async () => {
      prepareCombatEntry();
      const profile = userRef.current;
      // The lesson's map scene has already settled the CDN-cached cast query.
      const cast = utils.travel.getStoryCast.getData();
      // Optional sound metadata must neither block artwork nor trigger the refresh toast.
      const assetsPromise = utils.client.misc.getAllGameAssetNames
        .query({
          ids: [...BATTLE_SFX_ASSET_IDS],
        })
        .catch(() => []);
      const catalog = await fetchCharacterSceneCatalog(utils);
      const appearance = profile ? resolveSpriteAppearance(profile) : undefined;
      if (appearance)
        await catalog.ensureProfiles?.(appearance.layers.map((layer) => layer.profile));
      const art = firstBattleArtUrls(cast);
      // The player's sheets hold the battlefield back the longest, so they go first.
      await prefetchMedia({
        textures: [
          ...(appearance ? openingPoseSheetUrls(catalog, appearance) : []),
          ...art.textures,
        ],
        images: art.images,
      });
      const assets = await assetsPromise;
      await preloadAudioBuffers(assets.map((asset) => asset.url));
    };
    // Every download is optional: the battle requests whatever is missing itself.
    void preload().catch(() => undefined);
  }, [isWanted, prepareCombatEntry, userRef, utils]);
};
