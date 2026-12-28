import { youtubeVideoId } from "@/libs/splashVideo";

/** Serve public posters without connecting the player's browser to YouTube before play. */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !youtubeVideoId.test(id)) return unavailable(400);

  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(5000)]);
  try {
    // Older videos may lack a high-resolution thumbnail.
    for (const [path, type] of [
      [`vi_webp/${id}/maxresdefault.webp`, "image/webp"],
      [`vi/${id}/hqdefault.jpg`, "image/jpeg"],
    ] as const) {
      const image = await fetch(`https://i.ytimg.com/${path}`, {
        redirect: "error",
        signal,
      });
      if (image.status === 200 && image.headers.get("content-type") === type) {
        return new Response(image.body, {
          headers: {
            "Content-Type": type,
            "Cache-Control":
              "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
            "Cross-Origin-Resource-Policy": "same-origin",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
      await image.body?.cancel();
      if (image.status !== 404) return unavailable(502);
    }
    return unavailable(404);
  } catch {
    return unavailable(502);
  }
}

function unavailable(status: number) {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}
