import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { api } from "@/app/_trpc/client";
import { getCombatStateUpdate } from "@/deltas/combat";
import { useNavigationRouter } from "@/hooks/navigation";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { BATTLE_SFX_ASSET_IDS } from "@/libs/combat/constants";
import type { combatArtUrls } from "@/libs/combat/preload";
import type { ReturnedBattle } from "@/libs/combat/types";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import { preloadAudioBuffers } from "@/utils/audio";
import { prefetchMedia } from "@/utils/image";
import { useUserDataRef } from "@/utils/UserContext";
import type { SpriteAppearance } from "@/validators/characterSprites";

/** The battlefield scene, shared by the pages that render it and the battle starts that warm it. */
export const loadCombat = () => import("@/layout/Combat");

/**
 * Prepares battle code and opening media before entering combat.
 *
 * `prepareCombatEntry` belongs in a battle-start mutation's `onMutate`, or earlier when a
 * fight becomes likely. It warms the route, scene, player's current outfit, basic actions and
 * sounds; an already-known opponent adds its opening art without another opponent query.
 * Optional downloads share work for this client and never prevent a battle from starting.
 *
 * `loadBattle` belongs at the start of the success handler, before the profile update that
 * enables the page's own battle query. A start that returns the battle masked for the player
 * fills the page's query with it; otherwise it requests the battle under that key, so the page
 * finds it loading or loaded when it mounts, instead of asking only after it renders.
 */
export const useCombatEntry = () => {
  const client = useQueryClient();
  const router = useNavigationRouter();
  const utils = api.useUtils();
  const userRef = useUserDataRef();
  const prepareCombatEntry = useCallback(
    (opponent?: Parameters<typeof combatArtUrls>[0]) => {
      // After the next paint, so the start request and the button's pending state go first.
      requestAnimationFrame(() =>
        setTimeout(() => {
          router.prefetch("/combat");
          void loadCombat().catch(() => undefined);
          void loadCombatPreload()
            .then(({ combatArtUrls }) => {
              const profile = userRef.current;
              const appearance = profile ? resolveSpriteAppearance(profile) : undefined;
              const art = combatArtUrls(opponent);
              // Client-scoped promises coalesce separate entry controls and scene remounts.
              let requests = combatPreloads.get(client);
              if (!requests) {
                requests = new Map();
                combatPreloads.set(client, requests);
              }
              const once = (key: string, load: () => Promise<void>) => {
                if (requests.has(key)) return;
                requests.set(
                  key,
                  load().catch(() => {
                    requests.delete(key);
                  }),
                );
              };
              const sources = async () => {
                const rows = await utils.gameAsset.getCharacterLibrary.fetch(
                  undefined,
                  {
                    staleTime: 5 * 60 * 1000,
                    trpc: { context: { skipBatch: true } },
                  },
                );
                return Object.fromEntries(
                  rows.map((row) => [
                    row.id,
                    row.characterManifest?.format === "model"
                      ? row.characterManifest
                      : null,
                  ]),
                );
              };
              once("actions", () => prefetchMedia({ images: art.images }));
              if (appearance)
                once(`player:${JSON.stringify(appearance)}`, () =>
                  preloadCombatCharacter(appearance, sources),
                );
              if (opponent)
                once(
                  `opponent:${JSON.stringify([art.appearance, art.textures])}`,
                  () =>
                    art.appearance
                      ? preloadCombatCharacter(art.appearance, sources)
                      : prefetchMedia({ textures: art.textures }),
                );
              once("sounds", async () => {
                // Optional metadata bypasses query-cache refresh toasts and never holds up artwork.
                const assets = await utils.client.misc.getAllGameAssetNames.query({
                  ids: [...BATTLE_SFX_ASSET_IDS],
                });
                await preloadAudioBuffers(assets.map((asset) => asset.url));
              });
            })
            .catch(() => undefined);
        }),
      );
    },
    [client, router, utils, userRef],
  );
  const loadBattle = useCallback(
    (battleId: string, battle?: ReturnedBattle) => {
      if (battle?.id !== battleId) {
        void utils.combat.getBattle.prefetch({ battleId });
        return;
      }
      utils.combat.getBattle.setData({ battleId }, (current) =>
        getCombatStateUpdate(
          current ?? { battle: null, result: null },
          { battle, result: null },
          battleId,
        ),
      );
    },
    [utils],
  );
  return { prepareCombatEntry, loadBattle };
};

/** Prepare a visible fight's media while the player chooses its setup or dialog answer. */
export const useCombatPreload = (
  enabled: boolean,
  opponent?: Parameters<typeof combatArtUrls>[0],
) => {
  const { prepareCombatEntry } = useCombatEntry();
  useEffect(() => {
    if (enabled) prepareCombatEntry(opponent);
  }, [enabled, opponent, prepareCombatEntry]);
};

/** Keep preload imports lazy and outside hooks so the React Compiler can compile them. */
const loadCombatPreload = () => import("@/libs/combat/preload");

/** Keep native model code independent of action-image and optional sound warmup. */
const preloadCombatCharacter = async (
  appearance: SpriteAppearance,
  sources: CharacterModelSources,
) => {
  const preload = await import("@/libs/rendering/world3d/characterPreload");
  await preload.preloadCombatCharacter(appearance, sources);
};

// Browser clients own these immutable media requests; account switches create a new client.
const combatPreloads = new WeakMap<object, Map<string, Promise<void>>>();
