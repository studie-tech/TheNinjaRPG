import { describe, expect, it } from "bun:test";
import {
  DECORATION_ASSETS,
  DECORATION_ASSETS_BY_KEY,
  mergeDecorationAssets,
  resolveDecorationAsset,
} from "@/libs/sector-map/decorations";

describe("decoration asset registry merge", () => {
  it("overlays DB rows over the built-ins, DB winning on key collisions", () => {
    const builtin = DECORATION_ASSETS[0]!;
    const merged = mergeDecorationAssets([
      {
        key: builtin.key,
        imageUrl: "https://cdn.example/reskinned.png",
        windAffected: false,
        small: false,
        randomRotation: true,
        renderScale: 1,
      },
      {
        key: "custom.statue",
        imageUrl: "https://cdn.example/statue.png",
        windAffected: false,
        small: false,
        randomRotation: false,
        renderScale: 1,
      },
    ]);
    expect(merged.get(builtin.key)?.filepath).toBe("https://cdn.example/reskinned.png");
    expect(merged.get(builtin.key)?.randomRotation).toBe(true);
    expect(merged.get("custom.statue")?.filepath).toBe(
      "https://cdn.example/statue.png",
    );
    // Untouched built-ins remain
    expect(merged.size).toBe(DECORATION_ASSETS_BY_KEY.size + 1);
    const other = DECORATION_ASSETS[1]!;
    expect(merged.get(other.key)).toEqual(other);
  });

  it("resolves decoration objects through the provided registry", () => {
    const registry = mergeDecorationAssets([
      {
        key: "custom.statue",
        imageUrl: "https://cdn.example/statue.png",
        windAffected: true,
        small: false,
        randomRotation: false,
        renderScale: 1,
      },
    ]);
    expect(
      resolveDecorationAsset({ assetKey: "custom.statue" }, registry),
    ).toMatchObject({ filepath: "https://cdn.example/statue.png", windAffected: true });
    expect(
      resolveDecorationAsset({ assetKey: "no.such.key" }, registry),
    ).toBeUndefined();
  });
});
