import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import type { NextConfig } from "next";
import {
  getRedirectUrl,
  unstable_getResponseFromNextConfig,
} from "next/experimental/testing/server";
import { snapshotEnv } from "../setup/env";

describe("legacy manual redirects", () => {
  let redirects: Awaited<ReturnType<NonNullable<NextConfig["redirects"]>>>;

  afterAll(snapshotEnv("SKIP_ENV_VALIDATION"));
  beforeAll(async () => {
    process.env.SKIP_ENV_VALIDATION = "1";
    const config = (await import("../../next.config.mjs")).default;
    redirects = await config.redirects!();
  });

  it.each(["manual", "Manual", "MANUAL"])(
    "takes a known currency topic under /%s to its maintained guide",
    async (path) => {
      const response = await unstable_getResponseFromNextConfig({
        url: `https://www.theninja-rpg.com/${path}/doku.php?id=manual%3Aryo&ref=player&utm_source=wiki`,
        nextConfig: { redirects: async () => redirects },
      });
      expect(response.status).toBe(308);
      const target = new URL(getRedirectUrl(response)!);
      expect(target.pathname).toBe("/guide/economy");
      expect(target.searchParams.get("ref")).toBe("player");
      expect(target.searchParams.get("utm_source")).toBe("wiki");
    },
  );

  it.each(["manual:ryo-other", "manual:unknown", "manual:special_locations"])(
    "retains the existing manual hub fallback for %s",
    async (topic) => {
      const response = await unstable_getResponseFromNextConfig({
        url: `https://www.theninja-rpg.com/manual/doku.php?id=${encodeURIComponent(topic)}`,
        nextConfig: { redirects: async () => redirects },
      });
      expect(new URL(getRedirectUrl(response)!).pathname).toBe("/manual");
    },
  );
});
