"use client";

import { useEffect, useMemo, useState } from "react";
import { type UseFormReturn, useFormState, useWatch } from "react-hook-form";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCharacterModelProfile } from "@/hooks/characterModels";
import { CharacterColorSwatches } from "@/layout/CharacterColorSwatches";
import { CharacterPreview, characterAnimationLabels } from "@/layout/CharacterPreview";
import Loader from "@/layout/Loader";
import {
  previewSpriteDesign,
  resolveSpriteAppearance,
} from "@/libs/characterSprites/appearance";
import {
  characterDesignColors,
  characterMaterialLabel,
} from "@/libs/characterSprites/designs";
import { CHARACTER_CORE_PROFILES } from "@/libs/characterSprites/library";
import { characterModelDesign } from "@/libs/rendering/world3d/modelLibrary";
import type { ZodGameAssetInput, ZodGameAssetType } from "@/validators/asset";
import {
  characterBodyParts,
  characterCategories,
  characterReplacementSlots,
} from "@/validators/characterAsset";
import {
  type CharacterModelProfile,
  characterModelProfileValidator,
} from "@/validators/characterModel";
import {
  type CharacterAnimationName,
  type CharacterBody,
  characterAnimationNames,
  characterBodyStyles,
} from "@/validators/characterSprites";

