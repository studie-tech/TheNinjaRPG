import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { api, type RouterInputs } from "@/app/_trpc/client";
import { GameAssetTypes } from "@/drizzle/constants";
import type { GameAsset } from "@/drizzle/schema";
import { useCharacterCatalogInvalidation } from "@/hooks/characterSprites";
import { useContentSubmit } from "@/hooks/contentSubmit";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import type { FormEntry } from "@/layout/EditContent";
import { assetTypeLabels } from "@/libs/assetLibrary";
import type { ZodGameAssetInput, ZodGameAssetType } from "@/validators/asset";
import { gameAssetValidator } from "@/validators/asset";

/** Fetch one metadata page when the picker is ready to show assets. */
export const useGameAssetPage = (
  input: RouterInputs["gameAsset"]["getAll"],
  enabled = true,
) =>
  api.gameAsset.getAll.useQuery(input, {
    enabled,
    trpc: { context: { skipBatch: true } },
  });

/** Follow the server cursor as the library loads more assets. */
export const useGameAssetPages = (
  input: Omit<RouterInputs["gameAsset"]["getAll"], "cursor">,
) =>
  api.gameAsset.getAll.useInfiniteQuery(input, {
    getNextPageParam: (page) => page.nextCursor,
    trpc: { context: { skipBatch: true } },
  });

/**
 * Share media and metadata form state, retain failed edits, and refresh consumers on save.
 * @param asset Persisted baseline for form defaults and change detection.
 * @param refetch Reload the saved asset after a successful mutation.
 */
export const useAssetEditForm = (asset: GameAsset, refetch: () => Promise<unknown>) => {
  const saveFeedback = useMutationFeedback();
  // Retain failure feedback until resubmission; editing a draft must not erase a new error.
  const [saveError, setSaveError] = useState<string | null>(null);
  const utils = api.useUtils();
  const invalidateCharacterCatalog = useCharacterCatalogInvalidation();

  // Form handling
  const form = useForm<ZodGameAssetInput, unknown, ZodGameAssetType>({
    mode: "all",
    criteriaMode: "all",
    values: asset as ZodGameAssetInput,
    defaultValues: asset as ZodGameAssetInput,
    resolver: zodResolver(gameAssetValidator),
  });
  const submitContent = useContentSubmit(() => {
    saveFeedback.report({ success: true, message: "No unsaved changes" });
    form.reset(form.getValues());
  });

  // Mutation for updating asset
  const { mutateAsync: updateAsset, isPending: isUpdating } =
    api.gameAsset.update.useMutation({
      onSuccess: async (data, variables) => {
        saveFeedback.report(data, "Saved");
        if (data.success) form.reset(form.getValues());
        if (data.success) {
          await Promise.all([
            refetch(),
            ...(asset.type === "CHARACTER" || variables.data.type === "CHARACTER"
              ? [invalidateCharacterCatalog([variables.id])]
              : []),
            utils.gameAsset.getAll.invalidate(),
            utils.gameAsset.getAllFolders.invalidate(),
            utils.gameAsset.getAllNames.invalidate(),
            utils.gameAsset.getNameTags.invalidate(),
            utils.misc.getAllGameAssetNames.invalidate(),
          ]);
        } else {
          setSaveError(data.message);
        }
      },
      onError: (error) => setSaveError(error.message),
    });

  // Form submission
  const handleAssetSubmit = form.handleSubmit(
    async (data: ZodGameAssetType) => {
      setSaveError(null);
      const next = {
        ...asset,
        ...data,
        ...(data.type === "CHARACTER" ? { licenseDetails: "", url: "" } : {}),
      };
      await submitContent(asset, next, (newAsset) =>
        updateAsset({
          id: asset.id,
          expectedManifestSha256: asset.characterManifest?.sha256 ?? null,
          data: {
            ...newAsset,
            characterManifest:
              newAsset.characterManifest?.format === "model"
                ? { ...newAsset.characterManifest, format: "model" }
                : null,
          },
        }),
      );
    },
    (_errors) => {
      setSaveError(null);
    },
  );

  // Subscribe to media/type changes without react-hook-form's compiler-incompatible watch.
  const [imageUrl, soundUrl, type] = useWatch({
    control: form.control,
    name: ["image", "url", "type"],
  });

  // Start with empty array
  const formData: FormEntry<keyof ZodGameAssetType>[] = [];

  // Scene artwork keeps landscape backgrounds and portrait characters at 512px.
  if (type === "SCENE_BACKGROUND" || type === "SCENE_CHARACTER") {
    formData.push({
      id: "image",
      label: "Artwork",
      type: "avatar",
      href: imageUrl,
      size: type === "SCENE_BACKGROUND" ? "landscape" : "portrait",
      maxDim: 512,
    });
  } else if (type !== "SFX" && type !== "CHARACTER") {
    formData.push({
      id: "image",
      label: "Artwork",
      type: "avatar",
      href: imageUrl,
      size: "square",
    });
  }

  // Object for form values
  formData.push(
    { id: "name", label: "Asset name", type: "text" },
    {
      id: "licenseDetails",
      type: "textarea",
      rows: 3,
      label: "License details",
      fullWidth: true,
    },
    {
      id: "type",
      label: "Asset type",
      type: "db_values",
      values: GameAssetTypes.map((type) => ({ id: type, name: assetTypeLabels[type] })),
    },
    { id: "folder", type: "text", label: "Folder" },
    { id: "hidden", type: "boolean", label: "Hidden in game" },
  );

  if (type === "MUSIC" || type === "SFX") {
    formData.push({
      id: "url",
      type: "audio",
      href: soundUrl,
      label: type === "MUSIC" ? "Music" : "Sound effect",
      doubleWidth: true,
    });
  }

  // For animations
  if (type === "ANIMATION") {
    formData.push({ id: "frames", type: "number", label: "Number of frames" });
    formData.push({ id: "speed", type: "number", label: "Frame duration (ms)" });
  }

  // For static
  if (type === "STATIC") {
    formData.push({
      id: "onInitialBattleField",
      type: "boolean",
      label: "Use on initial battlefield",
    });
  }

  return {
    saveFeedback: saveFeedback.feedback,
    asset,
    form,
    formData:
      type === "CHARACTER"
        ? formData.filter((field) => field.id !== "licenseDetails")
        : formData,
    handleAssetSubmit,
    isUpdating,
    saveError,
  };
};
