"use client";

import { atom, useAtomValue, useSetAtom } from "jotai";
import { type ReactNode, useEffect, useEffectEvent, useRef } from "react";
import { useLocalStorage } from "@/hooks/localstorage";
import { playDialogue } from "@/utils/audio";
import { nodeText } from "@/utils/nodeText";

type Cue = { text: string; layer: "lesson" | "scene" | "call" };
const cues = atom<Cue[]>([]);
// NPCs own the conversation while a guide may still be visible underneath.
// Animal calls can overlap dialogue, as in the chase at the village gate.
const speech = atom((get) => {
  const active = get(cues);
  return (
    active.find((c) => c.layer === "scene") ?? active.find((c) => c.layer === "lesson")
  )?.text;
});
const call = atom((get) => get(cues).find((c) => c.layer === "call")?.text);

/** Bind a recording to the lifetime of the words on screen, including skip and back. */
export function DialogueVoice({
  line,
  layer = "scene",
  delayMs = 0,
}: {
  line: ReactNode;
  layer?: Cue["layer"];
  /** Wait out transient controls during a menu or modal transition. */
  delayMs?: number;
}) {
  const set = useSetAtom(cues);
  const text = nodeText(line);
  useEffect(() => {
    if (!text) return;
    const cue = { text, layer };
    const speak = () => set((active) => [cue, ...active]);
    const timer = delayMs ? setTimeout(speak, delayMs) : undefined;
    if (!delayMs) speak();
    return () => {
      clearTimeout(timer);
      set((active) => active.filter((c) => c !== cue));
    };
  }, [text, layer, delayMs, set]);
  return null;
}

/** One device preference for character speech across all layouts and quest surfaces. */
export const useDialoguePreference = () => useLocalStorage("dialogueOn", true);

/** Keep the voice manifest and media off the initial render and out of muted sessions. */
export function DialoguePlayer({ volume }: { volume: number }) {
  const [enabled] = useDialoguePreference();
  const words = useAtomValue(speech);
  const sound = useAtomValue(call);
  useRecording(enabled ? words : undefined, volume);
  useRecording(sound, volume * 0.45);
  return null;
}

const loadDialogueVoices = () => import("@/libs/quest/dialogueVoices");

function useRecording(text: string | undefined, volume: number) {
  const current = useRef<HTMLAudioElement | null>(null);
  const audible = volume > 0;
  const getVolume = useEffectEvent(() => volume);
  useEffect(() => {
    if (!text || !audible) return;
    const controller = new AbortController();
    void loadDialogueVoices()
      .then(({ dialogueKey }) => {
        const key = dialogueKey(text);
        if (!key || controller.signal.aborted) return;
        current.current = playDialogue(key, getVolume(), controller.signal);
      })
      .catch(() => undefined); // Subtitles and replies remain usable offline.
    return () => {
      controller.abort();
      current.current = null;
    };
  }, [text, audible]);
  useEffect(() => {
    if (current.current) current.current.volume = volume;
  }, [volume]);
}
