# Character models and equipment

The game uses modular 3D characters for travel, combat and previews. An appearance
selects a body, features, garments, held items and dyes. Each design has a stable
profile ID. The renderer resolves those IDs to immutable model definitions and
chooses geometry and motion for the scene.

## Appearance and fitting

`app/src/libs/characterSprites/appearance.ts` resolves the player's gender,
wardrobe, equipped items, selected variants and cosmetics into one appearance.
Items and variants store `characterProfile`, `characterColor` and
`characterMaterialColors`. Unset variant fields inherit the item's values.
Material channels inherit independently. Use `NONE` to suppress a layer.
Changing an item name or description leaves its artwork unchanged.

The renderer applies body coverage and selects the visible pieces before loading
the outfit. A garment can replace covered starter clothing. A weapon can have
different main-hand, offhand and stowed variants. Battle initiation captures the
appearance inputs and equipment lookup so actions can update worn equipment and
animation cues in memory. The internal lookup stays out of public battle state.

`app/src/libs/rendering/world3d/fittedModelReferences.ts` selects fitted variants
for supported combinations. The selection depends on the equipped layers and the
source revisions or recognized artwork in `fitted.json`. If a combination lacks a
compatible fit, the renderer can use the standard outfit. When changing a design,
check its combinations with neighboring layers on both bodies. Inspect the
silhouette, covered skin, hand grips and stowed gear during movement and attacks.

Use `/manual/character_playground` to preview a temporary look without changing a
player or an item. The playground supports animation playback, scrubbing, undo,
redo and JSON recipes. A look recipe records appearance choices. The asset editor
accepts a model definition for a particular profile.

## Rendering and delivery

Travel selects distant, medium or full geometry from the actor's projected size.
Separate thresholds for increasing and decreasing detail avoid repeated swaps
around a zoom boundary. **Character detail** in the advanced graphics settings
limits the highest tier. Check a design both close up and at the size it occupies
on the map.

Scenes share model, motion and texture resources through leases. Releasing a
scene's lease allows the cache to reclaim unused resources while other scenes
keep their references. The client checks the length and SHA-256 of raw downloads
and limits decompression before parsing manifests and GLBs. External model images
use `model-texture:<sha256>` URIs and must appear in the model's declared texture
list with matching dimensions. Use single-frame PNG or static extended WebP
(`VP8X`) up to 2,048 pixels per side. Each part and attachment must have a unique
name and belong to the active glTF scene at every level of detail.

Store game media on UploadThing and serve it through the media CDN helpers in
`app/src/utils/image.ts`. Use raw file-key URLs without resizing or optimization
for pinned data, packed atlases and numerical textures. Keep source files and
publication caches outside the repository and application static directories.

## Publishing a design

A native `CHARACTER` asset stores a `characterManifest` with `format: "model"`,
category, URL, compressed byte count and SHA-256. Its `characterConfig` is null.
The profile ID inside the definition must match the asset ID.

1. Open the character asset in the staff editor. Load or import its model
   definition and check both body styles, material controls and thumbnails.
2. Select **Prepare changes**. The server validates changed resources, derives
   surface controls, publishes the compressed definition and verifies the raw
   CDN response. Preparation can upload files. The saved design remains active.
3. Save the asset to apply the prepared reference. Confirm the result in the
   playground and on an equipped character. If the definition changes again,
   prepare it again before saving.

## Bundled catalog and release

`app/drizzle/data/characterModels/index.json` pins the compressed directory of
designs. `library.json` pins the browsing metadata. Their decoded publications
must agree on the model revision and profile IDs. The directory supplies names,
images, visibility and manifest references for seeding. Staff edits can change
the live records independently.

Before switching a bundled catalog, verify the directory, library, fitted
alternatives, motion sets and every referenced level of detail. Follow each
model's nested texture references, including textures shared between designs.
Check the length and SHA-256 of the bytes served by the raw CDN URLs. Keep the
matching media available for both the release and its recovery version.

To add missing designs, first confirm the intended `DATABASE_URL`. Run the
following command from the repository root only when a database write is intended.

```sh
make bun run scripts/sync-character-assets.ts
```

The sync accepts no arguments. It inserts missing identities, preserves existing
character records and stops if an ID belongs to another media type. Updating an
existing manifest requires an asset save or an explicit migration. A successful
sync alone cannot establish that the installed revisions match the bundle.

Coordinate a format change with the application version that reads it. Capture
the affected records and revisions before the migration. Pause conflicting
writes and drain incompatible readers during the switch. Check installed
references, visibility, item variants and cosmetic assignments before reopening
access. Exercise an existing outfit, an active battle and its replay.

A reader that only accepts sprite manifests cannot load native model references.
Rollback must pair a compatible application with compatible content. Compare
current records with the post-migration snapshot and reconcile later edits,
ownership, pending rewards, quests and saved battle references before reverting
any affected records. Preserve player progress made since the switch.

## Validation

Tests under `app/tests/libs/characterSprites/` cover appearance composition.
`app/tests/libs/rendering/` covers model loading, fitting, animation, detail
changes and resource ownership. Asset validation lives in
`app/tests/server/utils/characterModels.test.ts`. Database tests in
`app/tests/queries/` require a throwaway schema as described in `AGENTS.md`.
