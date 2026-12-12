/**
 * `_next/static` can be served from a pull zone in front of production (bunny.net),
 * which bills bandwidth rather than requests. The zone caches by the origin's
 * Cache-Control, so those hashed files stay a year, and it answers for that path alone:
 * the cached tRPC batch keeps going to the app, where Vercel's edge already serves it.
 *
 * The zone only ever holds production's assets, so a preview or local build asking it for
 * their own hashed chunks would be served production's 404: it is used on production
 * alone, and only by the `tnr` project, whose domain the zone pulls from.
 *
 * @param {{ cdnUrl: string | undefined, vercelEnv: string | undefined }} env
 * @returns {string | undefined}
 */
export const cdnOrigin = (env) => {
  if (!env.cdnUrl) return undefined;
  if (env.vercelEnv !== "production") return undefined;
  return env.cdnUrl.replace(/\/+$/, "");
};

/**
 * Cross-origin assets are fetched in CORS mode, because Next marks its chunks
 * `crossorigin`, so the directives that name 'self' have to name the zone as well. The
 * zone serves `/_next/static` only. font-src and worker-src also name it so any font or
 * worker emitted under `/_next/static` loads; `public/` and `/sw.js` are served from
 * the origin, and so are Web Workers (`turbopackWorkerAssetPrefix` in `next.config.mjs`),
 * because a worker's script must be same-origin.
 * Embedded model textures are decoded through temporary object URLs; Three's
 * image-bitmap loader fetches those URLs, so connect-src also allows blob:.
 *
 * @param {string | undefined} origin
 * @returns {string}
 */
export const contentSecurityPolicy = (origin) => {
  const zone = origin ? ` ${origin}` : "";
  const csp = `
  default-src 'self';
  script-src 'self' 'unsafe-eval' 'unsafe-inline' *.google-analytics.com *.analytics.google.com *.googletagmanager.com *.doubleclick.net *.clerk.accounts.dev *.vercel.live *.paypal.com *.paypalobjects.com *.tiny.cloud *.theninja-rpg.com *.opendns.com *.termly.io connect.facebook.net va.vercel-scripts.com *.redditstatic.com analytics.tiktok.com clerk.www.theninja-rpg.com challenges.cloudflare.com${zone};
  child-src 'self' *.doubleclick.net *.paypal.com ghbtns.com *.youtube.com www.youtube-nocookie.com player.vimeo.com w.soundcloud.com open.spotify.com *.widgetbot.io *.termly.io *.googletagmanager.com https://fastsvr.com https://www.facebook.com challenges.cloudflare.com;
  style-src 'self' 'unsafe-inline' *.googleapis.com *.tiny.cloud${zone};
  img-src * blob: data:;
  media-src 'self' https://uploadthing.b-cdn.net https://*.ufs.sh;
  connect-src * blob:;
  font-src 'self' https://uploadthing.b-cdn.net${zone};
  worker-src 'self' blob:${zone};
`;
  return csp.replace(/\n/g, "");
};
