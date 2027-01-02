/**
 * Audio utility functions for handling browser compatibility and user interactions
 */

import { transformImageUrl } from "@/utils/image";
import { clamp } from "@/utils/math";
import { safeLocalStorageGetItem } from "@/utils/storage";

/** Device volume must be safe to assign directly to an HTML media element. */
export const savedAudioVolume = (key: "musicVolume" | "sfxVolume") => {
  const fallback = key === "musicVolume" ? 0.5 : 0.8;
  const saved = safeLocalStorageGetItem(key);
  try {
    const volume: unknown = saved === null ? null : JSON.parse(saved);
    return typeof volume === "number" && Number.isFinite(volume)
      ? clamp(volume, 0, 1)
      : fallback;
  } catch {
    return fallback;
  }
};

/** Effects also play outside the React audio provider, including in battle replays. */
export const savedSfxVolume = () => savedAudioVolume("sfxVolume");

/**
 * Detect if the current browser is Safari or iOS
 */
export const isSafariOrIOS = (): boolean => {
  if (typeof window === "undefined") return false;

  const userAgent = window.navigator.userAgent;
  const isSafari = /^((?!chrome|android).)*safari/i.test(userAgent);
  const isIOS = /iPad|iPhone|iPod/.test(userAgent);

  return isSafari || isIOS;
};

/**
 * Add event listeners to detect user interaction
 */
export const addUserInteractionListeners = (callback?: () => void): (() => void) => {
  if (typeof window === "undefined") return () => {};

  const events = ["click", "touchstart", "keydown"];

  const handleInteraction = () => {
    if (callback) callback();

    // Remove listeners after first interaction
    events.forEach((event) => {
      document.removeEventListener(event, handleInteraction);
    });
  };

  events.forEach((event) => {
    document.addEventListener(event, handleInteraction, { once: true });
  });

  // Return cleanup function
  return () => {
    events.forEach((event) => {
      document.removeEventListener(event, handleInteraction);
    });
  };
};

/**
 * Create an audio context for better browser compatibility
 * This helps with iOS Safari audio issues
 */
export const createAudioContext = (): AudioContext | null => {
  if (typeof window === "undefined") return null;

  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    return new AudioContextClass();
  } catch (error) {
    console.warn("AudioContext not supported:", error);
    return null;
  }
};

/**
 * Resume audio context if it's suspended (common on iOS)
 */
export const resumeAudioContext = async (
  audioContext: AudioContext,
): Promise<boolean> => {
  if (!audioContext) return false;

  try {
    if (audioContext.state === "suspended") {
      await audioContext.resume();
    }
    return audioContext.state === "running";
  } catch (error) {
    console.error("Failed to resume audio context:", error);
    return false;
  }
};

// Type for window-level audio cache to survive module reloads
declare global {
  interface Window {
    __audioCache?: Map<string, HTMLAudioElement>;
    __sharedAudioContext?: AudioContext;
    __audioBufferCache?: Map<string, AudioBuffer>;
    __audioBufferPending?: Map<string, Promise<AudioBuffer>>;
  }
}

// Get audio cache (stored on window to survive HMR)
const getAudioCache = (): Map<string, HTMLAudioElement> => {
  if (typeof window === "undefined") return new Map();
  if (!window.__audioCache) {
    window.__audioCache = new Map<string, HTMLAudioElement>();
  }
  return window.__audioCache;
};

// Get shared AudioContext (stored on window to survive HMR)
const getSharedAudioContext = (): AudioContext | null => {
  if (typeof window === "undefined") return null;
  if (!window.__sharedAudioContext) {
    window.__sharedAudioContext = createAudioContext() ?? undefined;
  }
  return window.__sharedAudioContext ?? null;
};

/** Resume effect playback during a user gesture, before background notifications arrive. */
export const unlockAudioPlayback = () => {
  const context = getSharedAudioContext();
  if (context && audioHolds.size === 0) void resumeAudioContext(context);
};

/** Why effect playback is silenced; it plays again once no reason holds it. */
export type AudioHold = "host" | "ad" | "muted";
const audioHolds = new Set<AudioHold>();
/** Effects playing through audio elements, which a suspended context does not silence. */
const elementsPlaying = new Set<HTMLAudioElement>();

