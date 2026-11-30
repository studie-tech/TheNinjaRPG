# Character sprites

Characters use modular four-tone artwork in the shared PixiJS scene lifecycle. The
bundled library contains 813 designs for both genders, fourteen animation states
and six hex facings, with left/right directions mirrored. Clothing, hair, weapons
and accessories are independent layers with authored depth and body coverage.

## Appearance and content

`app/src/libs/characterSprites/appearance.ts` resolves gender, natural features,
starter clothing, cosmetics, worn equipment and selected item variants into one
appearance recipe. Body shape follows gender. Creation and profile settings expose
hair, eye and skin colours, named hairstyles and face shapes, facial hair, physical
marks, and separate top, trousers and footwear colours. Wearables belong to
inventory equipment and cosmetics rather than permanent traits.

Items and variants store `characterProfile`, `characterColor` and
`characterMaterialColors`. Unset variant fields inherit their item values; each
material channel inherits independently. Item names, descriptions and IDs never
select artwork. A design's `twoHandedAnimations` identifies poses that use its
primary grip and temporarily stow other held equipment; carried hand choices return
when the pose ends. Hand-worn `accessory` designs retain their left-hand artwork
without occupying weapon choices or disappearing during two-handed poses.
Equipment replaces covered base garments, and removing or breaking it restores
those garments. Enclosed headwear hides covered hair and beards;
circlets retain them. The staff editors show animation coverage and available dyes
for each design. `NONE` explicitly hides an equipment layer.

The staff Character playground at `/manual/character_playground` previews temporary
looks without changing players or items. Appearance, Clothing and Equipment tabs
provide searchable visual choices, explicit weapon hands and independent material
dyes. Undo/redo and validated JSON recipes preserve the draft; advanced composition
and frame inspection are secondary controls.

Sector snapshots include resolved public appearances. Battle initiation captures
appearance inputs and the equipment-instance lookup in battle state. Action
processing updates worn equipment and animation cues in memory, without sprite
queries during an action. Public battle state omits the internal equipment lookup.
Gender and wardrobe mutations return confirmed profile patches through the shared
cache machinery; guarded writes retain combat and account restrictions.

## Rendering and delivery

Maps select 32px, 64px or 128px movement artwork from projected character size,
zoom and pixel density. Hysteresis and retained figures keep the current artwork
visible while another tier loads. Combat uses 128px artwork. Creation, equipment
and staff previews use 256px artwork for the selected animation. Shuriken Siege and
Chakra Storm and Silent Blade use the same appearance resolver, renderer and resource leases.

Four-tone containers preserve exact camera depth and body-region IDs. Intrinsic
material colours and independent dye zones share artwork instead of multiplying
colour combinations. Coverage and depth are resolved before the final silhouette
outline, so hidden garment boundaries do not acquire outlines. Generic packed
PNG/WebP artwork can declare its own frame layout; there is no external character
generator recipe or fixed sprite-sheet convention.

Layer clips share an actor-wide phase. Idle cycles vary independently across
characters while walking and attacks retain authored timing. Idle map figures turn
one neighbouring hex facing at a time after independent 3–7 second pauses. Movement
owns the heading; reduced-motion and still scenes suppress ambient turns and retain
planted feet. Characters use the scene frame loop rather than individual timers.

Visible actors acquire shared source decoding and bounded composite/texture leases.
Scope disposal prevents late installation and releases resources without destroying
another actor's textures. Texture-free fallback bodies remain clickable during
loading or failed artwork requests. Hidden scenes suspend their frame loop and
viewport culling limits artwork acquisition.

Gameplay hydrates seven common designs and requests other selected designs in
batches of sixteen. Staff definition requests use batches of thirty-two. Published
designs return small immutable manifest references from the database.
The browser downloads selected gzip manifests directly from Bunny, checks their
compressed length and SHA-256, and bounds decompression before parsing. Shared
requests and decoded snapshots prevent duplicate work across scenes. Edited inline
definitions use revision-checked packed Runtime Cache entries. Camera changes,
animation playback and dye changes do not query the database. The complete library
is not an initial player download.

## Publishing and validation

The committed `app/drizzle/data/characterSprites/index.json` contains design names,
posters, visibility and immutable manifest references. Pose tables live in compressed
UploadThing files served through the Bunny hosts in `app/src/utils/image.ts`.
References pin each file's URL, compressed byte count, digest and category. Raw file-key
delivery must be byte-identical before an index is published. Packed atlases and
numerical textures bypass image optimizers. Keep render sources and publication caches
outside the repository and application-local static directories.

`GameAsset.characterManifest` points at a published design; its `characterConfig` is
null. Staff editing expands only selected designs into editable variants. Saving a
custom configuration clears the manifest pointer, so edits take effect through the
same scene APIs. Character credits and source-credit fields are not stored or displayed.

Apply the journaled schema migration before deploying callers of the character
fields and asset type. It preserves saved item and variant references, moves wearable
traits into the wardrobe and removes character credit fields. Publishing definitions
to a remote database remains an explicit operation. From the repository root:

```sh
make bun run scripts/publish-character-catalog.ts /external/catalog.json app/drizzle/data/characterSprites/index.json
make bun run scripts/sync-character-assets.ts
make bun run scripts/sync-character-assets.ts --compact
```

The publisher validates and compresses one design at a time, uploads through
UploadThing and verifies raw Bunny bytes before writing the index. Its local resume
files live under `~/.cache/tnr/character-manifests/`. The normal sync and local server
preparation insert only missing identities/references, without downloading definitions
or replacing edits. The explicit `--compact` pass compares existing configurations
against published artwork in a guarded update; custom or concurrently edited designs
remain inline.

The asset editor imports validated design JSON and packed sheets with a declared
frame layout. Changed image/layout pairs are decoded and checked before saving;
depth, palette channels and frame bounds remain part of the contract.

Tests under `app/tests/libs/characterSprites/` cover appearance, manifest integrity,
compression, frame bounds, media fingerprints, dye/depth composition and delivery.
Rendering tests cover density transitions, idle turns, movement, repeated attacks,
cancellation and resource ownership. Real-SQL tests use explicitly configured
throwaway schemas as described in `AGENTS.md`.
