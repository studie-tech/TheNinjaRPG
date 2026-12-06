import { zodResolver } from "@hookform/resolvers/zod";
import type { Resolver } from "react-hook-form";
import { useForm, useWatch } from "react-hook-form";
import { api } from "@/app/_trpc/client";
import { SAGE_MASTERY_REQUIRED_EXP } from "@/drizzle/constants";
import type { SageMode } from "@/drizzle/schema";
import { useContentSubmit } from "@/hooks/contentSubmit";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import type { FormEntry } from "@/layout/EditContent";
import type { ZodAllTags, ZodSageModeType } from "@/validators/combat";
import { SageModeValidator } from "@/validators/combat";

/**
 * Staff editor form for a single `SageMode` row: react-hook-form + the three
 * effect arrays (`effects`, `afterEffects`, `level2Effects`). Tier 2 unlock is
 * shown as mastery-rank labels but stored as `requiredSageMastery` (0 = none).
 *
 * @param data - Catalog row from `sageMode.get`.
 * @param refetch - Called after a successful `sageMode.update`.
 */
export const useSageModeEditForm = (data: SageMode, refetch: () => void) => {
  const sageMode = {
    ...data,
    battleDescription: data.battleDescription ?? "",
  };

  const saveFeedback = useMutationFeedback();
  const form = useForm<ZodSageModeType, any, ZodSageModeType>({
    mode: "all",
    criteriaMode: "all",
    values: sageMode as ZodSageModeType,
    defaultValues: sageMode as ZodSageModeType,
    resolver: zodResolver(SageModeValidator) as Resolver<
      ZodSageModeType,
      any,
      ZodSageModeType
    >,
  });
  const submitContent = useContentSubmit(() => {
    saveFeedback.report({ success: true, message: "No unsaved changes" });
    form.reset(form.getValues());
  });

  const { data: villages, isPending: l1 } = api.village.getAllNames.useQuery(undefined);

  const { mutateAsync: updateSageMode, isPending: l2 } =
    api.sageMode.update.useMutation({
      onSuccess: (data) => {
        saveFeedback.report(data, "Saved");
        if (data.success) form.reset(form.getValues());
        if (data.success) refetch();
      },
    });

  const handleSageModeSubmit = form.handleSubmit((data: ZodSageModeType) =>
    submitContent(sageMode, { ...sageMode, ...data }, (newSageMode) =>
      updateSageMode({ id: sageMode.id, data: newSageMode }),
    ),
  );

  const effects = useWatch({
    control: form.control,
    name: "effects",
  });

  const afterEffects = useWatch({
    control: form.control,
    name: "afterEffects",
  });

  const setEffects = (newEffects: ZodAllTags[]) => {
    form.setValue("effects", newEffects, { shouldDirty: true });
  };

  const setAfterEffects = (newEffects: ZodAllTags[]) => {
    form.setValue("afterEffects", newEffects, { shouldDirty: true });
  };

  const level2Effects = useWatch({
    control: form.control,
    name: "level2Effects",
  });

  const setLevel2Effects = (newEffects: ZodAllTags[]) => {
    form.setValue("level2Effects", newEffects, { shouldDirty: true });
  };

  const loading = l1 || l2;

  const imageUrl = useWatch({
    control: form.control,
    name: "image",
  });

  // Tier-2 unlock is stored as a mastery-exp threshold (int); show it as rank labels.
  // Reset (empty) coerces to 0 = "no Tier 2". INITIATE (threshold 0) is intentionally
  // omitted — a 0 threshold means no Tier-2 gate, same as None.
  const sageLevel2Options = [
    { id: "0", name: "None (no Tier 2)" },
    { id: String(SAGE_MASTERY_REQUIRED_EXP.ADEPT), name: "Adept" },
    { id: String(SAGE_MASTERY_REQUIRED_EXP.MASTER), name: "Master" },
    { id: String(SAGE_MASTERY_REQUIRED_EXP.LEGENDARY), name: "Legendary" },
  ];

  const formData: FormEntry<keyof ZodSageModeType>[] = [
    { id: "name", type: "text" },
    {
      id: "battleDescription",
      type: "text",
      label: "Activation Message (%user templated)",
    },
    { id: "image", type: "avatar", href: imageUrl },
    { id: "level", type: "number", label: "Roll Pool Level (1 = rollable)" },
    {
      id: "requiredSageMastery",
      type: "db_values",
      values: sageLevel2Options,
      resetButton: true,
      label: "Tier 2 Unlock (mastery rank)",
    },
    { id: "activationRounds", type: "number", label: "Active Duration (rounds)" },
    {
      id: "afterEffectRounds",
      type: "number",
      label: "After-Effect Duration (rounds)",
    },
    { id: "chakraCostPerc", type: "number", label: "Chakra Cost %" },
    { id: "staminaCostPerc", type: "number", label: "Stamina Cost %" },
    { id: "actionCostPerc", type: "number", label: "AP Cost [%]" },
    { id: "hidden", type: "boolean" },
    { id: "villageId", type: "db_values", values: villages, resetButton: true },
    { id: "description", type: "richinput", doubleWidth: true },
  ];

  return {
    saveFeedback: saveFeedback.feedback,
    sageMode,
    effects,
    afterEffects,
    level2Effects,
    form,
    formData,
    loading,
    setEffects,
    setAfterEffects,
    setLevel2Effects,
    handleSageModeSubmit,
  };
};
