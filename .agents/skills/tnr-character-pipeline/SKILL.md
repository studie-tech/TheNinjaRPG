---
name: tnr-character-pipeline
description: Create, fit, animate, or optimize TheNinjaRPG’s 3D characters, including creator previews, NPCs, hair, equipment, dyes, and dialogue close-ups.
---

# 3D characters

## Find the rendered model

`gameAsset.getCharacterLibrary` supplies saved model references. To inspect the checkout’s baseline from `app/`, substitute the profile ID below. A missing entry says only that the baseline lacks that ID.

```sh
bun -e 'import { readCharacterModelIndex } from "@/libs/rendering/world3d/modelProfile"; const { profiles } = await readCharacterModelIndex(); console.log(profiles["archer-quiver"] ?? "Absent from baseline")'
```

## Trace the look

In `app/src/libs/rendering/world3d/`, `characterRig.ts` identifies fitted bodies. `fittedModelReferences.ts` resolves the whole outfit. Changing one layer can switch the rig or hair variant.

- **Shape and fit** — `fittedLook.ts`, `fittedFace.ts`, `fittedHair.ts`, `fittedClothing.ts`
- **Colour and light** — `fittedDyes.ts`, `fittedPaint.ts`, `characterShading.ts`
- **Motion and grips** — `fittedCombatMotion.ts`, `fittedAttachment.ts`
- **Detail by screen size** — `characterDetail.ts`, `characterSilhouette.ts`

## Judge the result

Compare the same pose and lighting in gameplay and dialogue. Three-quarter views reveal profile and helmet fit. Motion exposes clipping and grip drift. For recurring defects, look for a shared cause across outfits.

When tuning detail, compare frame times, loading, and visible transitions along the same camera path.
