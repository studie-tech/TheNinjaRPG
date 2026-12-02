import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { READING_OPTIONS } from "@/libs/readingPreferences";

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
  it("leads every font option with a self-hosted face, so no device falls back", () => {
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
        expect(url.startsWith("/fonts/"), url).toBe(true);
        expect(existsSync(path.join(appRoot, "public", url)), url).toBe(true);
      }
    }
  });
});
