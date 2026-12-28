import { useCallback, useEffect, useMemo } from "react";
import { api } from "@/app/_trpc/client";
import { type GameSettingsUser, useGameSettings } from "@/layout/GameSettings";
import { playPreloadedAudio, preloadAudioBuffers } from "@/utils/audio";

/** Resolve the scene's cues once and use the shared combat volume for each hit. */
export function useMinigameSounds<Cue extends string>(
  cues: Record<Cue, string>,
  user: GameSettingsUser | null | undefined,
) {
  const { sfxOn, setSfxEnabled, sfxVolume } = useGameSettings(user);
  const { data: assets } = api.misc.getAllGameAssetNames.useQuery({
    ids: Object.values<string>(cues),
  });
  const urls = useMemo(
    () => new Map(assets?.map(({ id, url }) => [id, url])),
    [assets],
  );
  useEffect(() => {
    if (sfxOn && urls.size) void preloadAudioBuffers([...urls.values()]);
  }, [sfxOn, urls]);

  const playSound = useCallback(
    (cue: Cue, volume: number) => {
      if (!sfxOn || !sfxVolume) return;
      const url = urls.get(cues[cue]);
      if (url) void playPreloadedAudio(url, sfxVolume * volume);
    },
    [cues, urls, sfxOn, sfxVolume],
  );
  return { sfxOn, setSfxEnabled, playSound };
}
