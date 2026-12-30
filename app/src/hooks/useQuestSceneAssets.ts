import { api } from "@/app/_trpc/client";
import { IMG_SCENE_BACKGROUND } from "@/drizzle/constants";
import { isFirstPartyMediaUrl } from "@/utils/image";

/** A scene can name a background asset or supply an image from the game's media hosts. */
export const useQuestSceneAssets = (
  sceneBackground: string | undefined,
  characterIds: string[],
  enabled = true,
) => {
  const hasUrl = sceneBackground?.includes(":") || sceneBackground?.includes("/");
  const direct =
    hasUrl && sceneBackground && isFirstPartyMediaUrl(sceneBackground)
      ? sceneBackground
      : undefined;
  const assetIds =
    sceneBackground && !hasUrl ? [sceneBackground, ...characterIds] : characterIds;
  const { data: assets, isLoading } = api.gameAsset.getSceneAssets.useQuery(
    { assetIds },
    { enabled: enabled && assetIds.length > 0 },
  );

  // Do not flash the default room between illustrations.
  const background = isLoading
    ? undefined
    : direct ||
      assets?.find((asset) => asset.type === "SCENE_BACKGROUND")?.image ||
      IMG_SCENE_BACKGROUND;
  return { background, assets };
};
