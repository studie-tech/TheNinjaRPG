"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { type UseFormReturn, useFormState, useWatch } from "react-hook-form";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import { Textarea } from "@/components/ui/textarea";
import { useCharacterSheetDesigns } from "@/hooks/characterSprites";
import { CharacterAnimationCoverage } from "@/layout/CharacterAnimationCoverage";
import { CharacterPreview, characterAnimationLabels } from "@/layout/CharacterPreview";
import {
  previewSpriteDesign,
  resolveSpriteAppearance,
} from "@/libs/characterSprites/appearance";
import { characterAtlasResources } from "@/libs/characterSprites/atlases";
import { buildCharacterCatalog } from "@/libs/characterSprites/catalog";
import { chunkArray } from "@/utils/array";
import { downloadBlob } from "@/utils/dom";
import { textureImageUrl } from "@/utils/image";
import { UploadButton } from "@/utils/uploadthing";
import type { ZodGameAssetInput, ZodGameAssetType } from "@/validators/asset";
import {
  CHARACTER_CONFIG_MAX_BYTES,
  type CharacterConfig,
  characterCategories,
  characterConfigValidator,
  characterLayoutValidator,
  characterReplacementSlots,
} from "@/validators/characterAsset";
import type {
  CharacterAnimationName,
  CharacterBody,
} from "@/validators/characterSprites";
import {
  characterColors,
  characterMaterials,
  characterPreviewAnimationNames,
} from "@/validators/characterSprites";