/**
 * Silence effect playback for one reason, such as a host pause, a portal's ad or the
 * host's mute, cutting off sounds already playing. Releasing a reason resumes playback
 * only once no other reason still holds it.
 */
export const holdAudioPlayback = (reason: AudioHold, held: boolean) => {
  if (held) audioHolds.add(reason);
  else audioHolds.delete(reason);
  if (audioHolds.size > 0) {
    for (const element of elementsPlaying) element.pause();
    elementsPlaying.clear();
  }
  const context = getSharedAudioContext();
  if (!context) return;
  if (audioHolds.size > 0) void context.suspend().catch(() => undefined);
  else void resumeAudioContext(context);
};

// Get audio buffer cache (stored on window to survive HMR)
const getAudioBufferCache = (): Map<string, AudioBuffer> => {
  if (typeof window === "undefined") return new Map();
  if (!window.__audioBufferCache) {
    window.__audioBufferCache = new Map<string, AudioBuffer>();
  }
  return window.__audioBufferCache;
};

// Get audio buffer pending cache (stored on window to survive HMR)
const getAudioBufferPending = (): Map<string, Promise<AudioBuffer>> => {
  if (typeof window === "undefined") return new Map();
  if (!window.__audioBufferPending) {
    window.__audioBufferPending = new Map<string, Promise<AudioBuffer>>();
  }
  return window.__audioBufferPending;
};

