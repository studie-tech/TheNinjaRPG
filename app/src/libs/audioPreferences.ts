import { platform } from "@/libs/native";
import {
  safeLocalStorageGetItem,
  safeSessionStorageGetItem,
  safeSessionStorageSetItem,
} from "@/utils/storage";

type AudioPreference = "musicOn" | "sfxOn" | "buttonSfxOn";

// A new dev tab starts quiet. Remember explicit game sound choices across reloads.
const localSfxKey = "dev:gameSfxOn";
const localPreferences: Partial<Record<AudioPreference, boolean>> = {};

export const isLocalAudioSession = (): boolean =>
  typeof window !== "undefined" &&
  platform() === "web" &&
  ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);

/** Resolve playback without letting account or localStorage preferences unmute localhost. */
export const getAudioPreference = (
  key: AudioPreference,
  accountPreference?: boolean,
): boolean => {
  if (isLocalAudioSession()) {
    return (
      localPreferences[key] ??
      (key === "sfxOn" && safeSessionStorageGetItem(localSfxKey) === "true")
    );
  }
  return accountPreference ?? safeLocalStorageGetItem(key) !== "false";
};

/** Return whether the preference was handled locally instead of needing persistence. */
export const setLocalAudioPreference = (
  key: AudioPreference,
  enabled: boolean,
): boolean => {
  if (!isLocalAudioSession()) return false;
  localPreferences[key] = enabled;
  if (key === "sfxOn") safeSessionStorageSetItem(localSfxKey, String(enabled));
  return true;
};
