import { useEffect } from "react";
import { TRAVEL_SFX_URL } from "@/drizzle/constants";
import { useGlobalAudio } from "@/layout/GlobalAudioProvider";
import type { TravelSound } from "@/libs/rendering/world3d/travelSounds";
import { playPreloadedAudio, preloadAudioBuffers } from "@/utils/audio";

/** Share the movement sprite and live volume controls across walkable scenes. */
export const useMovementSound = (active: boolean) => {
  const { sfxOn, sfxVolume } = useGlobalAudio();
  const audible = active && sfxOn && sfxVolume > 0;
  useEffect(() => {
    if (audible) void preloadAudioBuffers([TRAVEL_SFX_URL]);
  }, [audible]);
  return (sound: TravelSound) => {
    if (audible && !document.hidden)
      void playPreloadedAudio(TRAVEL_SFX_URL, sfxVolume * sound.volume, sound);
  };
};