/** Edit one design's variants and layers while previewing unsaved artwork with the game renderer. */
export function CharacterAssetEditor({
  id,
  name,
  form,
  disabled,
  onBusyChange,
}: {
  id: string;
  name: string;
  form: UseFormReturn<ZodGameAssetInput, unknown, ZodGameAssetType>;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const value = useWatch({ control: form.control, name: "characterConfig" });
  const config = value ?? emptyConfig;
  const { errors } = useFormState({
    control: form.control,
    name: "characterConfig",
  });
  const configErrors = errors.characterConfig;
  const {
    data: designs,
    error: catalogError,
    refetch: retryCatalog,
  } = useCharacterSheetDesigns();
  const [body, setBody] = useState<CharacterBody>("male");
  const [color, setColor] = useState(config.defaultColor);
  const [eyes, setEyes] = useState(config.defaultEyes);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [animation, setAnimation] = useState<CharacterAnimationName>("walk");
  const [playing, setPlaying] = useState(true);
  const [solo, setSolo] = useState(false);
  const [layoutText, setLayoutText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  // Preparation must update the variant/layer selected when the upload began.
  const activeUpload = useRef<{
    config: CharacterConfig;
    key: string;
    index: number;
    layout: string;
    z: number;
  } | null>(null);
  const { mutateAsync: prepareSheet } =
    api.gameAsset.prepareCharacterSheet.useMutation();
  const key = `${body}/${color}/${eyes}`;
  const sheets = config.variants[key] ?? [];
  const sheet = sheets[sheetIndex];
  const layoutSignature = JSON.stringify(sheet?.layout ?? null);
  useEffect(() => {
    setLayoutText(sheet ? JSON.stringify(sheet.layout, null, 2) : "");
  }, [layoutSignature, key, sheetIndex, sheet?.image]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const change = (next: CharacterConfig) =>
    form.setValue("characterConfig", next, { shouldDirty: true, shouldValidate: true });
  const working = (next: boolean) => {
    setBusy(next);
    onBusyChange(next);
  };
  const fail = (cause: unknown) =>
    setError(cause instanceof Error ? cause.message : "Could not process this file.");
  /** Prepare the captured draft layer and ignore results after its editor unmounts. */
  const finishUpload = async (url: string) => {
    const operation = activeUpload.current;
    if (!operation || !mounted.current) return;
    try {
      const layout = characterLayoutValidator.parse(JSON.parse(operation.layout));
      const result = await prepareSheet({
        image: url,
        layout,
        z: operation.z,
      });
      if (!mounted.current) return;
      if (!result.success || !result.sheet) throw new Error(result.message);
      const variants = { ...operation.config.variants },
        next = [...(variants[operation.key] ?? [])];
      next[operation.index] = {
        ...result.sheet,
        part: next[operation.index]?.part,
        material: next[operation.index]?.material,
        component: next[operation.index]?.component,
      };
      variants[operation.key] = next;
      change({ ...operation.config, variants });
    } catch (cause) {
      if (mounted.current) fail(cause);
    } finally {
      if (mounted.current) working(false);
      activeUpload.current = null;
    }
  };
  // Drafts may have only one body while the artist works; persistence requires both.
  const catalog = useMemo(
    () =>
      buildCharacterCatalog([
        ...(designs ?? []).filter((asset) => asset.id !== id),
        { id, characterConfig: config },
      ]),
    [designs, id, config],
  );
  const preview = resolveSpriteAppearance({
    gender: body === "female" ? "Female" : "Male",
  });
  const appearance = previewSpriteDesign(preview, id, config, color, eyes, solo);

  return (
    <section
      className="border-border bg-background/70 @container space-y-5 rounded-xl border p-4 sm:p-5"
      aria-labelledby="character-design-heading"
    >
      <div>
        <h3 id="character-design-heading" className="text-lg font-semibold">
          Character design
        </h3>
        <p className="text-muted-foreground text-sm">
          Manage body and colour variants together. Both body styles need the default
          variant before saving. Saved changes appear on the next scene load.
        </p>
      </div>
      <fieldset disabled={disabled || busy} className="space-y-4">
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Design settings
          </summary>
          <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
            <CharacterSelect
              label="Design category"
              value={config.category}
              values={characterCategories}
              onChange={(category) =>
                change({ ...config, category: category as CharacterConfig["category"] })
              }
            />
            <fieldset className="col-span-full space-y-2">
              <legend className="font-medium text-sm">
                Hide or replace base layers
              </legend>
              <p className="text-muted-foreground text-xs">
                Choose every garment or trait this design covers. These choices apply to
                both builds.
              </p>
              <div className="flex flex-wrap gap-3">
                {characterReplacementSlots.map((slot) => (
                  <Label key={slot} className="flex items-center gap-2">
                    <Checkbox
                      checked={config.replacementSlots.includes(slot)}
                      onCheckedChange={(checked) =>
                        change({
                          ...config,
                          replacementSlots: checked
                            ? [...config.replacementSlots, slot]
                            : config.replacementSlots.filter((value) => value !== slot),
                        })
                      }
                    />
                    {slot}
                  </Label>
                ))}
              </div>
            </fieldset>
            <CharacterSelect
              label="Default colour"
              allowCustom
              value={config.defaultColor}
              values={[
                ...new Set([
                  ...characterColors,
                  "light",
                  "olive",
                  "ivory",
                  config.defaultColor,
                  ...Object.keys(config.variants).map(
                    (variant) => variant.split("/")[1]!,
                  ),
                ]),
              ]}
              onChange={(defaultColor) => change({ ...config, defaultColor })}
            />
            <CharacterSelect
              label="Default eyes"
              allowCustom
              value={config.defaultEyes}
              values={[
                "blue",
                "black",
                "brown",
                "gray",
                "green",
                "red",
                "yellow",
                "white",
                config.defaultEyes,
                ...new Set(
                  Object.keys(config.variants).map((variant) => variant.split("/")[2]!),
                ),
              ]}
              onChange={(defaultEyes) => change({ ...config, defaultEyes })}
            />
          </div>
        </details>
        <div className="border-border grid grid-cols-1 gap-3 rounded-lg border p-3 @[320px]:grid-cols-3">
          <CharacterSelect
            label="Gender"
            value={body}
            values={[
              { id: "male", name: "Male" },
              { id: "female", name: "Female" },
            ]}
            onChange={(next) => {
              setBody(next as CharacterBody);
              setSheetIndex(0);
            }}
          />
          <CharacterSelect
            label="Variant colour"
            allowCustom
            value={color}
            values={[
              ...new Set([
                ...characterColors,
                "light",
                "olive",
                "ivory",
                ...Object.keys(config.variants).map(
                  (variant) => variant.split("/")[1]!,
                ),
              ]),
            ]}
            onChange={(next) => {
              setColor(next);
              setSheetIndex(0);
            }}
          />
          <CharacterSelect
            label="Variant eyes"
            allowCustom
            value={eyes}
            values={[
              "blue",
              "black",
              "brown",
              "gray",
              "green",
              "red",
              "yellow",
              "white",
              ...new Set(
                Object.keys(config.variants).map((variant) => variant.split("/")[2]!),
              ),
            ]}
            onChange={(next) => {
              setEyes(next);
              setSheetIndex(0);
            }}
          />
          <div className="col-span-full text-sm">
            {sheets.length
              ? `${sheets.length} sheet layers in this variant`
              : "This variant has no artwork yet."}
          </div>
        </div>
        <div className="grid items-start gap-5 @[600px]:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="space-y-3 @[600px]:col-start-2 @[600px]:row-start-1">
            {sheets.length > 0 && (solo || designs) ? (
              <CharacterPreview
                user={{}}
                renderer="atlas"
                catalog={catalog}
                appearance={appearance}
                animation={playing ? animation : "stand"}
                label={solo ? "Sheet layers" : "Outfit preview"}
              />
            ) : (
              <p className="text-muted-foreground rounded-lg border p-6 text-center text-sm">
                Upload artwork for this variant to preview it.
              </p>
            )}
            <CharacterSelect
              label="Preview animation"
              value={animation}
              values={characterPreviewAnimationNames.map((value) => ({
                id: value,
                name: characterAnimationLabels[value],
              }))}
              onChange={(next) => setAnimation(next as CharacterAnimationName)}
            />
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => setPlaying(!playing)}
            >
              {playing ? "Pause preview" : "Play preview"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => setSolo(!solo)}
            >
              {solo ? "Show on character" : "Show design alone"}
            </Button>
            <CharacterAnimationCoverage
              config={config}
              body={body}
              color={color}
              eyes={eyes}
            />
            <div className="space-y-1 text-sm" role="status">
              {(["male", "female"] as const).map((style) => (
                <p key={style}>
                  {style === "male" ? "Male" : "Female"}:{" "}
                  {config.variants[
                    `${style}/${config.defaultColor}/${config.defaultEyes}`
                  ]
                    ? "default variant provided"
                    : "default variant required"}
                </p>
              ))}
            </div>
          </div>
          <div className="min-w-0 space-y-4 @[600px]:col-start-1 @[600px]:row-start-1">
            <CharacterSelect
              label="Sheet layer"
              value={String(sheetIndex)}
              values={[
                ...sheets.map((part, index) => ({
                  id: String(index),
                  name: `Layer ${index + 1} (draw order ${part.z})`,
                })),
                { id: String(sheets.length), name: "Add a layer" },
              ]}
              onChange={(next) => setSheetIndex(Number(next))}
            />
            {sheet && (
              <div className="flex flex-wrap items-end gap-3">
                <Label className="grid gap-2">
                  Draw order
                  <NumberInput
                    value={sheet.z}
                    min={-1000}
                    max={1000}
                    onValueChange={(z) => {
                      const next = [...sheets];
                      next[sheetIndex] = {
                        ...sheet,
                        z,
                        ...(sheet.travel ? { travel: { ...sheet.travel, z } } : {}),
                      };
                      change({
                        ...config,
                        variants: { ...config.variants, [key]: next },
                      });
                    }}
                  />
                </Label>
                <Label className="grid gap-2">
                  Layer name
                  <Input
                    value={sheet.part ?? ""}
                    placeholder={`layer-${sheetIndex + 1}`}
                    onChange={(event) => {
                      const next = [...sheets];
                      next[sheetIndex] = {
                        ...sheet,
                        part: event.target.value || undefined,
                      };
                      change({
                        ...config,
                        variants: { ...config.variants, [key]: next },
                      });
                    }}
                  />
                  <span className="text-muted-foreground text-xs">
                    Use the same name for this layer in every colour.
                  </span>
                </Label>
                <CharacterSelect
                  label="Material"
                  value={sheet.material ?? "none"}
                  values={[
                    { id: "none", name: "Fixed artwork" },
                    ...characterMaterials,
                  ]}
                  onChange={(material) => {
                    const next = [...sheets];
                    next[sheetIndex] = {
                      ...sheet,
                      part: sheet.part ?? `layer-${sheetIndex + 1}`,
                      material:
                        material === "none"
                          ? undefined
                          : (material as (typeof characterMaterials)[number]),
                    };
                    change({
                      ...config,
                      variants: { ...config.variants, [key]: next },
                    });
                  }}
                />
                <Label className="grid gap-2">
                  Pose group
                  <Input
                    value={sheet.component ?? ""}
                    placeholder="Shared poses"
                    onChange={(event) => {
                      const next = [...sheets];
                      next[sheetIndex] = {
                        ...sheet,
                        component: event.target.value || undefined,
                      };
                      change({
                        ...config,
                        variants: { ...config.variants, [key]: next },
                      });
                    }}
                  />
                  <span className="text-muted-foreground text-xs">
                    Keep split sheets of one garment together. Give separate garments
                    different groups.
                  </span>
                </Label>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const next = sheets.filter((_, index) => index !== sheetIndex),
                      variants = { ...config.variants };
                    if (next.length) variants[key] = next;
                    else delete variants[key];
                    change({ ...config, variants });
                    setSheetIndex(0);
                  }}
                >
                  Remove layer
                </Button>
              </div>
            )}
            <Label className="grid gap-2">
              Frame layout (JSON)
              <Textarea
                value={layoutText}
                onChange={(event) => setLayoutText(event.target.value)}
                rows={8}
                className="font-mono text-xs"
              />
              <span className="text-muted-foreground text-xs">
                Use the layout from the exported design. Replacing a sheet regenerates
                its travel atlas.
              </span>
            </Label>
            {sheet?.fourTone && (
              <p className="text-muted-foreground text-xs">
                Import the complete design settings to change this layer's poses while
                preserving its shared colours and depth.
              </p>
            )}
            {sheet && !sheet.fourTone && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setError(null);
                  activeUpload.current = {
                    config,
                    key,
                    index: sheetIndex,
                    layout: layoutText,
                    z: sheet.z,
                  };
                  working(true);
                  void finishUpload(sheet.image);
                }}
              >
                Apply frame layout
              </Button>
            )}
            <UploadButton
              endpoint="characterSheetUploader"
              disabled={disabled || busy}
              onUploadBegin={() => {
                setError(null);
                activeUpload.current = {
                  config,
                  key,
                  index: sheetIndex,
                  layout: layoutText,
                  z: sheet?.z ?? 140,
                };
                working(true);
              }}
              onClientUploadComplete={(files) => {
                const url = files[0]?.serverData?.fileUrl;
                if (url) void finishUpload(url);
                else {
                  setError("The upload did not return a file. Try again.");
                  working(false);
                }
              }}
              onUploadError={(cause) => {
                fail(cause);
                activeUpload.current = null;
                working(false);
              }}
            />
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={async () => {
                  setError(null);
                  working(true);
                  try {
                    await downloadCharacterDesign(name, config);
                  } catch (cause) {
                    fail(cause);
                  } finally {
                    if (mounted.current) working(false);
                  }
                }}
              >
                Download design and sheets
              </Button>
              <Label className="focus-within:ring-ring cursor-pointer rounded-md border px-3 py-2 text-sm focus-within:ring-1">
                Import design settings
                <input
                  className="sr-only"
                  type="file"
                  accept="application/json,.json"
                  disabled={disabled || busy}
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    try {
                      if (file.size > CHARACTER_CONFIG_MAX_BYTES)
                        throw new Error("Design settings must be at most 2 MB.");
                      const parsed = characterConfigValidator.parse(
                        JSON.parse(await file.text()),
                      );
                      change(parsed);
                      setColor(parsed.defaultColor);
                      setEyes(parsed.defaultEyes);
                      setSheetIndex(0);
                      setError(null);
                    } catch (cause) {
                      fail(cause);
                    }
                    event.target.value = "";
                  }}
                />
              </Label>
            </div>
          </div>
        </div>
      </fieldset>
      {busy && (
        <p role="status" className="text-sm">
          Preparing artwork…
        </p>
      )}
      {catalogError && (
        <p role="alert" className="text-destructive text-sm">
          Could not load the outfit preview.{" "}
          <Button type="button" variant="outline" onClick={() => void retryCatalog()}>
            Try again
          </Button>
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive break-words text-sm">
          {error}
        </p>
      )}
      {configErrors && (
        <p role="alert" className="text-destructive text-sm">
          Provide valid settings and default variants for both body styles before
          saving.
        </p>
      )}
    </section>
  );
}