/** Edit a native design in context, prepare verified CDN resources, then save through the asset form. */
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
  const reference = useWatch({ control: form.control, name: "characterManifest" });
  const { errors, dirtyFields } = useFormState({
    control: form.control,
    name: "characterManifest",
  });
  const [draft, setDraft] = useState<{
    model: CharacterModelProfile;
    preparedSha256?: string;
  } | null>(null);
  const source = useCharacterModelProfile(id, reference, !draft);
  const [body, setBody] = useState<CharacterBody>("male");
  const [hand, setHand] = useState("right");
  const [animation, setAnimation] = useState<CharacterAnimationName>("idle");
  const [definition, setDefinition] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const prepare = api.gameAsset.prepareCharacterModel.useMutation();
  const model = draft?.model ?? source.data;
  const design = model?.presentation ? characterModelDesign(model) : undefined;
  const needsPrepare =
    reference?.format !== "model" ||
    (!!draft && draft.preparedSha256 !== reference.sha256);
  const modelDefinition = useMemo(
    () => (model ? JSON.stringify(model, null, 2) : ""),
    [model],
  );
  const models = useMemo(
    () => (model ? new Map([[id, model]]) : undefined),
    [id, model],
  );
  const preview = useMemo(
    () =>
      model
        ? previewSpriteDesign(
            resolveSpriteAppearance({
              gender: body === "female" ? "Female" : "Male",
            }),
            id,
            model.metadata,
            model.metadata.defaultColor,
            model.metadata.defaultEyes,
            hand === "left",
          )
        : undefined,
    [id, model, body, hand],
  );
  useEffect(() => {
    onBusyChange(prepare.isPending);
    return () => onBusyChange(false);
  }, [prepare.isPending, onBusyChange]);
  // A refetch can replace the form values while the preview still shows this draft.
  useEffect(() => {
    if (draft && reference && needsPrepare) clearPreparedModel(form);
  }, [draft, reference, needsPrepare, form]);
  const change = (next: CharacterModelProfile) => {
    setDraft({ model: next });
    setReady(false);
    setError(null);
    clearPreparedModel(form);
  };
  const metadata = (patch: Partial<CharacterModelProfile["metadata"]>) => {
    if (model) change({ ...model, metadata: { ...model.metadata, ...patch } });
  };
  const apply = async () => {
    if (!model) return;
    setError(null);
    try {
      const result = await prepare.mutateAsync({ id, model });
      if (!result.success || !result.manifest || !result.model) {
        setError(result.message);
        return;
      }
      setDraft({ model: result.model, preparedSha256: result.manifest.sha256 });
      form.setValue("characterConfig", null, { shouldDirty: true });
      form.setValue(
        "characterManifest",
        { ...result.manifest, format: "model" },
        { shouldDirty: true, shouldValidate: true },
      );
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not prepare this model.",
      );
    }
  };
  return (
    <section
      className="@container rounded-lg border bg-background/60 p-3"
      aria-label="Character model"
    >
      <h3 className="font-semibold">Character model</h3>
      <p className="mb-3 text-muted-foreground text-xs">
        Inspect both body fits and hands in motion. Prepared changes take effect when
        you save the asset.
      </p>
      {source.error && !model && (
        <div role="alert" className="mb-3 text-sm">
          Could not load this model.{" "}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void source.refetch()}
          >
            Retry model
          </Button>
        </div>
      )}
      {source.isPending && !model && <Loader explanation="Loading character model" />}
      <fieldset disabled={disabled || prepare.isPending} className="min-w-0">
        <div className="grid items-start gap-4 @[480px]:grid-cols-[18rem_minmax(0,1fr)]">
          <aside className="min-w-0 space-y-3 rounded border p-3 @[480px]:sticky @[480px]:top-4">
            <fieldset aria-label="Preview gender" className="grid grid-cols-2 gap-1.5">
              {characterBodyStyles.map((value) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant={body === value ? "default" : "outline"}
                  aria-pressed={body === value}
                  onClick={() => setBody(value)}
                >
                  {value === "male" ? "Male" : "Female"}
                </Button>
              ))}
            </fieldset>
            {preview && (
              <CharacterPreview
                user={{}}
                label={name || "Character model"}
                appearance={preview}
                modelDrafts={models}
                animation={animation}
                allowHeadZoom
                onAnimationDuration={() => setReady(true)}
              />
            )}
            {design?.held && (
              <fieldset aria-label="Preview hand" className="grid grid-cols-2 gap-1.5">
                {["right", "left"].map((value) => (
                  <Button
                    key={value}
                    type="button"
                    size="sm"
                    variant={hand === value ? "default" : "outline"}
                    aria-pressed={hand === value}
                    onClick={() => setHand(value)}
                  >
                    {value === "right" ? "Right hand" : "Left hand"}
                  </Button>
                ))}
              </fieldset>
            )}
            <Label htmlFor={`model-motion-${id}`}>Preview animation</Label>
            <Select
              value={animation}
              onValueChange={(value) => setAnimation(value as CharacterAnimationName)}
            >
              <SelectTrigger id={`model-motion-${id}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {characterAnimationNames.map((value) => (
                  <SelectItem key={value} value={value}>
                    {characterAnimationLabels[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </aside>
          <div className="min-w-0 space-y-4">
            {model && (
              <>
                <div className="space-y-1">
                  <Label htmlFor={`model-role-${id}`}>Design role</Label>
                  <Select
                    disabled={CHARACTER_CORE_PROFILES.some((profile) => profile === id)}
                    value={model.metadata.category}
                    onValueChange={(value) =>
                      metadata({
                        category:
                          value as CharacterModelProfile["metadata"]["category"],
                        ...(value !== "equipment"
                          ? { twoHandedAnimations: undefined }
                          : {}),
                      })
                    }
                  >
                    <SelectTrigger id={`model-role-${id}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {characterCategories.map((value) => (
                        <SelectItem key={value} value={value}>
                          {title(value)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {design && (
                  <CharacterColorSwatches
                    label="Default colour"
                    value={model.metadata.defaultColor}
                    values={characterDesignColors(design)}
                    skin={["body", "head"].includes(model.metadata.category)}
                    palette={
                      ["body", "head", "hair", "beard"].includes(
                        model.metadata.category,
                      )
                        ? undefined
                        : model.metadata.materialPalette
                    }
                    onChange={(defaultColor) => metadata({ defaultColor })}
                  />
                )}
                {Object.keys(model.identity.eyes ?? {}).length > 1 && (
                  <CharacterColorSwatches
                    label="Default eye colour"
                    value={model.metadata.defaultEyes}
                    values={Object.keys(model.identity.eyes ?? {})}
                    onChange={(defaultEyes) => metadata({ defaultEyes })}
                  />
                )}
                <details className="rounded border p-3">
                  <summary className="cursor-pointer text-sm font-medium">
                    Coverage and replacement
                  </summary>
                  <div className="mt-3 space-y-3">
                    <Choices
                      label="Replaces base clothing"
                      values={characterReplacementSlots}
                      selected={model.metadata.replacementSlots}
                      onChange={(replacementSlots) => metadata({ replacementSlots })}
                    />
                    <Choices
                      label="Covers body regions"
                      values={characterBodyParts}
                      selected={model.metadata.replacesBodyParts ?? []}
                      onChange={(replacesBodyParts) => metadata({ replacesBodyParts })}
                    />
                  </div>
                </details>
                {design && (
                  <details className="rounded border p-3">
                    <summary className="cursor-pointer text-sm font-medium">
                      Dye names
                    </summary>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      {design.surfaces[body].materials.map((channel) => (
                        <div key={channel} className="space-y-1">
                          <Label htmlFor={`model-${id}-${channel}`}>
                            {title(channel)}
                          </Label>
                          <Input
                            id={`model-${id}-${channel}`}
                            maxLength={48}
                            value={
                              model.metadata.materialLabels?.[channel] ??
                              characterMaterialLabel(design, channel)
                            }
                            onChange={(event) =>
                              metadata({
                                materialLabels: {
                                  ...model.metadata.materialLabels,
                                  [channel]: event.target.value,
                                },
                              })
                            }
                          />
                        </div>
                      ))}
                    </div>
                  </details>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    disabled={!ready || !needsPrepare}
                    onClick={() => void apply()}
                  >
                    {prepare.isPending ? "Preparing model…" : "Prepare changes"}
                  </Button>
                  <span role="status" className="text-muted-foreground text-xs">
                    {needsPrepare
                      ? "Prepare the model before saving the asset."
                      : dirtyFields.characterManifest
                        ? "Model prepared · save the asset to apply it."
                        : "No unsaved model changes."}
                  </span>
                </div>
              </>
            )}
            {!source.isPending && !model && (
              <p className="text-sm">
                Import a model definition with both body fits and published media to
                start this design.
              </p>
            )}
            {(error || errors.characterManifest?.message) && (
              <p role="alert" className="text-destructive text-sm">
                {error ?? errors.characterManifest?.message}
              </p>
            )}
          </div>
        </div>
        <details className="mt-4 border-t pt-3">
          <summary className="cursor-pointer text-sm font-medium">
            Model definition
          </summary>
          <p className="my-2 text-muted-foreground text-xs">
            Import geometry references, palettes, identity colours and thumbnail cells.
            Load the definition to preview it before preparing changes.
          </p>
          <Textarea
            aria-label="Native model definition"
            className="min-h-48 font-mono text-xs"
            maxLength={512 * 1024}
            value={definition ?? modelDefinition}
            onChange={(event) => setDefinition(event.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            className="mt-2"
            disabled={!definition?.trim()}
            onClick={() => {
              try {
                const parsed = characterModelProfileValidator.parse({
                  ...JSON.parse(definition ?? ""),
                  profile: id,
                });
                if (!parsed.presentation)
                  throw new Error(
                    "Include thumbnail cells and surface metadata for both body fits.",
                  );
                change(parsed);
                setDefinition(null);
              } catch (cause) {
                setError(
                  cause instanceof Error
                    ? cause.message
                    : "The model definition is invalid.",
                );
              }
            }}
          >
            Load definition
          </Button>
        </details>
      </fieldset>
    </section>
  );
}

/** Coverage uses physical slots and region identifiers shared with gameplay. */
function Choices<T extends string>({
  label,
  values,
  selected,
  onChange,
}: {
  label: string;
  values: readonly T[];
  selected: T[];
  onChange: (values: T[]) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        {values.map((value) => (
          <Label key={value} className="flex items-center gap-2 text-xs">
            <Checkbox
              checked={selected.includes(value)}
              onCheckedChange={(checked) =>
                onChange(
                  checked === true
                    ? [...selected, value]
                    : selected.filter((item) => item !== value),
                )
              }
            />
            {title(value)}
          </Label>
        ))}
      </div>
    </fieldset>
  );
}
const title = (value: string) =>
  value.replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

function clearPreparedModel(
  form: UseFormReturn<ZodGameAssetInput, unknown, ZodGameAssetType>,
) {
  form.setValue("characterConfig", null, { shouldDirty: true });
  form.setValue("characterManifest", null, {
    shouldDirty: true,
    shouldValidate: true,
  });
}
