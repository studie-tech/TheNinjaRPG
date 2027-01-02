"use client";

import { atom, useAtomValue, useSetAtom } from "jotai";
import { type ReactNode, useEffect, useEffectEvent, useRef } from "react";
import { useLocalStorage } from "@/hooks/localstorage";
import { playDialogue } from "@/utils/audio";
import { nodeText } from "@/utils/nodeText";

type Cue = {
  text: string;
  layer: "lesson" | "scene" | "call";
  sequence?: string;
  lessonId?: string;
};
const cues = atom<Cue[]>([]);
// NPCs own the conversation while a guide may still be visible underneath.
// Animal calls can overlap dialogue, as in the chase at the village gate.
const speech = atom((get) => {
  const active = get(cues);
  return (
    active.find((c) => c.layer === "scene") ?? active.find((c) => c.layer === "lesson")
  );
});
const call = atom((get) => get(cues).find((c) => c.layer === "call")?.text);

/** Bind a recording to the lifetime of the words on screen, including skip and back. */
export function DialogueVoice({
  line,
  layer = "scene",
  sequence,
  delayMs = 0,
  lessonId,
}: {
  line: ReactNode;
  layer?: Cue["layer"];
  /** Timed speakers in one sequence can finish over the next subtitle. */
  sequence?: string;
  /** Wait out transient controls during a menu or modal transition. */
  delayMs?: number;
  /** A lesson can move between controls, the map and the dock while its line stays the same. */
  lessonId?: string;
}) {
  const set = useSetAtom(cues);
  const text = nodeText(line);
  useEffect(() => {
    if (!text) return;
    const cue = { text, layer, sequence, lessonId };
    const speak = () => set((active) => [cue, ...active]);
    const timer = delayMs ? setTimeout(speak, delayMs) : undefined;
    if (!delayMs) speak();
    return () => {
      clearTimeout(timer);
      set((active) => active.filter((c) => c !== cue));
    };
  }, [text, layer, sequence, delayMs, lessonId, set]);
  return null;
}

/** One device preference for character speech across all layouts and quest surfaces. */
export const useDialoguePreference = () => useLocalStorage("dialogueOn", true);

/** Keep the voice manifest and media off the initial render and out of muted sessions. */
export function DialoguePlayer({ volume }: { volume: number }) {
  const [enabled] = useDialoguePreference();
  const words = useAtomValue(speech);
  const sound = useAtomValue(call);
  useRecording(
    enabled ? words?.text : undefined,
    volume,
    words?.sequence,
    words?.lessonId,
  );
  useRecording(sound, volume * 0.45);
  return null;
}

const loadDialogueVoices = () => import("@/libs/quest/dialogueVoices");

function useRecording(
  text: string | undefined,
  volume: number,
  sequence?: string,
  lessonId?: string,
) {
  // Keep the heard takes with the player, above transient controls. Scenes can
  // still be revisited and a buffered or autoplay-blocked take can be retried.
  const heard = useRef<{ lesson: string; keys: Set<string> } | null>(null);
  const playing = useRef(new Map<AbortController, HTMLAudioElement>());
  const audible = volume > 0;
  const getVolume = useEffectEvent(() => volume);
  // A cut within the sequence changes subtitles, not the lifetime of audible voices.
  // Leaving the scene or muting still stops the entire cast.
  const group = audible && text ? sequence : undefined;
  useEffect(() => {
    if (!group) return;
    const clips = playing.current;
    return () => {
      for (const controller of clips.keys()) controller.abort();
      clips.clear();
    };
  }, [group]);
  useEffect(() => {
    if (!text || !audible) return;
    const controller = new AbortController();
    let keyOfClip: string | undefined;
    const clips = playing.current;
    void loadDialogueVoices()
      .then(({ dialogueKey }) => {
        const key = dialogueKey(text);
        if (!key || controller.signal.aborted) return;
        if (
          lessonId &&
          heard.current?.lesson === lessonId &&
          heard.current.keys.has(key)
        )
          return;
        const audio = playDialogue(key, getVolume(), controller.signal);
        if (!audio) return;
        keyOfClip = key;
        clips.set(controller, audio);
      })
      .catch(() => undefined); // Subtitles and replies remain usable offline.
    return () => {
      // Never let an autoplay-blocked or still-buffering line start out of order.
      const audio = clips.get(controller);
      if (group && audio && !audio.paused && audio.currentTime > 0 && !audio.ended)
        return;
      if (lessonId && keyOfClip && audio && (audio.ended || audio.currentTime > 0)) {
        if (heard.current?.lesson !== lessonId)
          heard.current = { lesson: lessonId, keys: new Set() };
        heard.current.keys.add(keyOfClip);
      }
      controller.abort();
      clips.delete(controller);
    };
  }, [text, audible, group, lessonId]);
  useEffect(() => {
    for (const clip of playing.current.values()) clip.volume = volume;
  }, [volume]);
}
