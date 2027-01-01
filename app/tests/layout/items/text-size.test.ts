import { expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cn } from "@/libs/shadui";

it.each(["items", "jutsus"])(
  "sets no text of %s in fixed pixels, which the Text Size setting misses",
  (folder) => {
    const root = join(import.meta.dirname, "../../../src/layout", folder);
    const files = readdirSync(root, { recursive: true, encoding: "utf8" });
    const fixed: string[] = [];
    for (const file of files.filter((name) => /\.tsx?$/.test(name))) {
      const source = readFileSync(join(root, file), "utf8");
      for (const [found] of source.matchAll(/\b(?:text|leading)-\[[\d.]+px\]/g))
        fixed.push(`${file}: ${found}`);
    }
    expect(fixed).toEqual([]);
  },
);

it("merges scaled text as a size with its line height, never as a colour", () => {
  expect(cn("text-scaled-13/18 text-muted-foreground", "text-scaled-11")).toBe(
    "text-muted-foreground text-scaled-11",
  );
  expect(cn("text-scaled-12.5 text-foreground", "text-primary text-sm")).toBe(
    "text-primary text-sm",
  );
  expect(cn("leading-4", "leading-scaled-18")).toBe("leading-scaled-18");
  expect(cn("leading-4", "text-scaled-13/18")).toBe("text-scaled-13/18");
});
