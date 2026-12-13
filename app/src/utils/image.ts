import { withAbortTimeout } from "@/utils/http";

/** Bunny pull zones that support the image optimizer query parameters. */
const BUNNY_CDN_HOSTS = ["uploadthing.b-cdn.net", "tnr-storage-cdn.b-cdn.net"];
/** The game's own UploadThing app; utfs.io serves every UploadThing app's files. */
const UPLOADTHING_APP_HOST = "ui0arpl8sm.ufs.sh";
const LEGACY_UPLOADTHING_HOSTS = ["utfs.io", UPLOADTHING_APP_HOST];
// Match the runtime character-media download budget so slow connections can finish.
const MEDIA_PREFETCH_TIMEOUT_MS = 30_000;

export const isBunnyCdnUrl = (url: string) => {
  try {
    return BUNNY_CDN_HOSTS.includes(new URL(url).hostname);
  } catch {
    return false;
  }
};

/**
 * Whether an image is served by the game's own media hosts (its Bunny pull zones or its
 * UploadThing app), so loading it reveals nothing to a host a player chose.
 */
export const isFirstPartyMediaUrl = (src: string) => {
  try {
    const url = new URL(src);
    return (
      url.protocol === "https:" &&
      [...BUNNY_CDN_HOSTS, UPLOADTHING_APP_HOST].includes(url.hostname)
    );
  } catch {
    return false;
  }
};

/**
 * Media a standalone build ships beside its page, keyed by CDN URL without query or
 * fragment. Set once at startup; the web app never sets it.
 */
let bundledMedia: ReadonlyMap<string, string> | null = null;
let onUnbundledMedia: ((url: string) => void) | null = null;

/** Serve media from a standalone build's own files instead of the CDN; null stops it. */
export const serveBundledMedia = (
  media: ReadonlyMap<string, string> | null,
  onMissing?: (url: string) => void,
) => {
  bundledMedia = media;
  onUnbundledMedia = onMissing ?? null;
};

/** The CDN URL a media key is stored under: no query or fragment, canonical host. */
export const bundledMediaKey = (src: string) => src.split("#")[0]?.split("?")[0] ?? src;

/** Routes legacy UploadThing hostnames through the Bunny pull zone. */
export const transformImageUrl = (src: string) => {
  let routed = src;
  try {
    const url = new URL(src);
    if (LEGACY_UPLOADTHING_HOSTS.includes(url.hostname)) {
      url.hostname = "uploadthing.b-cdn.net";
      routed = url.toString();
    }
  } catch {
    // Relative and otherwise non-URL sources are left unchanged.
  }
  if (!bundledMedia || !/^https?:/.test(routed)) return routed;
  const local = bundledMedia.get(bundledMediaKey(routed));
  if (local) return local;
  onUnbundledMedia?.(routed);
  return routed;
};

/** Requests a Bunny rendition width, forcing detection for extensionless uploads. */
export const bunnyImageUrl = (src: string, width: number) =>
  withBunnyWidth(src, width, (url) => {
    if (!/\.[a-z0-9]+$/i.test(url.pathname)) {
      url.searchParams.set("optimizer", "image");
    }
  });

/**
 * Game texture URL: host rewrite plus an optional Bunny width.
 * Zero skips rendition parameters; packed atlases use raw keys to bypass the optimizer.
 * Omit `optimizer=image`: forcing optimization of extensionless UploadThing keys
 * can cache renditions incompatible with travel-map portraits.
 */
export const textureImageUrl = (src: string, width = 50) => withBunnyWidth(src, width);

/** Rewrite the host and, for a valid width on Bunny, request that rendition. */
const withBunnyWidth = (src: string, width: number, customize?: (url: URL) => void) => {
  const transformed = transformImageUrl(src);
  if (!isBunnyCdnUrl(transformed) || !Number.isFinite(width) || width <= 0) {
    return transformed;
  }
  const url = new URL(transformed);
  url.searchParams.set("width", String(Math.round(width)));
  customize?.(url);
  return url.toString();
};

/**
 * Read original dimensions in the browser without recompressing uploads. Unreadable
 * files reject with user-facing feedback; both outcomes release the temporary object URL.
 */
export const getImageDimensions = (
  file: File,
): Promise<{ width: number; height: number }> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Unable to read this image. Please choose another file."));
    };
    image.src = url;
  });

/**
 * Download media into the browser's HTTP cache before a scene requests the same URLs, a few
 * at a time and at low priority so the current page's own requests go first. `textures` are
 * fetched the way scenes and character media fetch them; `images` load as `<img>` elements
 * do. A failed or timed-out download is skipped; the scene requests it again.
 */
export const prefetchMedia = async (
  media: { textures?: string[]; images?: string[] },
  concurrency = 2,
) => {
  const queue = [
    ...[...new Set(media.textures)].map((url) => () => prefetchTexture(url)),
    ...[...new Set(media.images)].map((url) => () => prefetchImage(url)),
  ];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await next();
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
};

/** Reads the whole body, so the response is complete in the cache. */
const prefetchTexture = (url: string) =>
  withAbortTimeout(async (signal) => {
    const response = await fetch(url, { priority: "low", signal });
    await response.arrayBuffer();
  }, MEDIA_PREFETCH_TIMEOUT_MS).catch(() => undefined);

const prefetchImage = (url: string) =>
  new Promise<void>((resolve) => {
    const image = new Image();
    image.fetchPriority = "low";
    const finish = () => {
      clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      resolve();
    };
    const timer = setTimeout(() => {
      finish();
      image.removeAttribute("src");
    }, MEDIA_PREFETCH_TIMEOUT_MS);
    image.onload = finish;
    image.onerror = finish;
    image.src = url;
  });
