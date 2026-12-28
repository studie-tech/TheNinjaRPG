export const youtubeVideoId = /^[\w-]{11}$/;

/** Keep only the video ID so shared timestamps and tracking parameters cannot affect playback. */
export function parseSplashVideo(value: string) {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password)
    return null;

  const host = url.hostname.replace(/^www\./, "");
  const path = url.pathname.replace(/\/$/, "");
  let id: string | null | undefined;
  if (host === "youtu.be") {
    id = path.slice(1);
  } else if (host === "youtube.com" || host === "m.youtube.com") {
    id =
      path === "/watch"
        ? url.searchParams.get("v")
        : /^\/(?:shorts|embed|live)\/(.+)$/.exec(path)?.[1];
  } else if (host === "youtube-nocookie.com") {
    id = /^\/embed\/(.+)$/.exec(path)?.[1];
  }
  if (!id || !youtubeVideoId.test(id)) return null;

  return {
    thumbnailUrl: `/api/splash/thumbnail?id=${id}`,
    watchUrl: `https://www.youtube.com/watch?v=${id}`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&start=0`,
  };
}

/** A final Markdown link keeps video announcements readable in plain-text exports. */
export const splashVideoLink =
  /\n\n\[Watch on YouTube\]\((https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11})\)$/;