const decodeAudioDataAsync = (
  ctx: AudioContext,
  data: ArrayBuffer,
): Promise<AudioBuffer> => {
  // Wrap both promise-returning and callback forms
  return new Promise<AudioBuffer>((resolve, reject) => {
    try {
      const result = ctx.decodeAudioData(
        data,
        (buffer) => resolve(buffer),
        (err) => reject(err instanceof Error ? err : new Error(String(err))),
      );
      // If result is promise-like, chain it to resolve/reject
      if (
        typeof result === "object" &&
        result !== null &&
        typeof (result as { then?: unknown }).then === "function"
      ) {
        (result as unknown as Promise<AudioBuffer>)
          .then((buffer) => resolve(buffer))
          .catch((err) => reject(err instanceof Error ? err : new Error(String(err))));
      }
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
};

/**
 * Preload audio into decoded AudioBuffers using Web Audio API for instant playback.
 */
export const preloadAudioBuffers = async (urls: string[]) => {
  if (typeof window === "undefined") return;
  const ctx = getSharedAudioContext();
  if (!ctx) return;
  const bufferCache = getAudioBufferCache();
  const bufferPending = getAudioBufferPending();
  // Uploads play from the Bunny pull zone, whose 30-day caching outlives a direct UploadThing copy.
  const unique = [...new Set(urls.filter(Boolean).map(transformImageUrl))];
  const results = await Promise.allSettled(
    unique.map(async (url) => {
      const cached = bufferCache.get(url);
      if (cached) return cached;
      const existing = bufferPending.get(url);
      if (existing) return existing;
      const promise = (async () => {
        const response = await fetch(url, { mode: "cors", cache: "force-cache" });
        if (!response.ok) throw new Error(`Failed to fetch audio buffer: ${url}`);
        const arrayBuffer = await response.arrayBuffer();
        const buffer = await decodeAudioDataAsync(ctx, arrayBuffer);
        bufferCache.set(url, buffer);
        return buffer;
      })().finally(() => bufferPending.delete(url));
      bufferPending.set(url, promise);
      return promise;
    }),
  );
  const failed = results.filter((r) => r.status === "rejected");
  if (failed.length) {
    console.warn(`preloadAudioBuffers: ${failed.length} audio file(s) failed`);
  }
};

/** A playback rate within ±10%, so a sound repeated in quick succession never sounds canned. */
const randomPitch = () => 0.9 + Math.random() * 0.2;

/**
 * Play a preloaded audio URL (falls back to on-demand if not preloaded), each time at a
 * slightly different pitch.
 */
export const playPreloadedAudio = async (
  source: string,
  volume = 0.8,
  clip?: { offset: number; duration: number; rate: number; pan?: number },
): Promise<void> => {
  if (!source || typeof window === "undefined") return;
  // Preloads are keyed by the same CDN address.
  const url = transformImageUrl(source);
  const ctx = getSharedAudioContext();
  const bufferCache = getAudioBufferCache();
  const bufferPending = getAudioBufferPending();

  // Check if buffer is cached
  let buffer = bufferCache.get(url);

  // A timed cue belongs to this frame. Never queue contacts during loading or
  // play an entire audio sprite through the element fallback.
  if (clip && (!buffer || ctx?.state !== "running")) return;

  // If not cached but pending, wait for it
  if (!buffer && bufferPending.has(url)) {
    try {
      buffer = await bufferPending.get(url);
    } catch (err) {
      console.warn("Failed to load pending buffer:", url, err);
    }
  }

  // A held context stays silent, including for sounds that waited for their buffer.
  if (audioHolds.size > 0) return;
  if (ctx && buffer) {
    try {
      await resumeAudioContext(ctx);
      // A hold may have begun while the context resumed.
      if (audioHolds.size > 0) return;
      const gain = ctx.createGain();
      const vol = clamp(volume, 0, 1);
      gain.gain.value = vol;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = clip
        ? clip.rate * (0.96 + Math.random() * 0.08)
        : randomPitch();
      const panner = clip?.pan ? ctx.createStereoPanner?.() : undefined;
      source.connect(gain);
      if (panner) {
        panner.pan.value = clamp(clip?.pan ?? 0, -1, 1);
        gain.connect(panner).connect(ctx.destination);
      } else gain.connect(ctx.destination);
      if (clip) source.start(0, clip.offset, clip.duration);
      else source.start(0);
      source.onended = () => {
        try {
          source.disconnect();
          gain.disconnect();
          panner?.disconnect();
        } catch {}
      };
      return;
    } catch (err) {
      console.warn("Buffer playback failed:", url, err);
      if (clip) return;
      // Fall through to element-based playback
    }
  }

  // Element-based fallback (still allows overlapping via clone), never while held
  if (audioHolds.size > 0) return;
  const audioCache = getAudioCache();
  let audio = audioCache.get(url);
  if (!audio) {
    audio = new Audio(url);
    try {
      audio.crossOrigin = "anonymous";
    } catch {}
    audioCache.set(url, audio);
  }
  const node = audio.cloneNode(true) as HTMLAudioElement;
  node.volume = clamp(volume, 0, 1);
  // The same variation as buffer playback; the pitch follows the rate.
  node.preservesPitch = false;
  node.playbackRate = randomPitch();
  try {
    node.crossOrigin = "anonymous";
  } catch {}
  elementsPlaying.add(node);
  node.addEventListener("ended", () => elementsPlaying.delete(node), { once: true });
  try {
    await node.play();
  } catch {
    // Ignore play errors (autoplay restrictions etc.)
    elementsPlaying.delete(node);
  }
};

/**
 * Check if an iframe element is user-embedded (eligible for global mute)
 * @param iframe - The iframe element to check
 * @returns True if the iframe element is user-embedded, false otherwise
 */
export const isUserIframe = (iframe: HTMLIFrameElement): boolean => {
  return !!iframe && iframe.hasAttribute("data-user-iframe");
};

/**
 * Get all user iframes on the page
 * @returns All user iframes on the page
 */
export const getAllUserIframes = (): HTMLIFrameElement[] => {
  if (typeof window === "undefined") return [];
  const selector = "iframe[data-user-iframe]";
  return Array.from(document.querySelectorAll<HTMLIFrameElement>(selector));
};

/**
 * Determine if an iframe src URL points to an allowed provider
 */
export const isAllowedIframeUrl = (src: string): boolean => {
  try {
    const url = new URL(src);
    const host = url.hostname.replace(/^www\./, "");
    if (host === "youtube.com" || host === "youtube-nocookie.com") return true;
    if (host === "youtu.be") return true;
    if (host === "player.vimeo.com" || host === "vimeo.com") return true;
    // Only allow exactly 'soundcloud.com' or its direct subdomains
    if (host === "soundcloud.com" || host.endsWith(".soundcloud.com")) return true;
    if (host === "spotify.com" || host.endsWith(".spotify.com")) return true;
    return false;
  } catch {
    return false;
  }
};

/**
 * Name of the service behind an allowed iframe URL, shown on its click-to-load placeholder
 */
export const getIframeProviderName = (src: string): string => {
  try {
    const host = new URL(src).hostname;
    const isOnDomain = (domain: string) =>
      host === domain || host.endsWith(`.${domain}`);
    if (["youtube.com", "youtube-nocookie.com", "youtu.be"].some(isOnDomain)) {
      return "YouTube";
    }
    if (isOnDomain("vimeo.com")) return "Vimeo";
    if (isOnDomain("soundcloud.com")) return "SoundCloud";
    if (isOnDomain("spotify.com")) return "Spotify";
  } catch {
    // Unparseable URLs never pass isAllowedIframeUrl; fall through to a generic label
  }
  return "an external site";
};

/**
 * Serve YouTube embeds from www.youtube-nocookie.com, which does not set YouTube's
 * tracking cookies until the viewer plays the video and is the no-cookie host the CSP
 * allows
 */
export const toPrivacyEnhancedEmbedUrl = (src: string): string => {
  try {
    const url = new URL(src);
    const host = url.hostname.replace(/^www\./, "");
    const isYouTube = host === "youtube.com" || host === "youtube-nocookie.com";
    if (!isYouTube || !url.pathname.startsWith("/embed/")) return src;
    url.hostname = "www.youtube-nocookie.com";
    return url.toString();
  } catch {
    return src;
  }
};

/**
 * Remove autoplay permission from an iframe
 * @param iframe - The iframe element to remove autoplay permission from
 * @returns void
 */
const removeAutoplayPermission = (iframe: HTMLIFrameElement) => {
  const allow = iframe.getAttribute("allow") || "";
  if (!allow) return;
  if (!/\bautoplay\b/i.test(allow)) return;
  iframe.setAttribute("data-original-allow", allow);
  const newAllow = allow
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s && s.toLowerCase() !== "autoplay")
    .join("; ");
  iframe.setAttribute("allow", newAllow);
};

/**
 * Restore autoplay permission to an iframe
 * @param iframe - The iframe element to restore autoplay permission to
 * @returns void
 */
const restoreAutoplayPermission = (iframe: HTMLIFrameElement) => {
  const original = iframe.getAttribute("data-original-allow");
  if (original !== null) {
    iframe.setAttribute("allow", original);
    iframe.removeAttribute("data-original-allow");
  }
};

/**
 * Mute a user iframe (best-effort across providers)
 * @param iframe - The iframe element to mute
 * @returns
 */
export const muteUserIframe = (iframe: HTMLIFrameElement): void => {
  if (!isUserIframe(iframe) || !iframe.src) return;
  try {
    const url = new URL(iframe.src);
    const host = url.hostname.replace(/^www\./, "");
    if (host === "youtube.com" || host === "youtube-nocookie.com") {
      url.searchParams.set("mute", "1");
      iframe.src = url.toString();
      return;
    }
    if (host === "youtu.be") {
      const videoId = url.pathname.substring(1);
      iframe.src = `https://www.youtube.com/embed/${videoId}?mute=1`;
      return;
    }
    if (host === "player.vimeo.com" || host === "vimeo.com") {
      url.searchParams.set("muted", "1");
      iframe.src = url.toString();
      return;
    }
    const allowedSoundCloudHosts = ["soundcloud.com", "www.soundcloud.com"];
    if (allowedSoundCloudHosts.includes(url.hostname)) {
      url.searchParams.set("auto_play", "false");
      iframe.src = url.toString();
      return;
    }
    // Generic fallback for providers without a mute flag, such as Spotify
    removeAutoplayPermission(iframe);
  } catch {
    // As a last resort, remove autoplay permission
    removeAutoplayPermission(iframe);
  }
};

/**
 * Unmute a user iframe
 * @param iframe - The iframe element to unmute
 * @returns void
 */
export const unmuteUserIframe = (iframe: HTMLIFrameElement): void => {
  if (!isUserIframe(iframe) || !iframe.src) return;
  try {
    const url = new URL(iframe.src);
    const host = url.hostname.replace(/^www\./, "");
    if (host === "youtube.com" || host === "youtube-nocookie.com") {
      url.searchParams.delete("mute");
      iframe.src = url.toString();
      return;
    }
    if (host === "youtu.be") {
      const videoId = url.pathname.substring(1);
      iframe.src = `https://www.youtube.com/embed/${videoId}`;
      return;
    }
    if (host === "player.vimeo.com" || host === "vimeo.com") {
      url.searchParams.delete("muted");
      iframe.src = url.toString();
      return;
    }
    // Generic fallback: restore autoplay permission if we removed it
    restoreAutoplayPermission(iframe);
  } catch {
    restoreAutoplayPermission(iframe);
  }
};

/**
 * Mute all user iframes on the page
 * @returns void
 */
export const muteAllUserIframes = (): void => {
  const iframes = getAllUserIframes();
  iframes.forEach(muteUserIframe);
};

/**
 * Unmute all user iframes on the page
 * @returns void
 */
export const unmuteAllUserIframes = (): void => {
  const iframes = getAllUserIframes();
  iframes.forEach(unmuteUserIframe);
};

/**
 * Set mute state for all user iframes, and for the ones added to the page from now on
 * @param muted - The mute state to set
 * @returns void
 */
export const setIframeMuteState = (muted: boolean): void => {
  iframesMuted = muted;
  if (muted) {
    muteAllUserIframes();
  } else {
    unmuteAllUserIframes();
  }
};

/**
 * Mute user iframes as they are added to the DOM, leaving the ones already there alone.
 * Every mounted consumer holds one observation; the DOM is observed until the last one stops.
 * @param muted - Whether added iframes get muted
 * @returns A function that ends this observation
 */
export const observeUserIframes = (muted: boolean): (() => void) => {
  iframesMuted = muted;
  iframeObserver ??= new MutationObserver(muteAddedIframes);
  activeObservations += 1;
  if (activeObservations === 1) {
    iframeObserver.observe(document.body, { childList: true, subtree: true });
  }
  return () => {
    activeObservations -= 1;
    if (activeObservations === 0) iframeObserver?.disconnect();
  };
};

/** Apply the current mute preference to user embeds inserted directly or inside added containers. */
const muteAddedIframes = (mutations: MutationRecord[]) => {
  mutations.forEach((mutation) => {
    mutation.addedNodes.forEach((node) => {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const element = node as Element;

        if (
          element.tagName === "IFRAME" &&
          isUserIframe(element as HTMLIFrameElement)
        ) {
          if (iframesMuted) {
            muteUserIframe(element as HTMLIFrameElement);
          }
        }

        const userIframes =
          element.querySelectorAll?.("iframe[data-user-iframe]") || [];
        userIframes.forEach((iframe) => {
          if (iframesMuted) {
            muteUserIframe(iframe as HTMLIFrameElement);
          }
        });
      }
    });
  });
};

let iframesMuted = false;
let iframeObserver: MutationObserver | null = null;
let activeObservations = 0;

/** Stream spoken lines at their recorded pitch. A blocked first line can still
 * start on the next gesture, but only while its subtitle is current. */
export function playDialogue(key: string, volume: number, signal: AbortSignal) {
  if (signal.aborted || audioHolds.size || document.hidden) return null;
  const audio = new Audio(transformImageUrl(`https://utfs.io/f/${key}`));
  audio.volume = clamp(volume, 0, 1);
  elementsPlaying.add(audio);
  const stop = () => {
    elementsPlaying.delete(audio);
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  };
  signal.addEventListener("abort", stop, { once: true });
  audio.onended = audio.onerror = () => elementsPlaying.delete(audio);
  const play = () => {
    if (!elementsPlaying.has(audio) || document.hidden) return;
    void audio.play().catch((error: unknown) => {
      if (
        elementsPlaying.has(audio) &&
        error instanceof Error &&
        error.name === "NotAllowedError"
      ) {
        const remove = addUserInteractionListeners(play);
        signal.addEventListener("abort", remove, { once: true });
      } else elementsPlaying.delete(audio);
    });
  };
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) audio.pause();
      else play();
    },
    { signal },
  );
  play();
  return audio;
}
