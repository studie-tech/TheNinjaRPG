import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { READING_OPTIONS } from "@/libs/readingPreferences";
import { isBunnyCdnUrl } from "@/utils/image";

const appRoot = path.resolve(import.meta.dirname, "../..");
const css = readFileSync(path.join(appRoot, "src/styles/globals.css"), "utf8");

/** Maps each @font-face family in globals.css to the files it loads. */
const fontFaces = () => {
  const faces = new Map<string, string[]>();
  for (const [, body] of css.matchAll(/@font-face\s*{([^}]*)}/g)) {
    const family = body?.match(/font-family:\s*"([^"]+)"/)?.[1];
    const urls = [...(body ?? "").matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1] ?? "");
    if (family) faces.set(family, [...(faces.get(family) ?? []), ...urls]);
  }
  return faces;
};

/** The first family the browser tries for a reading font option. */
const firstFamily = (value: string) => {
  const rule = css.match(
    new RegExp(
      `html\\[data-reading-font="${value}"\\]\\s*{\\s*--reading-font:\\s*([^;]+);`,
    ),
  );
  return rule?.[1]?.split(",")[0]?.trim().replace(/^"|"$/g, "");
};

describe("reading fonts", () => {
  it("serves every reading font from the media CDN", () => {
    const faces = fontFaces();
    const options = READING_OPTIONS.font.filter((option) => option.value !== "default");
    expect(options.length).toBeGreaterThan(0);
    for (const option of options) {
      const family = firstFamily(option.value);
      expect(family, option.value).toBeDefined();
      const urls = faces.get(family ?? "") ?? [];
      // Regular and bold, upright and italic, so headings and emphasis keep the face.
      expect(urls.length, `${option.value} uses ${family}`).toBeGreaterThanOrEqual(4);
      for (const url of urls) {
        expect(isBunnyCdnUrl(url), url).toBe(true);
        const source = new URL(url);
        expect(source.protocol).toBe("https:");
        expect(source.pathname.startsWith("/f/")).toBe(true);
        expect(source.search).toBe("");
        expect(source.hash).toBe("");
      }
    }
  });
});