/** Keep design and variant choices labelled and compact within the editor's available width. */
function CharacterSelect({
  label,
  value,
  values,
  onChange,
  allowCustom = false,
}: {
  label: string;
  value: string;
  values: readonly (string | { id: string; name: string })[];
  onChange: (value: string) => void;
  allowCustom?: boolean;
}) {
  const id = useId();
  const options = [
    ...new Map(
      values.map((entry) => {
        const option = typeof entry === "string" ? { id: entry, name: entry } : entry;
        return [option.id, option];
      }),
    ).values(),
  ];
  return (
    <Label className="grid min-w-0 gap-2">
      {label}
      {allowCustom ? (
        <>
          <Input
            list={id}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
          <datalist id={id}>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </datalist>
        </>
      ) : (
        <select
          className="border-input bg-background h-10 w-full rounded-md border px-3 text-sm"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          {options.map((option) => {
            return (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            );
          })}
        </select>
      )}
    </Label>
  );
}

/** Export immutable image bytes alongside round-trippable settings and a file-to-URL index. */
async function downloadCharacterDesign(name: string, config: CharacterConfig) {
  // Archive support is needed only on export, so it stays out of the initial editor bundle.
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip(),
    urls = [
      ...new Set(characterAtlasResources(config).map((resource) => resource.image)),
    ];
  const files: Record<string, string> = {};
  for (const batch of chunkArray(urls, 5))
    await Promise.all(
      batch.map(async (url) => {
        const response = await fetch(textureImageUrl(url, 0));
        if (!response.ok) throw new Error("Could not download a sheet. Try again.");
        const numerical = characterAtlasResources(config).some(
          (resource) => resource.image === url && resource.fourTone,
        );
        const file = `sheets/${urls.indexOf(url)}.${numerical ? "bin" : response.headers.get("content-type")?.includes("webp") ? "webp" : "png"}`;
        zip.file(file, await response.arrayBuffer());
        files[file] = url;
      }),
    );
  zip.file("design.json", JSON.stringify(config));
  zip.file("files.json", JSON.stringify(files, null, 2));
  downloadBlob(
    await zip.generateAsync({ type: "blob" }),
    `${name.replace(/[^a-zA-Z0-9_-]/g, "-") || "character-design"}.zip`,
  );
}

const emptyConfig: CharacterConfig = {
  version: 2,
  category: "equipment",
  replacementSlots: [],
  defaultColor: "gray",
  defaultEyes: "blue",
  variants: {},
};
