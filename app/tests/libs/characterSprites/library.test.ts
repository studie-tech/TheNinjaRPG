import { expect, it, vi } from "bun:test";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import {
  buildCharacterCatalog,
  spriteLayerSheets,
} from "@/libs/characterSprites/catalog";
import { createCharacterSceneLibrary } from "@/libs/characterSprites/library";
import { characterAssets } from "../../setup/characterSprites";
import { deferred } from "../../setup/deferred";

it("keeps saved unpublished natural traits renderable without changing published definitions or masking missing equipment", async () => {
  const initial = buildCharacterCatalog(
    characterAssets.filter((asset) =>
      [
        "body",
        "head-hard",
        "head-soft",
        "hair-short",
        "shirt",
        "pants",
        "sandals",
      ].includes(asset.id),
    ),
  );
  const before = structuredClone(initial);
  const fetch = vi.fn(async () => buildCharacterCatalog([]));
  const scene = createCharacterSceneLibrary(initial, fetch);
  const appearance = resolveSpriteAppearance({
    attributes: ["High Curls", "Pointed Beard", "Scar", "Tattoo"],
  });
  await scene.ensureProfiles!(appearance.layers.map((layer) => layer.profile));
  for (const layer of appearance.layers) {
    const sheets = spriteLayerSheets(scene, appearance, layer, "travel");
    if (["beard", "scar", "tattoo"].includes(layer.slot!)) expect(sheets).toEqual([]);
    else expect(sheets.length).toBeGreaterThan(0);
  }
  expect(
    spriteLayerSheets(
      scene,
      appearance,
      appearance.layers.find((layer) => layer.slot === "hair")!,
    ),
  ).toEqual(
    spriteLayerSheets(scene, appearance, { profile: "hair-short", color: "black" }),
  );
  expect(initial).toEqual(before);
  await scene.ensureProfiles!(appearance.layers.map((layer) => layer.profile));
  expect(fetch).toHaveBeenCalledTimes(1);
  await expect(scene.ensureProfiles!(["missing-custom-equipment"])).rejects.toThrow(
    "missing-custom-equipment",
  );
});

it("hydrates selected designs once while preserving live actor layout indices and cached snapshots", async () => {
  const initial = buildCharacterCatalog(
    characterAssets.filter((asset) => asset.id === "body"),
  );
  const before = structuredClone(initial);
  const response = deferred<ReturnType<typeof buildCharacterCatalog>>();
  const fetch = vi.fn(() => response.promise);
  const scene = createCharacterSceneLibrary(initial, fetch);
  const loading = scene.ensureProfiles!(["katana"]);
  const duplicate = scene.ensureProfiles!(["body", "katana", "katana"]);
  const neighbour = scene.ensureProfiles!(["hair-long"]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(["katana", "hair-long"]);
  response.resolve(
    buildCharacterCatalog(
      characterAssets.filter((asset) => ["katana", "hair-long"].includes(asset.id)),
    ),
  );
  await Promise.all([loading, duplicate, neighbour]);
  expect(scene.designs.katana).toBeDefined();
  expect(scene.layouts.slice(0, before.layouts.length)).toEqual(before.layouts);
  for (const key of Object.keys(before.entries))
    expect(scene.entries[key]).toEqual(before.entries[key]);
  expect(initial).toEqual(before);
  await scene.ensureProfiles!(["katana"]);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("bounds definition requests and retries missing or failed artwork", async () => {
  const fetch = vi.fn(async (profiles: string[]) =>
    buildCharacterCatalog(
      characterAssets.filter((asset) => profiles.includes(asset.id)),
    ),
  );
  const scene = createCharacterSceneLibrary(buildCharacterCatalog([]), fetch);
  const selected = characterAssets.slice(0, 35).map((asset) => asset.id);
  await scene.ensureProfiles!(selected);
  expect(fetch.mock.calls.map(([profiles]) => profiles.length)).toEqual([16, 16, 3]);
  await expect(scene.ensureProfiles!(["missing-design"])).rejects.toThrow(
    "missing-design",
  );
  await expect(scene.ensureProfiles!(["missing-design"])).rejects.toThrow(
    "missing-design",
  );
  expect(fetch).toHaveBeenCalledTimes(5);
  const next = characterAssets[40]!.id;
  fetch.mockRejectedValueOnce(new Error("Catalog temporarily unavailable"));
  await expect(scene.ensureProfiles!([next])).rejects.toThrow(
    "Catalog temporarily unavailable",
  );
  await scene.ensureProfiles!([next]);
  expect(scene.designs[next]).toBeDefined();
  expect(fetch).toHaveBeenCalledTimes(7);
});
