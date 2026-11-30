import { expect, it } from "bun:test";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import {
  buildCharacterCatalog,
  spriteLayerSheets,
} from "@/libs/characterSprites/catalog";
import { CHARACTER_CORE_PROFILES } from "@/libs/characterSprites/library";
import { packCharacterCatalog } from "@/libs/characterSprites/transport";
import { prepareCharacterCatalog } from "@/standalone/shurikenSiege/build";
import { characterAssets } from "../../setup/characterSprites";

it("snapshots decoded scene definitions and all referenced atlas media for offline hero rendering", () => {
  const source = buildCharacterCatalog(
    characterAssets.filter((asset) =>
      (CHARACTER_CORE_PROFILES as readonly string[]).includes(asset.id),
    ),
  );
  const wire = packCharacterCatalog(source);
  const snapshot = prepareCharacterCatalog(wire);
  expect(snapshot.characterCatalog).toEqual(source);
  expect(new Set(snapshot.media)).toEqual(new Set(wire.images));
  const appearance = resolveSpriteAppearance({ gender: "Male" });
  const visit = (sheet: ReturnType<typeof spriteLayerSheets>[number]) => {
    expect(snapshot.media).toContain(sheet.image);
    if (sheet.depth) expect(snapshot.media).toContain(sheet.depth);
    if (sheet.travel) visit(sheet.travel);
    if (sheet.offhand) visit(sheet.offhand);
  };
  for (const layer of appearance.layers)
    for (const sheet of spriteLayerSheets(snapshot.characterCatalog, appearance, layer))
      visit(sheet);
  for (const palette of snapshot.characterCatalog.palettes ?? [])
    for (const image of Object.values(palette.images))
      expect(snapshot.media).toContain(image);
  expect(
    snapshot.media.every(
      (url) => typeof url === "string" && url.startsWith("https://"),
    ),
  ).toBe(true);
});
